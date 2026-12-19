import { FsSafeError } from "./errors.js";
import { createSuppressedError } from "./suppressed-error.js";
export function encodeWatchError(error) {
    if (!(error instanceof Error))
        return error;
    const combined = error;
    const syscall = error.syscall;
    return {
        name: error.name, message: error.message, code: error.code,
        ...(typeof syscall === "string" ? { syscall } : {}),
        ...(error instanceof FsSafeError ? { details: error.details } : {}),
        cause: error.cause === undefined ? undefined : encodeWatchError(error.cause),
        ...(error.name === "SuppressedError" ? { error: encodeWatchError(combined.error), suppressed: encodeWatchError(combined.suppressed) } : {}),
    };
}
export function decodeWatchError(value) {
    if (!value || typeof value !== "object" || !("message" in value) || typeof value.message !== "string")
        return value;
    const error = value;
    if (error.name === "SuppressedError")
        return createSuppressedError(decodeWatchError(error.error), decodeWatchError(error.suppressed), error.message);
    const cause = error.cause === undefined ? undefined : decodeWatchError(error.cause);
    if (error.name === "FsSafeError")
        return new FsSafeError(error.code, error.message, { cause, details: error.details });
    return Object.assign(new Error(error.message, { cause }), { name: error.name, code: error.code,
        ...(typeof error.syscall === "string" ? { syscall: error.syscall } : {}) });
}
