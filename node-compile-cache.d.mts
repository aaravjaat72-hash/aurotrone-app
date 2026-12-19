export function enableAurotroneCompileCache(params: {
  directory: string | undefined;
  env?: NodeJS.ProcessEnv;
  foregroundGateway?: boolean;
}): void;
export function scheduleAurotroneCompileCacheFlush(): void;
export function resolveAurotroneCompileCacheRespawnEnv(params: {
  directory: string | undefined;
  env?: NodeJS.ProcessEnv;
  foregroundGateway?: boolean;
  replacingRuntime?: boolean;
}): NodeJS.ProcessEnv | undefined;
export function resolveAurotroneCompileCacheDirectory(params: {
  installRoot: string;
  env?: NodeJS.ProcessEnv;
  foregroundGateway?: boolean;
  prewarm?: boolean;
}): string | undefined;
export function resolveSafeNodeCompileCacheDirectory(directory: string): string | undefined;
