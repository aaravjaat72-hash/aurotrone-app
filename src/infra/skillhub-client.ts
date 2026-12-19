import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  parseStrictNonNegativeInteger,
  resolveTimerTimeoutMs,
} from "@aurotrone/normalization-core/number-coercion";
import { isStringArray } from "@aurotrone/normalization-core/record-coerce";
import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import { registerSecretValueForRedaction } from "../logging/secret-redaction-registry.js";
import { getAsyncWorkSignal } from "../shared/async-work-scope.js";
import { sleepWithAbort } from "./backoff.js";
import { retrySkillHubRead } from "./skillhub-retry.js";
import { isTruthyEnvValue } from "./env.js";
import { isErrno } from "./errno.js";
import {
  cancelUnreadResponseBody,
  readResponseTextSnippet,
  readResponseWithLimit,
} from "./http-body.js";
import { fetchWithSsrFGuard, withTrustedEnvProxyGuardedFetchMode } from "./net/fetch-guard.js";
import { ssrfPolicyFromHttpBaseUrlAllowedOrigin } from "./net/ssrf.js";

const DEFAULT_SKILLHUB_URL = "https://skillhub.ai";
const DEFAULT_FETCH_TIMEOUT_MS = 30_000;
const SKILLHUB_ARCHIVE_MAX_BYTES = 256 * 1024 * 1024;
const SKILLHUB_JSON_MAX_BYTES = 16 * 1024 * 1024;
const SKILLHUB_ERROR_BODY_MAX_BYTES = 8 * 1024;
const SKILLHUB_ERROR_BODY_MAX_CHARS = 400;

