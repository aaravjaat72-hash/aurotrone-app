import { type BigIntStats } from "node:fs";
import { resolvePathInRoot, type RootContext } from "./root-context.js";
import { type RootDirectoryObservationGuard } from "./root-directory-list.js";
import type { WatchObservation } from "./watch-probe.js";
import type { RootDirectoryListingOptions, RootDirectoryListing } from "./root-directory-list-types.js";
/** Internal benchmark support; never enables logging or records pathnames. */
export declare function enableWatchIoDiagnostics(): void;
export declare function watchIoMetrics(): Promise<Record<string, number>>;
export declare class WatchEndpoint {
    private worker;
    private next;
    private failure;
    private requests;
    references: number;
    persistent: number;
    constructor();
    updateRef(): void;
    call<T>(root: RootContext | undefined, cleanup: ((error: unknown) => void) | undefined, method: string, ...args: unknown[]): Promise<T>;
    close(): Promise<void>;
}
export declare function createWatchIo(root: RootContext, persistent: boolean, cleanup?: (error: unknown) => void): () => Promise<void>;
export declare function watchRootCurrent(root: RootContext): Promise<void>;
/** An unchanged inode alone cannot detect a relocated ancestor above the Root. */
export declare function checkWatchRoot(root: RootContext): Promise<void>;
export declare function watchResolve(root: RootContext, name: string, options: Parameters<typeof resolvePathInRoot>[2]): Promise<{
    rootReal: string;
    rootWithSep: string;
    resolved: string;
}>;
export declare function watchGuard(root: RootContext, name: string): Promise<RootDirectoryObservationGuard>;
export declare function watchAssert(root: RootContext, guard: RootDirectoryObservationGuard): Promise<void>;
export declare function watchLookup(root: RootContext, guard: RootDirectoryObservationGuard, name: string, exact?: boolean): Promise<{
    entry: import("./types.js").DirEntry;
    identity: import("./stat-observation.js").ExactStatIdentity;
    observation?: import("./root-directory-list-types.js").RootEntryObservation;
} | undefined>;
export type WatchStatRequest = {
    path: string;
    dev: bigint;
    ino: bigint;
    directory: boolean;
};
export declare function checkedWatchStat(request: WatchStatRequest): BigIntStats;
export declare function watchStats(root: RootContext, requests: WatchStatRequest[]): Promise<WatchObservation[]>;
export declare function watchListing(root: RootContext, name: string, options: RootDirectoryListingOptions, remaining: () => number): Promise<RootDirectoryListing>;
/** Bound pure JS loops and the source/alternate-runtime observation fallback. */
export declare function watchYield(): () => Promise<void>;
