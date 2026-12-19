import { FsSafeError } from "./errors.js";
export function rejectPrivateDirectoryPreservation(mode) {
    if (mode === "preserve") {
        throw new FsSafeError("invalid-path", "Private directories require an explicit numeric dirMode; preservation is not supported.");
    }
}