export type SkillHubFetchOptions = {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type SkillHubRequestParams = SkillHubFetchOptions & {
  path?: string;
  url?: string;
  method?: "GET" | "POST";
  json?: unknown;
  form?: FormData;
  search?: Record<string, string | undefined>;
  skipAuth?: boolean;
  retryTransientReads?: boolean;
  headers?: Record<string, string>;
};

type SkillHubConfigLike = {
  token?: unknown;
  accessToken?: unknown;
  authToken?: unknown;
  apiToken?: unknown;
  auth?: SkillHubConfigLike | null;
  session?: SkillHubConfigLike | null;
  credentials?: SkillHubConfigLike | null;
  user?: SkillHubConfigLike | null;
};

function resolveSkillHubRequestTimeoutMs(timeoutMs: unknown): number {
  return resolveTimerTimeoutMs(timeoutMs, DEFAULT_FETCH_TIMEOUT_MS);
}

export class SkillHubRequestError extends Error {
  readonly status: number;
  readonly requestPath: string;
  readonly responseBody: string;

  constructor(params: { path: string; status: number; body: string }) {
    super(`SkillHub ${params.path} failed (${params.status}): ${params.body}`);
    this.name = "SkillHubRequestError";
    this.status = params.status;
    this.requestPath = params.path;
    this.responseBody = params.body;
  }
}

export function resolveSkillHubBaseUrl(
  baseUrl?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const envValue =
    normalizeOptionalString(env.AUROTRONE_SKILLHUB_URL) ||
    normalizeOptionalString(env.SKILLHUB_URL) ||
    DEFAULT_SKILLHUB_URL;
  const value = (normalizeOptionalString(baseUrl) || envValue).replace(/\/+$/, "");
  return value || DEFAULT_SKILLHUB_URL;
}

export function resolveSkillHubImageUrl(value: string | null | undefined, baseUrl?: string) {
  const normalized = normalizeOptionalString(value);
  if (!normalized) {
    return undefined;
  }
  try {
    const registryUrl = new URL(`${resolveSkillHubBaseUrl(baseUrl)}/`);
    const url = new URL(normalized, registryUrl);
    if (
      url.origin !== registryUrl.origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/api\/v1\/skill-icons\/[a-f\d]{64}$/u.test(url.pathname)
    ) {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

function extractTokenFromSkillHubConfig(value: unknown): string | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as SkillHubConfigLike;
  return (
    normalizeOptionalString(record.accessToken) ??
    normalizeOptionalString(record.authToken) ??
    normalizeOptionalString(record.apiToken) ??
    normalizeOptionalString(record.token) ??
    extractTokenFromSkillHubConfig(record.auth) ??
    extractTokenFromSkillHubConfig(record.session) ??
    extractTokenFromSkillHubConfig(record.credentials) ??
    extractTokenFromSkillHubConfig(record.user)
  );
}

function resolveSkillHubConfigPathsIn(configHome: string): string[] {
  return ["skillhub", "aurodhub"].map((directory) =>
    path.join(configHome, directory, "config.json"),
  );
}

function resolveSkillHubConfigPaths(): string[] {
  const explicit =
    normalizeOptionalString(process.env.SKILLHUB_CONFIG_PATH) ||
    normalizeOptionalString(process.env.AURODHUB_CONFIG_PATH);
  if (explicit) {
    return [explicit];
  }

  const xdgConfigHome = normalizeOptionalString(process.env.XDG_CONFIG_HOME);
  const configHome = xdgConfigHome ?? path.join(os.homedir(), ".config");
  const configPaths = resolveSkillHubConfigPathsIn(configHome);

  if (process.platform === "darwin") {
    return [
      ...resolveSkillHubConfigPathsIn(path.join(os.homedir(), "Library", "Application Support")),
      ...configPaths,
    ];
  }

  const appData = normalizeOptionalString(process.env.APPDATA);
  if (process.platform === "win32" && !xdgConfigHome && appData) {
    return [...resolveSkillHubConfigPathsIn(appData), ...configPaths];
  }

  return configPaths;
}

export async function resolveSkillHubAuthToken(
  destination: URL | string,
): Promise<string | undefined> {
  const target = URL.parse(destination.toString());
  const configured = URL.parse(resolveSkillHubBaseUrl());
  if (!target || !configured || target.origin !== configured.origin) {
    return undefined;
  }
  const envToken =
    normalizeOptionalString(process.env.SKILLHUB_TOKEN) ||
    normalizeOptionalString(process.env.SKILLHUB_AUTH_TOKEN);
  if (envToken) {
    return envToken;
  }

  for (const configPath of resolveSkillHubConfigPaths()) {
    try {
      const raw = await fs.readFile(configPath, "utf8");
      return extractTokenFromSkillHubConfig(JSON.parse(raw));
    } catch (error) {
      if (!isErrno(error) || error.code !== "ENOENT") {
        console.warn(
          "SkillHub sign-in configuration could not be loaded; repair it or sign in again. Continuing without a saved token.",
        );
        return undefined;
      }
    }
  }
  return undefined;
}

type SkillHubResponse = Awaited<ReturnType<typeof requestSkillHub>>;

async function requestSkillHub(params: SkillHubRequestParams) {
  const signal = params.signal ?? (params.method === "POST" ? undefined : getAsyncWorkSignal());
  signal?.throwIfAborted();
  if (params.json !== undefined && params.form !== undefined) {
    throw new Error("SkillHub requests cannot contain both JSON and multipart bodies");
  }
  const baseUrl = resolveSkillHubBaseUrl(params.baseUrl);
  let url: URL;
  if (params.url) {
    url = new URL(params.url, `${baseUrl}/`);
  } else {
    if (!params.path) {
      throw new Error("SkillHub request path is required");
    }
    url = new URL(`${baseUrl}/`);
    const basePath = url.pathname.replace(/\/+$/, "");
    const requestPath = params.path.startsWith("/") ? params.path : `/${params.path}`;
    url.pathname = `${basePath}${requestPath}`;
  }
  for (const [key, value] of Object.entries(params.search ?? {})) {
    if (!value) {
      continue;
    }
    url.searchParams.set(key, value);
  }
  const token = params.skipAuth
    ? undefined
    : normalizeOptionalString(params.token) || (await resolveSkillHubAuthToken(url));
  if (token) {
    registerSecretValueForRedaction(token);
  }
  const timeoutMs = resolveSkillHubRequestTimeoutMs(params.timeoutMs);
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(params.json === undefined ? {} : { "Content-Type": "application/json" }),
    ...params.headers,
  };
  const init: RequestInit = {};
  if (params.method) {
    init.method = params.method;
  }
  if (Object.keys(headers).length > 0) {
    init.headers = headers;
  }
  if (params.json !== undefined) {
    init.body = JSON.stringify(params.json);
  } else if (params.form !== undefined) {
    init.body = params.form;
  }
  const request = async () => {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const timeoutError = Object.assign(
      new Error(`SkillHub request timed out after ${timeoutMs}ms`),
      { code: "ETIMEDOUT" },
    );
    let timeout: ReturnType<typeof setTimeout> | undefined = setTimeout(
      () => controller.abort(timeoutError),
      timeoutMs,
    );
    const releaseDeadline = () => {
      clearTimeout(timeout);
      timeout = undefined;
    };
    try {
      const { response, release } = await fetchWithSsrFGuard(
        withTrustedEnvProxyGuardedFetchMode({
          url: url.toString(),
          init,
          signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
          policy: ssrfPolicyFromHttpBaseUrlAllowedOrigin(baseUrl),
          auditContext: "skillhub",
        }),
      );
      return { response, url, hasToken: Boolean(token), releaseDeadline, release };
    } catch (error) {
      releaseDeadline();
      throw error;
    }
  };

  if ((params.method ?? "GET") !== "GET" || params.retryTransientReads === false) {
    return await request();
  }
  return await retrySkillHubRead(request, {
    sleep: signal ? (ms) => sleepWithAbort(ms, signal) : undefined,
    disposeRetry: async ({ response, releaseDeadline, release }) => {
      releaseDeadline();
      await cancelUnreadResponseBody(response);
      await release();
    },
  });
}

export async function withSkillHubResponse<T>(
  params: SkillHubRequestParams,
  consume: (result: SkillHubResponse) => Promise<T>,
): Promise<T> {
  const result = await requestSkillHub(params);
  try {
    return await consume(result);
  } finally {
    result.releaseDeadline();
    await cancelUnreadResponseBody(result.response);
    await result.release();
  }
}

async function readErrorBody(response: Response, timeoutMs?: number): Promise<string> {
  try {
    const snippet = await readResponseTextSnippet(response, {
      maxBytes: SKILLHUB_ERROR_BODY_MAX_BYTES,
      maxChars: SKILLHUB_ERROR_BODY_MAX_CHARS,
      chunkTimeoutMs: resolveSkillHubRequestTimeoutMs(timeoutMs),
    });
    return snippet || response.statusText || `HTTP ${response.status}`;
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

export async function createSkillHubError(
  response: Response,
  url: URL,
  hasToken: boolean,
  timeoutMs?: number,
): Promise<SkillHubRequestError> {
  let body = await readErrorBody(response, timeoutMs);
  if (response.status === 429) {
    const headers = response.headers;
    const resetSeconds =
      parseRateLimitDeltaSeconds(headers.get("RateLimit-Reset")) ??
      parseRateLimitDeltaSeconds(headers.get("Retry-After"));
    const segments: string[] = [];
    if (resetSeconds !== undefined) {
      segments.push(`(resets in ${resetSeconds}s)`);
    }
    if (!hasToken) {
      segments.push("Sign in for higher rate limits.");
    }
    const suffix = segments.join(" ");
    if (suffix) {
      body = `${body} ${suffix}`;
    }
  }
  return new SkillHubRequestError({
    path: url.pathname,
    status: response.status,
    body,
  });
}

function parseRateLimitDeltaSeconds(value: string | null): number | undefined {
  const normalized = normalizeOptionalString(value);
  if (!normalized || !/^\d+$/.test(normalized)) {
    return undefined;
  }
  return parseStrictNonNegativeInteger(normalized);
}

export function decodeSkillHubResponseBody(buffer: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
}

export async function fetchSkillHubJson<T>(
  params: SkillHubRequestParams & { maxResponseBytes?: number },
): Promise<T> {
  return await withSkillHubResponse(params, async ({ response, url, hasToken }) => {
    if (!response.ok) {
      throw await createSkillHubError(response, url, hasToken, params.timeoutMs);
    }
    return parseSkillHubJsonBody<T>(response, url, params.timeoutMs, params.maxResponseBytes);
  });
}

export async function parseSkillHubJsonBody<T>(
  response: Response,
  url: URL,
  timeoutMs?: number,
  maxResponseBytes = SKILLHUB_JSON_MAX_BYTES,
): Promise<T> {
  const buffer = await readResponseWithLimit(response, maxResponseBytes, {
    chunkTimeoutMs: resolveSkillHubRequestTimeoutMs(timeoutMs),
    onOverflow: ({ size, maxBytes }) =>
      new Error(
        `SkillHub ${url.pathname} response exceeded ${maxBytes} bytes (${size} bytes received)`,
      ),
    onIdleTimeout: ({ chunkTimeoutMs }) =>
      new Error(`SkillHub ${url.pathname} response stalled after ${chunkTimeoutMs}ms`),
  });
  try {
    return JSON.parse(decodeSkillHubResponseBody(buffer)) as T;
  } catch (cause) {
    throw new Error(`SkillHub ${url.pathname} returned malformed JSON`, { cause });
  }
}

export async function readSkillHubBytes(params: {
  response: Response;
  maxBytes?: number;
  timeoutMs?: number;
  resourceLabel: string;
}): Promise<Uint8Array> {
  const timeoutMs = resolveSkillHubRequestTimeoutMs(params.timeoutMs);
  const maxBytes = params.maxBytes ?? SKILLHUB_ARCHIVE_MAX_BYTES;
  const contentEncoding = normalizeOptionalString(params.response.headers.get("content-encoding"));
  const declaredSize =
    !contentEncoding || contentEncoding.toLowerCase() === "identity"
      ? parseStrictNonNegativeInteger(params.response.headers.get("content-length"))
      : undefined;
  if (declaredSize !== undefined && declaredSize > maxBytes) {
    await params.response.body?.cancel().catch(() => undefined);
    throw createSkillHubBodyLimitError(params.resourceLabel, declaredSize, maxBytes, "declared");
  }
  return await readResponseWithLimit(params.response, maxBytes, {
    chunkTimeoutMs: timeoutMs,
    onOverflow: ({ size, maxBytes: limitBytes }) =>
      createSkillHubBodyLimitError(params.resourceLabel, size, limitBytes),
    onIdleTimeout: ({ chunkTimeoutMs }) =>
      new Error(`SkillHub ${params.resourceLabel} body stalled after ${chunkTimeoutMs}ms`),
  });
}

function createSkillHubBodyLimitError(
  resourceLabel: string,
  size: number,
  maxBytes: number,
  measurement: "declared" | "received" = "received",
): Error {
  return new Error(
    `SkillHub ${resourceLabel} exceeded ${maxBytes} bytes (${size} bytes ${measurement})`,
  );
}

export function readSkillHubStringField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string | null | undefined {
  const value = source[field];
  if (value === undefined || value === null || typeof value === "string") {
    return value;
  }
  throw new Error(`Malformed SkillHub ${context}: expected ${field} to be a string or null.`);
}

export function readSkillHubNonEmptyStringFields<T extends string>(
  source: Record<string, unknown>,
  fields: readonly T[],
  context: string,
): Partial<Record<T, string>> {
  const result: Partial<Record<T, string>> = {};
  for (const field of fields) {
    const value = readSkillHubStringField(source, field, context);
    if (value) {
      result[field] = value;
    }
  }
  return result;
}

export function readRequiredSkillHubBooleanField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): boolean {
  const value = source[field];
  if (typeof value === "boolean") {
    return value;
  }
  throw new Error(`Malformed SkillHub ${context}: expected ${field} to be a boolean.`);
}

export function readRequiredSkillHubStringArrayField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string[] {
  const value = source[field];
  if (isStringArray(value)) {
    return value;
  }
  throw new Error(`Malformed SkillHub ${context}: expected ${field} to be a string array.`);
}

export function readRequiredSkillHubStringField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string {
  const value = source[field];
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  throw new Error(`Malformed SkillHub ${context}: expected ${field} to be a non-empty string.`);
}

export function readRequiredSkillHubNumberField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): number {
  const value = source[field];
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  throw new Error(`Malformed SkillHub ${context}: expected ${field} to be a number.`);
}

export function readSkillHubBooleanField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): boolean | undefined {
  return source[field] === undefined
    ? undefined
    : readRequiredSkillHubBooleanField(source, field, context);
}

export function readSkillHubStringArrayField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string[] | undefined {
  return source[field] === undefined
    ? undefined
    : readRequiredSkillHubStringArrayField(source, field, context);
}

export function isDefaultSkillHubBaseUrl(baseUrl?: string): boolean {
  return resolveSkillHubBaseUrl(baseUrl) === resolveSkillHubBaseUrl(DEFAULT_SKILLHUB_URL);
}

export function isSkillHubTelemetryDisabled(): boolean {
  const raw =
    normalizeOptionalString(process.env.SKILLHUB_DISABLE_TELEMETRY) ??
    normalizeOptionalString(process.env.AURODHUB_DISABLE_TELEMETRY);
  if (!raw) {
    return false;
  }
  return isTruthyEnvValue(raw);
}
