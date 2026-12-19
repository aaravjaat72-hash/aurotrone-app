import { type BigIntStats } from "node:fs";
import type { NativeWriteParent } from "./pinned-write-types.js";
export type SidecarPublicationOptions = {
    nativeParent?: NativeWriteParent;
    assertCurrent?: () => void;
    assertCleanupCandidate?: (candidate: string) => void;
    onConflict?: (error: unknown) => void;
    prepare?: (fd: number) => void;
    requireExactIdentity?: boolean;
};
export declare function createSidecarFileSync(targetPath: string, raw: string, open: (pathname: string) => number, options?: SidecarPublicationOptions): {
    fd: number;
    identity: BigIntStats;
};
export declare function createSidecarFile<T extends {
    fd: number;
    close(): Promise<void>;
    writeFile(data: string, encoding: BufferEncoding): Promise<void>;
}>(targetPath: string, raw: string, open: (pathname: string) => Promise<T>, options?: SidecarPublicationOptions): Promise<{
    handle: T;
    identity: BigIntStats;
}>;
