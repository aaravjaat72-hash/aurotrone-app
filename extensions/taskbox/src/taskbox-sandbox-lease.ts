import { randomBytes } from "node:crypto";

export const TASKBOX_SANDBOX_LEASE_ID_PATTERN = /^cbx_[a-f0-9]{12}$/u;

export function mintTaskboxSandboxLeaseId(): string {
  return `cbx_${randomBytes(6).toString("hex")}`;
}
