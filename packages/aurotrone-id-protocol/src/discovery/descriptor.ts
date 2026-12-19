import { canonicalize } from "../jcs.js";
import type { Ed25519PublicKey } from "../keys.js";
import { isAuroId, isEd25519PublicKey } from "../keys.js";
import type { BindingEvidence } from "../statements/pin.js";
import {
  verifyRootReset,
  type RootResetCheck,
  type RootResetEvidence,
} from "../statements/reset.js";
import type { SignedStatement, UnixSeconds } from "../statements/types.js";
import { parseStatement } from "../statements/validate.js";
import {
  failure,
  verifyOwnerStatement,
  type VerifyOptions,
  type VerifyResult,
} from "../statements/verify.js";
import { checkVersion, SUPPORTED_DESCRIPTOR_VERSIONS, type DescriptorVersion } from "../version.js";

export type AuroDescriptor = {
  v: DescriptorVersion;
  auro_id: string;
  transport: "iroh";
  relay_url: string;
  root_pub: Ed25519PublicKey;
  binding: SignedStatement<"ServerBinding">;
  reset?: RootResetEvidence;
  published_at: UnixSeconds;
};

export type DescriptorParse =
  | { ok: true; descriptor: AuroDescriptor }
  | { ok: false; code: "malformed" | "unsupported_version"; detail: string };

function malformed(detail: string): DescriptorParse {
  return { ok: false, code: "malformed", detail };
}

const DESCRIPTOR_FIELDS = new Set([
  "v",
  "auro_id",
  "transport",
  "relay_url",
  "root_pub",
  "binding",
  "reset",
  "published_at",
]);

const RESET_FIELDS = ["previous_root_pub", "previous_binding", "statement"];

function isRelayUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 512) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    );
  } catch {
    return false;
  }
}

export function parseAuroDescriptor(value: unknown): DescriptorParse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return malformed("descriptor must be an object");
  }
  // SAFETY: the guard above rejected non-objects, null and arrays.
  const record = value as Record<string, unknown>;
  const version = checkVersion(record.v, SUPPORTED_DESCRIPTOR_VERSIONS);
  if (version.kind === "unsupported") {
    return {
      ok: false,
      code: "unsupported_version",
      detail: `descriptor version ${version.version} is not supported`,
    };
  }
  if (version.kind === "malformed") {
    return malformed("expected descriptor version");
  }
  const unknown = Object.keys(record).find((key) => !DESCRIPTOR_FIELDS.has(key));
  if (unknown !== undefined) {
    return malformed(`unknown field ${unknown}`);
  }
  if (record.transport !== "iroh") {
    return malformed("expected transport iroh");
  }
  if (
    !isAuroId(record.auro_id) ||
    !isEd25519PublicKey(record.root_pub) ||
    !isRelayUrl(record.relay_url)
  ) {
    return malformed("invalid auro_id, root_pub or relay_url");
  }
  if (
    typeof record.published_at !== "number" ||
    !Number.isSafeInteger(record.published_at) ||
    record.published_at < 0
  ) {
    return malformed("invalid published_at");
  }
  const binding = parseStatement(record.binding, "ServerBinding");
  if (!binding.ok) {
    return { ok: false, code: binding.code, detail: `binding: ${binding.detail}` };
  }
  if (binding.statement.body.auro_id !== record.auro_id) {
    return malformed("binding is for another auro");
  }
  if (record.reset !== undefined) {
    const reset = parseResetEvidence(record.reset);
    if (reset) {
      return reset;
    }
  }
  // SAFETY: every AuroDescriptor field was validated above and unknown fields were rejected.
  return { ok: true, descriptor: value as AuroDescriptor };
}

function parseResetEvidence(value: unknown): DescriptorParse | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return malformed("reset must be an object");
  }
  // SAFETY: the guard above rejected non-objects, null and arrays.
  const reset = value as Record<string, unknown>;
  const keys = Object.keys(reset);
  if (keys.length !== RESET_FIELDS.length || !RESET_FIELDS.every((key) => keys.includes(key))) {
    return malformed(`reset must have exactly ${RESET_FIELDS.join(", ")}`);
  }
  if (!isEd25519PublicKey(reset.previous_root_pub)) {
    return malformed("invalid reset.previous_root_pub");
  }
  const previous = parseStatement(reset.previous_binding, "ServerBinding");
  if (!previous.ok) {
    return { ok: false, code: previous.code, detail: `reset.previous_binding: ${previous.detail}` };
  }
  const statement = parseStatement(reset.statement, "RootReset");
  if (!statement.ok) {
    return { ok: false, code: statement.code, detail: `reset.statement: ${statement.detail}` };
  }
  return null;
}

export function descriptorEvidence(descriptor: AuroDescriptor): BindingEvidence {
  return {
    root_pub: descriptor.root_pub,
    binding: descriptor.binding,
    ...(descriptor.reset ? { reset: descriptor.reset } : {}),
  };
}

export async function checkDescriptorConsistency(
  descriptor: AuroDescriptor,
  options: VerifyOptions,
): Promise<VerifyResult<"ServerBinding">> {
  const verified = await verifyOwnerStatement(
    descriptor.binding,
    { root_pub: descriptor.root_pub },
    options,
  );
  if (!verified.ok || !descriptor.reset) {
    return verified;
  }
  const reset = descriptor.reset;
  const previous = { root_pub: reset.previous_root_pub, binding: reset.previous_binding };
  const before = await verifyOwnerStatement(
    previous.binding,
    { root_pub: previous.root_pub },
    options,
  );
  if (!before.ok) {
    return before;
  }
  const checked = await verifyRootReset(previous, reset.statement, descriptor, options);
  return checked.ok ? verified : checked;
}

export async function checkDescriptorRootReset(
  stored: AuroDescriptor,
  next: AuroDescriptor,
  options: Pick<VerifyOptions, "now">,
): Promise<RootResetCheck> {
  const reset = next.reset;
  if (!reset) {
    return failure("root_mismatch", "a new root needs a root reset");
  }
  if (
    reset.previous_root_pub !== stored.root_pub ||
    canonicalize(reset.previous_binding) !== canonicalize(stored.binding)
  ) {
    return failure("reset_mismatch", "the reset does not continue the published binding");
  }
  return verifyRootReset(
    { root_pub: stored.root_pub, binding: stored.binding },
    reset.statement,
    next,
    options,
  );
}
