import { isUtf8 } from "node:buffer";
import type { SkillHubFetchOptions } from "../infra/skillhub-client.js";
import { fetchSkillHubSkillCard } from "../infra/skillhub-skills.js";
import { root as fsSafeRoot } from "../infra/fs-safe.js";
import { parseRequestedSkillHubSkillRef } from "../skills/lifecycle/skillhub-store.js";
import { SkillHubSourceError, type ResolvedSkillHubSource } from "./skillhub-source-artifact.js";
import { digestTemplateBytes } from "./digest.js";
import { MAX_MANAGED_FILE_BYTES } from "./source-limits.js";

export type SkillHubTemplateCatalogPreview = {
  kind: "instruction" | "skill";
  name: string;
  content: string;
};

export async function readSkillHubCatalogPreview(input: {
  params: SkillHubFetchOptions & { packageName: string; version: string };
  requested: Pick<SkillHubTemplateCatalogPreview, "kind" | "name"> | undefined;
  instructions: Array<{ name: string; source: string }>;
  skills: Array<
    | { name: string; source: "skillhub"; version: string }
    | { name: string; source: "bundled"; path: string }
  >;
  verified: ResolvedSkillHubSource;
  rootDir: string;
}): Promise<SkillHubTemplateCatalogPreview | undefined> {
  const { requested, instructions, skills, verified, rootDir, params } = input;
  if (requested?.kind === "instruction") {
    const instruction = instructions.find((file) => file.name === requested.name);
    if (!instruction) {
      return undefined;
    }
    const source =
      verified.packageBootstrap?.sourcePath === instruction.source
        ? verified.packageBootstrap
        : verified.snapshot.workspaceSources.find((file) => file.sourcePath === instruction.source);
    if (instruction.source !== "AURO.md#body" && !source) {
      throw new SkillHubSourceError(
        "skillhub_preview_unavailable",
        "This workspace file is not available in the verified Template release.",
      );
    }
    let content: string | undefined;
    if (instruction.source === "AURO.md#body") {
      content = verified.templateMarkdownBody?.toString("utf8");
    } else {
      const root = await fsSafeRoot(rootDir);
      const read = await root.read(instruction.source, {
        hardlinks: "reject",
        maxBytes: MAX_MANAGED_FILE_BYTES,
        symlinks: "reject",
      });
      if (
        read.buffer.byteLength !== source!.byteLength ||
        digestTemplateBytes(read.buffer) !== source!.digest
      ) {
        throw new SkillHubSourceError(
          "skillhub_preview_unavailable",
          "This workspace file changed during preview.",
        );
      }
      if (!isUtf8(read.buffer)) {
        throw new SkillHubSourceError(
          "skillhub_preview_not_text",
          "This workspace file is not text, so it has no preview.",
        );
      }
      content = read.buffer.toString("utf8");
    }
    return content === undefined
      ? undefined
      : { kind: "instruction", name: instruction.name, content };
  }
  if (requested?.kind === "skill") {
    const skill = skills.find((item) => item.name === requested.name);
    if (!skill) {
      return undefined;
    }
    if (skill.source === "bundled") {
      const source = verified.snapshot.bundledSources?.find(
        (item) => item.kind === "skill" && item.path === skill.path,
      );
      const file = source?.snapshot.files.find((entry) => entry.path === "SKILL.md");
      if (!file) {
        throw new SkillHubSourceError(
          "skillhub_preview_unavailable",
          "This bundled skill is unavailable in the verified release.",
        );
      }
      const root = await fsSafeRoot(rootDir);
      const read = await root.read(`${skill.path}/SKILL.md`, {
        hardlinks: "reject",
        symlinks: "reject",
        maxBytes: MAX_MANAGED_FILE_BYTES,
      });
      if (
        read.buffer.byteLength !== file.byteLength ||
        digestTemplateBytes(read.buffer) !== file.digest
      ) {
        throw new SkillHubSourceError(
          "skillhub_preview_unavailable",
          "This bundled skill changed during preview.",
        );
      }
      return { kind: "skill", name: skill.name, content: read.buffer.toString("utf8") };
    }
    const ref = parseRequestedSkillHubSkillRef(skill.name);
    const content = await fetchSkillHubSkillCard({
      ...params,
      slug: ref.slug,
      ...(ref.ownerHandle ? { ownerHandle: ref.ownerHandle } : {}),
      version: skill.version,
    }).catch(() => {
      throw new SkillHubSourceError(
        "skillhub_preview_unavailable",
        "This skill's content is unavailable from the configured SkillHub.",
      );
    });
    return { kind: "skill", name: skill.name, content };
  }
  return undefined;
}

export async function readSkillHubCatalogExcerpt(
  input: Parameters<typeof readSkillHubCatalogPreview>[0],
): Promise<SkillHubTemplateCatalogPreview | undefined> {
  return await readSkillHubCatalogPreview(input).catch((error: unknown) => {
    if (error instanceof SkillHubSourceError && error.code === "skillhub_preview_not_text") {
      return undefined;
    }
    throw error;
  });
}
