import { ProcSafeError } from "./errors.js";
import { fromNativeError } from "./native-error.js";
import { getNativeBinding, validatePid } from "./native.js";
function binding() {
    if (process.platform !== "linux")
        throw new ProcSafeError("unsupported-platform", "child reaping requires Linux");
    const native = getNativeBinding();
    if (!native?.becomeChildSubreaper || !native.isChildSubreaper || !native.inspectChildWaitState || !native.reapChild) {
        throw new ProcSafeError("helper-unavailable", "native child reaping is unavailable");
    }
    return native;
}
/** Process-wide adoption setting. Coordinate all child owners before enabling it. */
export function becomeChildSubreaper() {
    try {
        binding().becomeChildSubreaper();
    }
    catch (error) {
        throw fromNativeError(error);
    }
}
export function isChildSubreaper() {
    try {
        return binding().isChildSubreaper();
    }
    catch (error) {
        throw fromNativeError(error);
    }
}
/** Non-consuming wait observation. Omitting pid observes all our children. */
export function inspectChildWaitState(pid) {
    if (pid !== undefined)
        validatePid(pid);
    try {
        const result = binding().inspectChildWaitState(pid);
        return result.kind === "exited"
            ? Object.freeze({ kind: "exited", pid: result.pid }) : Object.freeze({ kind: result.kind });
    }
    catch (error) {
        throw fromNativeError(error);
    }
}
/** Reap only a caller-selected child; never pass a libuv-owned child here. */
export function reapChild(pid) {
    validatePid(pid);
    try {
        const result = binding().reapChild(pid);
        return result === null ? null : Object.freeze({
            pid: result.pid, exitCode: result.exitCode ?? null, signal: result.signal ?? null,
            signalNumber: result.signalNumber ?? null,
        });
    }
    catch (error) {
        throw fromNativeError(error);
    }
}
/** True when the kernel supports the waitid mask the reaper contract requires. */
export function childObservationSupported() {
    if (process.platform !== "linux")
        return false;
    try {
        return getNativeBinding()?.childObservationSupported?.() === true;
    }
    catch {
        return false;
    }
}
export function isSupported() {
    try {
        binding();
        return true;
    }
    catch {
        return false;
    }
}
