import {
  buildSkillHubTrustErrorDetails,
  ErrorCodes,
  errorShape,
  validateSkillsInstallParams,
} from "../../../packages/gateway-protocol/src/index.js";
import { retainMutationAuthority } from "../../infra/mutation-authority.js";
import { getOrCreatePromise } from "../../shared/lazy-promise.js";
import { installSkillFromSkillHub } from "../../skills/lifecycle/skillhub.js";
import { installSkill } from "../../skills/lifecycle/install.js";
import { installUploadedSkillArchive } from "../../skills/lifecycle/upload-install.js";
import { SessionMutationAuthorizationChangedError } from "../session-mutation-authorization-error.js";
import { captureGatewayClientUploadCommitGuard } from "../upload-policy.js";
import { resolveSkillsAgentWorkspace } from "./skills-workspace-handler.js";
import { defineValidatedGatewayHandler } from "./validation.js";

type SkillHubInstallResult = Awaited<ReturnType<typeof installSkillFromSkillHub>>;

const auroHubInstallsInFlight = new Map<string, Promise<SkillHubInstallResult>>();

export const handleSkillsInstall = defineValidatedGatewayHandler(
  "skills.install",
  validateSkillsInstallParams,
  async ({ params: p, respond, context, client }) => {
    const resolved = resolveSkillsAgentWorkspace(p, context);
    if (!resolved.ok) {
      respond(false, undefined, resolved.error);
      return;
    }
    const { cfg, workspaceDir: workspaceDirRaw } = resolved;
    if ("source" in p && p.source === "skillhub") {
      const input = {
        workspaceDir: workspaceDirRaw,
        slug: p.slug,
        version: p.version,
        force: Boolean(p.force),
        logger: context.logGateway,
        config: cfg,
      };
      const key = JSON.stringify([
        input.workspaceDir,
        input.slug,
        input.version ?? null,
        input.force,
      ]);
      const result = await getOrCreatePromise(
        auroHubInstallsInFlight,
        key,
        () => installSkillFromSkillHub(input),
        { evictOnSettled: true },
      );
      const errorDetails = result.ok ? undefined : buildSkillHubTrustErrorDetails(result);
      respond(
        result.ok,
        result.ok
          ? {
              ok: true,
              message: `Installed ${result.slug}@${result.version}`,
              stdout: "",
              stderr: "",
              code: 0,
              slug: result.slug,
              version: result.version,
              targetDir: result.targetDir,
              ...(result.warning ? { warning: result.warning } : {}),
            }
          : result,
        result.ok
          ? undefined
          : errorShape(
              ErrorCodes.UNAVAILABLE,
              result.error,
              errorDetails ? { details: errorDetails } : undefined,
            ),
      );
      return;
    }
    if ("source" in p && p.source === "upload") {
      const uploadGuard = captureGatewayClientUploadCommitGuard({
        method: "skills.install",
        requestParams: p,
        client,
        context,
      });
      const assertCommitAllowed = uploadGuard ? retainMutationAuthority(uploadGuard) : undefined;
      try {
        const result = await installUploadedSkillArchive({
          uploadId: p.uploadId,
          slug: p.slug,
          force: Boolean(p.force),
          sha256: p.sha256,
          timeoutMs: p.timeoutMs,
          workspaceDir: workspaceDirRaw,
          config: cfg,
          log: context.logGateway,
          beforePersistentApply: assertCommitAllowed,
        });
        if (result.ok) {
          respond(true, result, undefined);
          return;
        }
        assertCommitAllowed?.();
        const errorCode =
          result.errorKind === "invalid-request"
            ? ErrorCodes.INVALID_REQUEST
            : ErrorCodes.UNAVAILABLE;
        respond(
          false,
          { ok: false, error: result.error, errorCode },
          errorShape(errorCode, result.error),
        );
      } catch (error) {
        if (!(error instanceof SessionMutationAuthorizationChangedError)) {
          throw error;
        }
        respond(false, undefined, error.error);
      }
      return;
    }
    const result = await installSkill({
      workspaceDir: workspaceDirRaw,
      agentId: resolved.agentId,
      skillName: p.name,
      installId: p.installId,
      timeoutMs: p.timeoutMs,
      config: cfg,
    });
    respond(
      result.ok,
      result,
      result.ok ? undefined : errorShape(ErrorCodes.UNAVAILABLE, result.message),
    );
  },
);
