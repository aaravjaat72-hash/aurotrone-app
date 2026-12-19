import type { DevicePairingAccessMetadata } from "../../infra/device-pairing-core.types.js";
import { publishDevicePairingResolution } from "../../infra/device-pairing-resolution.js";
import { resolvePairingRequestExpiry } from "../../infra/device-pairing-state.kernel.js";
import {
  DevicePairingAuthorityRefusedError,
  executeDevicePairingMutation,
} from "../../infra/device-pairing-worker.js";
import { listDevicePairing } from "../../infra/device-pairing.js";
import type { AurotroneIdNodePairingProvenance } from "../../infra/device-pairing.types.js";
import { normalizeNodeApprovalSurfaceList } from "../../infra/node-pairing-surface.js";
import {
  isAurotroneIdTunnelPrincipalCurrent,
  aurotroneIdNodeDescription,
  type AurotroneIdTunnelPrincipal,
} from "./tunnel-principal.js";

export async function approveAurotroneIdNodePairing(params: {
  requestId: string;
  principal: AurotroneIdTunnelPrincipal;
  deviceId: string;
  publicKey: string;
  commands: readonly string[];
  caps: readonly string[];
  permissions?: Record<string, boolean>;
  accessMetadata?: DevicePairingAccessMetadata;
  isCurrent: () => boolean;
}) {
  const { principal } = params;
  const description =
    principal.kind === "node" && principal.authority
      ? aurotroneIdNodeDescription(principal.peerKey)
      : undefined;
  if (!description || !principal.authority) {
    return null;
  }
  if (!isAurotroneIdTunnelPrincipalCurrent(principal)) {
    return null;
  }
  const assertCurrent = () => {
    if (!params.isCurrent()) {
      throw new DevicePairingAuthorityRefusedError(
        "Node pairing request ended. Reconnect to pair.",
      );
    }
  };
  const result = await executeDevicePairingMutation(
    {
      type: "devicePairing.approveAurotroneIdNode",
      input: {
        requestId: params.requestId,
        peerKey: principal.peerKey,
        authority: principal.authority,
        deviceId: params.deviceId,
        publicKey: params.publicKey,
        displayName: description.display_name,
        commands: normalizeNodeApprovalSurfaceList([...params.commands]).filter((command) =>
          description.commands.includes(command),
        ),
        caps: normalizeNodeApprovalSurfaceList([...params.caps]).filter((cap) =>
          description.caps.includes(cap),
        ),
        permissions: params.permissions,
        accessMetadata: params.accessMetadata,
        nowMs: Date.now(),
      },
    },
    {
      assertCurrent,
      onAuthorityRefused: () => null,
      admit: (facts) => {
        if (
          facts.kind === "pairing-approval" &&
          Date.now() > resolvePairingRequestExpiry(facts.pending.refreshedAtMs ?? facts.pending.ts)
        ) {
          throw new DevicePairingAuthorityRefusedError("Node pairing request expired");
        }
      },
    },
  );
  if (result?.status === "approved") {
    publishDevicePairingResolution(
      { requestId: params.requestId, deviceId: params.deviceId },
      "approved",
    );
  }
  return result;
}

export async function removeNodePairings(peerKeys: readonly string[]): Promise<string[]> {
  return await executeDevicePairingMutation({
    type: "devicePairing.removeAurotroneIdNodes",
    input: { peerKeys, nowMs: Date.now() },
  });
}

export async function reconcileNodePairings(
  isCurrent: (source: AurotroneIdNodePairingProvenance) => boolean,
): Promise<string[]> {
  const { paired } = await listDevicePairing();
  const sources = paired.flatMap((device) => {
    const source = device.tokens?.node?.approval;
    return source && !isCurrent(source) ? [source] : [];
  });
  if (sources.length === 0) {
    return [];
  }
  return await executeDevicePairingMutation(
    {
      type: "devicePairing.removeAurotroneIdNodes",
      input: { peerKeys: sources.map((source) => source.peerKey), sources, nowMs: Date.now() },
    },
    {
      assertCurrent: () => {
        if (sources.some(isCurrent)) {
          throw new DevicePairingAuthorityRefusedError(
            "Node listing became current during cleanup",
          );
        }
      },
      onAuthorityRefused: () => [],
    },
  );
}
