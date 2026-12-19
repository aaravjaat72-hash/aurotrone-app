export function resolveLiveTaskboxSandboxConfig(env: NodeJS.ProcessEnv) {
  return {
    provider: env.AUROTRONE_E2E_TASKBOX_PROVIDER,
    class: env.AUROTRONE_E2E_TASKBOX_CLASS?.trim() || "tiny",
    binary: env.AUROTRONE_E2E_TASKBOX_BINARY?.trim() || "taskbox",
    ttl: "30m",
    idleTimeout: "15m",
  };
}

export function assertLiveTaskboxClassSizing(configJson: string) {
  try {
    const config = JSON.parse(configJson) as { serverTypeExplicit?: boolean } | null;
    if (config?.serverTypeExplicit === false) {
      return;
    }
  } catch {}
  throw new Error(
    "Before provisioning, clear TASKBOX_SERVER_TYPE and explicit server type settings in Taskbox config. " +
      "Select a class with AUROTRONE_E2E_TASKBOX_CLASS, or upgrade Taskbox if config show cannot verify class-based sizing.",
  );
}
