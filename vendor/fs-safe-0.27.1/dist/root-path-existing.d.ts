import { runAsync, runSync, type Procedure } from "./atomic-io.js";
import { type RootBoundaryIdentity } from "./root-boundary.js";
export declare const synchronousRootTraversal: boolean;
export declare const runRootTraversal: typeof runAsync | typeof runSync;
export declare function absolutePathWithRawSegments(candidate: string): string;
export declare function rawPathRelativeToCanonicalRoot(candidate: string, rootCanonicalPath: string, options?: {
    rejectSymlinks?: boolean;
    rejectFinalSymlink?: boolean;
    rootIdentity?: RootBoundaryIdentity;
}, synchronous?: boolean): Procedure<string | undefined>;
export declare function resolvePathViaExistingAncestor(targetPath: string): Promise<string>;
export declare function resolvePathViaExistingAncestorSync(targetPath: string): string;
export type RootPathMetadataMode = "native" | "ordinary";
export declare function resolveExistingAncestor(targetPath: string, mode: RootPathMetadataMode, preserveRawSegments?: boolean, remainingHops?: number): string;
export declare function resolveExistingAncestorProcedure(targetPath: string, mode: RootPathMetadataMode, synchronous: boolean, preserveRawSegments?: boolean, remainingHops?: number): Procedure<string>;
export declare function resolveSymlinkHopPath(symlinkPath: string, mode: RootPathMetadataMode, rejectUnresolved?: boolean, remainingHops?: number, synchronous?: boolean): Procedure<string>;
