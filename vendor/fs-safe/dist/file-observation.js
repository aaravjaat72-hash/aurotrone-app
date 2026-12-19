import { AsyncLocalStorage } from "node:async_hooks";
const active = new AsyncLocalStorage();
export function recordFileObservationFailure(error, kind) {
    const failures = active.getStore()?.failures;
    if (!failures)
        return;
    let kinds = failures.get(error);
    if (!kinds)
        failures.set(error, kinds = new Set());
    kinds.add(kind);
}
export function isFileObservationFailure(error, kind) {
    return active.getStore()?.failures.get(error)?.has(kind) === true;
}
export async function observedFilePublicationPending(filePath, identity) {
    return await active.getStore()?.publicationPending?.(filePath, identity) ?? false;
}
// Each Root observation owns its receipts, including nested and concurrent reads.
export function fileObservation(options = {}) {
    const failures = new Map();
    const context = { failures, ...options };
    return {
        run(operation) { return active.run(context, operation); },
        has(error, kind) { return failures.get(error)?.has(kind) === true; },
    };
}
