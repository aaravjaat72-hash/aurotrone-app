import { fileURLToPath } from "node:url";
import { definePluginEntry } from "aurotrone/plugin-sdk/plugin-entry";
import { registerSandboxBackend } from "aurotrone/plugin-sdk/sandbox";
import { registerConsole } from "./src/console/register.js";
import {
  TASKBOX_SANDBOX_BACKEND_ID,
  createTaskboxSandboxBackendFactory,
  createTaskboxSandboxBackendManager,
  resolveTaskboxSandboxWorkdir,
} from "./src/taskbox-sandbox-backend.js";
import { resolveTaskboxSandboxConfig } from "./src/taskbox-sandbox-config.js";
import { mintTaskboxSandboxLeaseId } from "./src/taskbox-sandbox-lease.js";
import { createTaskboxTool } from "./src/taskbox-tool.js";
import { resolveAurotroneRoot } from "./src/taskbox-worker-profile.js";
import { createTaskboxWorkerProvider } from "./src/taskbox-worker-provider.js";
import { resolveTaskboxWarmImagePolicy } from "./src/taskbox-worker-warm-image-policy.js";

const workerWallpaperPath = fileURLToPath(
  new URL("./assets/aurotrone-worker-wallpaper.png", import.meta.url),
);

export default definePluginEntry({
  id: "taskbox",
  name: "Taskbox Worker Provider",
  description: "Cloud worker provider and lease-backed sandbox backend for the Taskbox CLI",
  register(api) {
    api.registerTool((context) => createTaskboxTool({ context, gateway: api.runtime.gateway }), {
      name: "taskbox",
    });
    api.registerToolMetadata({
      toolName: "taskbox",
      displayName: "Taskbox",
      description: "Run and present apps on a temporary machine attached to this conversation.",
      risk: "high",
      tags: ["cloud", "desktop"],
    });
    api.registerCli(
      async ({ program, config }) => {
        const { registerTaskboxWarmImageCommands } =
          await import("./src/taskbox-worker-warm-image-cli.js");
        registerTaskboxWarmImageCommands(program, api.runtime.state);
        const { registerTaskboxModelRunCommand } = await import("./src/taskbox-model-run-cli.js");
        registerTaskboxModelRunCommand({ program, config });
      },
      {
        descriptors: [
          {
            name: "taskbox",
            description: "Run model-backed commands and manage Taskbox warm images",
            hasSubcommands: true,
          },
        ],
      },
    );
    api.registerGatewayMethod(
      "taskbox.images.list",
      async (request) => {
        const { listTaskboxImages } = await import("./src/taskbox-gateway-methods.js");
        await listTaskboxImages(api, request);
      },
      { scope: "operator.admin" },
    );
    api.registerGatewayMethod(
      "taskbox.images.recover",
      async (request) => {
        const { recoverTaskboxImage } = await import("./src/taskbox-gateway-methods.js");
        await recoverTaskboxImage(api.runtime.state, request);
      },
      { scope: "operator.admin" },
    );
    const provider = createTaskboxWorkerProvider({
      state: api.runtime.state,
      aurotroneRoot: resolveAurotroneRoot(api.rootDir),
      wallpaperPath: workerWallpaperPath,
      warn: (message) => api.logger.warn(message),
      info: (message) => api.logger.info(message),
      warmImagePolicy: resolveTaskboxWarmImagePolicy(api.pluginConfig),
    });
    for (const action of ["pin", "delete", "rollback"] as const) {
      api.registerGatewayMethod(
        `taskbox.images.${action}`,
        async (request) => {
          const { mutateTaskboxImage } = await import("./src/taskbox-gateway-methods.js");
          await mutateTaskboxImage(api, provider.images, action, request);
        },
        { scope: "operator.admin" },
      );
    }
    api.registerWorkerProvider(provider);
    registerConsole(api);
    const sandboxConfig = resolveTaskboxSandboxConfig(api.pluginConfig);
    if (sandboxConfig && api.registrationMode === "full") {
      const backendDependencies = {
        aurotroneRoot: resolveAurotroneRoot(api.rootDir),
        pluginConfig: sandboxConfig,
      };
      const unregister = registerSandboxBackend(TASKBOX_SANDBOX_BACKEND_ID, {
        factory: createTaskboxSandboxBackendFactory(backendDependencies),
        reserveRuntimeId: mintTaskboxSandboxLeaseId,
        manager: createTaskboxSandboxBackendManager(backendDependencies),
        resolveWorkdir: resolveTaskboxSandboxWorkdir,
      });
      api.lifecycle.registerRuntimeLifecycle({
        id: "taskbox-sandbox-cleanup",
        cleanup: ({ reason, sessionKey, runId }) => {
          if (sessionKey !== undefined || runId !== undefined) {
            return;
          }
          if (reason === "disable" || reason === "restart") {
            unregister();
          }
        },
      });
    }
    api.lifecycle.registerRuntimeLifecycle({
      id: "taskbox-worker-cleanup",
      async cleanup({ reason, sessionKey, runId }) {
        if (
          sessionKey === undefined &&
          runId === undefined &&
          (reason === "disable" || reason === "restart")
        ) {
          await provider.dispose();
        }
      },
    });
  },
});
