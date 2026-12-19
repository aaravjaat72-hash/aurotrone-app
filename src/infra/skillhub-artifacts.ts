import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import {
  createSkillHubError,
  readSkillHubBytes,
  withSkillHubResponse,
  resolveSkillHubBaseUrl,
  type SkillHubFetchOptions,
  type SkillHubRequestParams,
} from "./skillhub-client.js";
import { normalizeSkillHubSha256Hex } from "./skillhub-integrity.js";
import { sha256Hex } from "./crypto-digest.js";
import { createTempDownloadTarget } from "./temp-download.js";

const DEFAULT_GITHUB_CODELOAD_URL = "https://codeload.github.com";

export type SkillHubDownloadResult = {
  archivePath: string;
  integrity: string;
  sha256Hex: string;
  artifact: "archive" | "auropack";
  auropackHeaderSha256?: string;
  npmIntegrity?: string;
  npmShasum?: string;
  npmTarballName?: string;
  cleanup: () => Promise<void>;
};

async function stageSkillHubArchive(params: {
  prefix: string;
  fileName: string;
  bytes: Uint8Array;
  sha256Hex?: string;
  result?: Omit<SkillHubDownloadResult, "archivePath" | "integrity" | "sha256Hex" | "cleanup">;
}): Promise<SkillHubDownloadResult> {
  const sha256Digest = params.sha256Hex ?? sha256Hex(params.bytes);
  const target = await createTempDownloadTarget(params);
  try {
    await fs.writeFile(target.path, params.bytes);
    return {
      archivePath: target.path,
      integrity: `sha256-${Buffer.from(sha256Digest, "hex").toString("base64")}`,
      sha256Hex: sha256Digest,
      artifact: "archive",
      ...params.result,
      cleanup: target.cleanup,
    };
  } catch (error) {
    await target.cleanup().catch(() => undefined);
    throw error;
  }
}

async function fetchSkillHubArchive(params: SkillHubRequestParams, resourceLabel: string) {
  return await withSkillHubResponse(params, async ({ response, url, hasToken, releaseDeadline }) => {
    if (!response.ok) {
      throw await createSkillHubError(response, url, hasToken, params.timeoutMs);
    }
    releaseDeadline();
    const bytes = await readSkillHubBytes({
      response,
      timeoutMs: params.timeoutMs,
      resourceLabel,
    });
    return { bytes, headers: response.headers };
  });
}

export async function downloadSkillHubPackageArchive(
  params: SkillHubFetchOptions & {
    name: string;
    version?: string;
    tag?: string;
    artifact?: "archive" | "auropack";
  },
): Promise<SkillHubDownloadResult> {
  if (params.artifact === "auropack") {
    if (!params.version) {
      throw new Error("AuroPack package downloads require an explicit version.");
    }
    const { bytes, headers } = await fetchSkillHubArchive(
      {
        ...params,
        path: `/api/v1/packages/${encodeURIComponent(params.name)}/versions/${encodeURIComponent(
          params.version,
        )}/artifact/download`,
      },
      `AuroPack download for ${params.name}@${params.version}`,
    );
    const sha256Digest = sha256Hex(bytes);
    const npmIntegrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    const npmShasum = createHash("sha1").update(bytes).digest("hex");
    const headerSha256 = normalizeSkillHubSha256Hex(
      headers.get("X-SkillHub-Artifact-Sha256") ?? headers.get("X-SkillHub-AuroPack-Sha256") ?? "",
    );
    if (!headerSha256) {
      throw new Error(
        `SkillHub AuroPack download for "${params.name}@${params.version}" is missing X-SkillHub-Artifact-Sha256.`,
      );
    }
    if (headerSha256 !== sha256Digest) {
      throw new Error(
        `SkillHub AuroPack download for "${params.name}@${params.version}" declared sha256 ${headerSha256}, got ${sha256Digest}.`,
      );
    }
    const headerNpmIntegrity = normalizeOptionalString(headers.get("X-SkillHub-Npm-Integrity"));
    if (headerNpmIntegrity && headerNpmIntegrity !== npmIntegrity) {
      throw new Error(
        `SkillHub AuroPack download for "${params.name}@${params.version}" declared npm integrity ${headerNpmIntegrity}, got ${npmIntegrity}.`,
      );
    }
    const headerNpmShasum = normalizeOptionalString(headers.get("X-SkillHub-Npm-Shasum"));
    if (headerNpmShasum && headerNpmShasum !== npmShasum) {
      throw new Error(
        `SkillHub AuroPack download for "${params.name}@${params.version}" declared npm shasum ${headerNpmShasum}, got ${npmShasum}.`,
      );
    }
    const npmTarballName =
      normalizeOptionalString(headers.get("X-SkillHub-Npm-Tarball-Name")) ??
      `${
        params.name
          .replace(/^@/, "")
          .replace(/[\\/]+/g, "-")
          .replace(/[^A-Za-z0-9._-]/g, "-") || "package"
      }-${params.version}.tgz`;
    return stageSkillHubArchive({
      prefix: "aurotrone-skillhub-auropack",
      fileName: npmTarballName,
      bytes,
      sha256Hex: sha256Digest,
      result: {
        artifact: "auropack",
        auropackHeaderSha256: headerSha256,
        npmIntegrity,
        npmShasum,
        npmTarballName,
      },
    });
  }
  const search = params.version
    ? { version: params.version }
    : params.tag
      ? { tag: params.tag }
      : undefined;
  const { bytes } = await fetchSkillHubArchive(
    {
      ...params,
      path: `/api/v1/packages/${encodeURIComponent(params.name)}/download`,
      search,
    },
    `package archive download for ${params.name}`,
  );
  return stageSkillHubArchive({
    prefix: "aurotrone-skillhub-package",
    fileName: `${params.name}.zip`,
    bytes,
  });
}

