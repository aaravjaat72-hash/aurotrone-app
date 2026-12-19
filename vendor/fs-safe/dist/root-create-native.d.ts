import fs from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { type AnyAsyncDirectoryGuard } from "./directory-guard.js";
import { type NativeBinding } from "./native.js";
import { type RootContext } from "./root-context.js";
import type { RootWritePathSelection, RetainedRootWriteSelection } from "./root-write-admission.js";
import type { WritableOpenResult } from "./root-impl.js";
import type { RootOpenWritableOptions } from "./root-options.js";
import { type Creation } from "./root-native-creation-path.js";
export { probeNativeCreationPath } from "./root-native-creation-path.js";
export type OpenedWritableFileInRoot = {
    opened: WritableOpenResult;
    identity: fs.BigIntStats;
    writeSelection?: RetainedRootWriteSelection;
    cleanupCreated?: () => Promise<void>;
    releaseCreationParent?: () => void;
};
export type WritableFileInRootParams = Omit<RootOpenWritableOptions, "writeMode"> & {
    relativePath: string;
    truncateExisting?: boolean;
    append?: boolean;
    expectedWritePath?: string;
    keepCreationParent?: boolean;
};
export declare function rootWriteQueueKey(root: RootContext, relativePath: string): string;
export declare function buildAtomicWriteTempPath(targetPath: string): string;
export type MissingWritableFileInRoot = {
    missing: true;
    targetPath: string;
    parentGuard: AnyAsyncDirectoryGuard;
    writeSelection?: RootWritePathSelection;
};
export declare function isNativeCreateCollision(error: unknown): boolean;
/** Admit only an ordinary direct child; aliases keep the full resolver. */
export declare function tryMkdirNativeDirectChild(root: RootContext, relativePath: string, mode?: number): boolean;
export declare function tryMkdirRootNative(params: Creation): Promise<boolean>;
export declare function verifyMkdirDirectory(binding: NativeBinding, fd: number, pathname: string): void;
export declare function ensureNativeRootCurrent(root: RootContext): void;
export declare function tryOpenCreateRootNative(params: Creation & {
    flags: number;
    existingFlags: number;
    mode: number;
}): Promise<{
    handle: FileHandle;
    cleanupCreated(): Promise<void>;
    releaseCreationParent(): void;
}>;
