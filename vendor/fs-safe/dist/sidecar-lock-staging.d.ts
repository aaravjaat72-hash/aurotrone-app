import fs from "node:fs";
import type { NativeWriteParent } from "./pinned-write-types.js";
export declare function sidecarStagingPath(target: string): string;
export declare function cleanupSidecarStages(target: string, assertCurrent: (candidate?: string) => void, native?: NativeWriteParent, onlyStage?: {
    name: string;
    identity: fs.BigIntStats;
}): void;
export declare function sidecarPublicationPending(target: string, onStage?: (name: string, identity: fs.BigIntStats) => void, options?: {
    requireStage?: boolean;
    identity?: {
        dev: bigint;
        ino: bigint;
    };
}): boolean;
