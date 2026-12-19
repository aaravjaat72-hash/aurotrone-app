import fs from "node:fs";
import type { NativeBinding } from "./native-binding.js";
/** Other platforms keep their existing path even when the option is enabled. */
export declare function shouldPrepareDrvfsRecovery(enabled: boolean | undefined, dev?: bigint): boolean;
/** Negative evidence only: a stale/reused device number can only disable recovery. */
export declare function mayPrepareDrvfsRecoveryAtFd(parentFd: number, dev: bigint): boolean;
/** No sampling or positive cache: the retained directory's exact mount owns admission. */
export declare function admitsDrvfsRenameRecoveryAtFd(parentFd: number): boolean;
/** Exact metadata is necessary but cannot exclude inode reuse after the final close. */
export declare function assertRecoveredPublication(actual: fs.BigIntStats, expected: fs.BigIntStats): void;
export declare function recoverAfterHiddenRename<T>(params: {
    closeWriter: () => Promise<void>;
    reopen: () => Promise<T>;
    parentFd: number;
    retain?: (recovered: T) => Promise<void>;
    dispose?: (recovered: T) => Promise<void>;
}): Promise<T>;
export declare function recoverAfterHiddenRenameSync<T>(params: {
    closeWriter: () => void;
    reopen: () => T;
    parentFd: number;
}): T;
export declare function assertRecoveredFile(fd: number, expected: fs.BigIntStats, content?: Uint8Array): void;
export declare function reopenRecoveredNativeFile(binding: NativeBinding, parentFd: number, basename: string, expected: fs.BigIntStats, content?: Uint8Array): number;
