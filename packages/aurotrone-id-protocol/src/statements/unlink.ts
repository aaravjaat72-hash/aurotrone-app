import { hasValidSignature } from "./envelope.js";
import type { AuroPin } from "./pin.js";
import type { AuroUnlinkBody, ServerBindingBody, SignedStatement } from "./types.js";
import { failure, type VerifyFailure } from "./verify.js";

export type AuroUnlinkCheck = { ok: true; unlink: AuroUnlinkBody } | VerifyFailure;

export async function verifyAuroUnlink(
  statement: SignedStatement<"AuroUnlink">,
  binding: ServerBindingBody,
): Promise<AuroUnlinkCheck> {
  if (statement.signer !== binding.k_gw) {
    return failure("wrong_signer", "unlink is not signed by the current binding's K_gw");
  }
  if (!(await hasValidSignature(statement))) {
    return failure("bad_signature", "envelope signature does not verify");
  }
  const body = statement.body;
  if (body.auro_id !== binding.auro_id) {
    return failure("wrong_auro", "unlink is for another auro");
  }
  if (body.binding_seq < binding.binding_seq) {
    return failure(
      "rollback",
      `unlink binding_seq ${body.binding_seq} < current ${binding.binding_seq}`,
    );
  }
  if (body.binding_seq > binding.binding_seq) {
    return failure(
      "not_yet_valid",
      `unlink binding_seq ${body.binding_seq} > current ${binding.binding_seq}`,
    );
  }
  return { ok: true, unlink: body };
}

export async function verifyAuroUnlinkForPin(
  statement: SignedStatement<"AuroUnlink">,
  pin: AuroPin,
): Promise<AuroUnlinkCheck> {
  if (pin.k_gw === undefined || statement.signer !== pin.k_gw) {
    return failure("wrong_signer", "unlink is not signed by the pinned K_gw");
  }
  if (!(await hasValidSignature(statement))) {
    return failure("bad_signature", "envelope signature does not verify");
  }
  const body = statement.body;
  if (pin.auro_id === null || body.auro_id !== pin.auro_id) {
    return failure("wrong_auro", "unlink is not for the pinned auro");
  }
  if (body.binding_seq < pin.binding_seq) {
    return failure(
      "rollback",
      `unlink binding_seq ${body.binding_seq} < pinned ${pin.binding_seq}`,
    );
  }
  return { ok: true, unlink: body };
}
