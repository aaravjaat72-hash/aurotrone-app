import path from "node:path";

export function resolveGatewayDotEnvPath(
  stateEnvPath: string,
  home: string | undefined,
): string | undefined {
  if (!home || path.resolve(stateEnvPath) !== path.resolve(home, ".aurotrone", ".env")) {
    return undefined;
  }
  return path.join(home, ".config", "aurotrone", "gateway.env");
}
