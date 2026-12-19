import fs from "node:fs";
import type { OwnedFileDescriptorSync } from "./create-owned-file.js";
export type PinnedOpenSyncFailureReason = "path" | "validation" | "io";
export type PinnedOpenSyncResult = {
    ok: true;
    path: string;
    fd: number;
    stat: fs.Stats;
    identity: fs.BigIntStats;
    close?: () => void;
} | {
    ok: false;
    reason: PinnedOpenSyncFailureReason;
    error?: unknown;
};
export type PinnedOpenSyncAllowedType = "file" | "directory";
export type PinnedOpenSyncFinalAdmission = (params: {
    path: string;
    descriptorIdentity: fs.BigIntStats;
}) => string;
export type PinnedOpenSyncFs = Pick<typeof fs, "constants" | "lstatSync" | "realpathSync" | "openSync" | "fstatSync" | "closeSync">;
export declare function isExpectedPathError(error: unknown): boolean;
type PinnedOpenParams = {
    filePath: string;
    resolvedPath?: string;
    rejectPathSymlink?: boolean;
    rejectLeafSymlinks?: boolean;
    rejectHardlinks?: boolean;
    maxBytes?: number;
    allowedType?: PinnedOpenSyncAllowedType;
    ioFs?: PinnedOpenSyncFs;
    admittedFile?: OwnedFileDescriptorSync;
    finalAdmission?: (params: Parameters<PinnedOpenSyncFinalAdmission>[0]) => string | Promise<string>;
};
export declare function openPinnedFileSync(params: PinnedOpenParams & {
    finalAdmission?: PinnedOpenSyncFinalAdmission;
}): PinnedOpenSyncResult;
export declare function openPinnedFile(params: PinnedOpenParams): Promise<PinnedOpenSyncResult>;
export {};
