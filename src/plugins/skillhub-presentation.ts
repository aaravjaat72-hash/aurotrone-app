import { sanitizeTerminalText } from "../../packages/terminal-core/src/safe-text.js";
import { formatTerminalLink } from "../../packages/terminal-core/src/terminal-link.js";
import { resolveSkillHubBaseUrl } from "../infra/skillhub-client.js";
import { encodeSkillHubPackagePath, formatSkillHubReleaseLabel } from "../infra/skillhub-display.js";
import type {
  SkillHubPackageCompatibility,
  SkillHubPackageDetail,
} from "../infra/skillhub-packages.js";
import type { PluginInstallLogger as BasePluginInstallLogger } from "./install-types.js";

export type PluginInstallLogger = BasePluginInstallLogger & {
  terminalLinks?: boolean;
};

export function formatSkillHubSpecifier(params: { name: string; version?: string }): string {
  return `skillhub:${params.name}${params.version ? `@${params.version}` : ""}`;
}

function resolveSkillHubPluginUrl(params: { baseUrl?: string; packageName: string }): string {
  return `${resolveSkillHubBaseUrl(params.baseUrl)}/plugins/${encodeSkillHubPackagePath(params.packageName)}`;
}

export { formatSkillHubReleaseLabel };

export function logSkillHubPackageSummary(params: {
  detail: SkillHubPackageDetail;
  version: string;
  compatibility?: SkillHubPackageCompatibility | null;
  baseUrl?: string;
  logger?: PluginInstallLogger;
}) {
  const pkg = params.detail.package;
  if (!pkg) {
    return;
  }
  const familyLabel = pkg.family === "code-plugin" ? "plugin" : pkg.family;
  const compatibilityParts = [
    params.compatibility?.pluginApiRange
      ? `pluginApi ${params.compatibility.pluginApiRange}`
      : null,
    params.compatibility?.minGatewayVersion
      ? `minGateway ${params.compatibility.minGatewayVersion}`
      : null,
  ].filter(Boolean);
  const pluginUrl = sanitizeTerminalText(
    resolveSkillHubPluginUrl({ baseUrl: params.baseUrl, packageName: pkg.name }),
  );
  params.logger?.info?.(
    [
      `  ${"Package".padEnd(9)} ${formatSkillHubReleaseLabel(pkg.name, params.version)}`,
      `  ${"Type".padEnd(9)} ${familyLabel}`,
      compatibilityParts.length > 0
        ? `  ${"Requires".padEnd(9)} ${compatibilityParts.join(" · ")}`
        : null,
      `  ${"SkillHub".padEnd(9)} ${formatTerminalLink("view plugin", pluginUrl, {
        fallback: pluginUrl,
        ...(params.logger?.terminalLinks !== undefined
          ? { force: params.logger.terminalLinks }
          : {}),
      })}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  );
}