export async function downloadSkillHubSkillArchive(
  params: SkillHubFetchOptions & {
    slug: string;
    ownerHandle?: string;
    version?: string;
    tag?: string;
  },
): Promise<SkillHubDownloadResult> {
  const { bytes } = await fetchSkillHubArchive(
    {
      ...params,
      path: "/api/v1/download",
      search: {
        slug: params.slug,
        ownerHandle: params.ownerHandle,
        version: params.version,
        tag: params.version ? undefined : params.tag,
      },
    },
    `skill archive download for ${params.slug}`,
  );
  return stageSkillHubArchive({
    prefix: "aurotrone-skillhub-skill",
    fileName: `${params.slug}.zip`,
    bytes,
  });
}

export async function downloadSkillHubSkillArchiveUrl(
  params: SkillHubFetchOptions & {
    url: string;
  },
): Promise<SkillHubDownloadResult> {
  const providedToken = normalizeOptionalString(params.token);
  const requestUrl = new URL(params.url, `${resolveSkillHubBaseUrl(params.baseUrl)}/`);
  const registryOrigin = new URL(`${resolveSkillHubBaseUrl(params.baseUrl)}/`).origin;
  const skipAuth = providedToken == null && requestUrl.origin !== registryOrigin;
  const { bytes } = await fetchSkillHubArchive(
    {
      ...params,
      token: providedToken,
      skipAuth,
    },
    `skill archive download at ${requestUrl.pathname}`,
  );
  return stageSkillHubArchive({
    prefix: "aurotrone-skillhub-skill",
    fileName: "skill.zip",
    bytes,
  });
}

export async function downloadSkillHubGitHubSkillArchive(params: {
  repo: string;
  commit: string;
}): Promise<SkillHubDownloadResult> {
  const configuredBaseUrl =
    normalizeOptionalString(process.env.SKILLHUB_GITHUB_CODELOAD_BASE_URL) ||
    DEFAULT_GITHUB_CODELOAD_URL;
  const baseUrl = configuredBaseUrl.replace(/\/+$/, "") || DEFAULT_GITHUB_CODELOAD_URL;
  const downloadUrl = new URL(`${baseUrl}/`);
  const basePath = downloadUrl.pathname.replace(/\/+$/, "");
  const repoPath = params.repo
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  downloadUrl.pathname = `${basePath}/${repoPath}/zip/${encodeURIComponent(params.commit)}`;
  const { bytes } = await fetchSkillHubArchive(
    {
      url: downloadUrl.toString(),
      baseUrl,
      skipAuth: true,
    },
    `GitHub source archive for ${params.repo}@${params.commit}`,
  );
  return stageSkillHubArchive({
    prefix: "aurotrone-skillhub-github-skill",
    fileName: `${params.commit}.zip`,
    bytes,
  });
}
