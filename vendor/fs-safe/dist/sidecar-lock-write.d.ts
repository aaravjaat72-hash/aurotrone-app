import { type AnyAsyncDirectoryGuard } from "./directory-guard.js";
import type { NativeWriteParent, PinnedWriteParams } from "./pinned-write-types.js";
export declare class SidecarFallbackWriteError extends Error {
    readonly failure: unknown;
    constructor(failure: unknown);
}
export declare function writeSidecarAtParent(params: PinnedWriteParams, parent: AnyAsyncDirectoryGuard, native?: NativeWriteParent): Promise<{
    dev: bigint;
    ino: bigint;
}>;
