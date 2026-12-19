import type { StagedFileReceipt } from "./staged-file-types.js";
import type { NativeBinding } from "./native-binding.js";
/** Exact nonprivate stage facts from one fresh named/retained observation. */
export declare function nativeStagedFileMode(binding: NativeBinding, parentFd: number, name: string, fd: number, expectedMode?: number): number | undefined;
export type NativeStagingBinding = NativeBinding & Required<Pick<NativeBinding, "createStagedFile" | "stagedFileMatches" | "removeStagedFile" | "renameReplaceAsync" | "renameNoReplaceAsync">>;
export declare function assertNativeStaging(binding: NativeBinding): asserts binding is NativeStagingBinding;
export declare function assertStagedFileBasename(name: string, portable: boolean): void;
type StagedPermissionPolicy = "private-creation" | "mode-only";
export type NativeStageOwner = Readonly<{
    binding: NativeStagingBinding;
    parentFd: number;
    closeParentFd: (fd: number) => void;
    directory: StagedFileReceipt["directory"];
    portableNames?: boolean;
    mode: number;
    sync?: boolean;
    allowDrvfsRenameRecovery?: boolean;
    strictFileSync?: boolean;
    assertBeforeMutation?: () => void;
    permissionPolicy?: StagedPermissionPolicy;
    name?: string;
}>;
export {};
