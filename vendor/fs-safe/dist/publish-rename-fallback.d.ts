import { type BigIntStats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import type { NativeBinding } from "./native-binding.js";
import { type PublishFailureState } from "./publish-file-failure.js";
/** Retain the target pin while closing the source dentry, before native unlink. */
export declare function publishRenameFallback(params: {
    binding: NativeBinding;
    sourceParent: {
        fd: number;
        basename: string;
    };
    targetParent: {
        fd: number;
        basename: string;
    };
    sourcePath: string;
    targetPath: string;
    source: FileHandle;
    identity: BigIntStats;
    failure: PublishFailureState;
}): Promise<FileHandle>;
