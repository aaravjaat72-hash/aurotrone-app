import type { WatchSnapshot } from "./watch-scan.js";
import type { WatchScope } from "./watch-types.js";
export type WatchStreamPaths = {
    anchors: string[];
    exclusions: string[];
};
/** Canonical names come only from guarded directory observations, never backend hints. */
export declare function watchStreamPaths(snapshot: WatchSnapshot, scopes: readonly WatchScope[]): WatchStreamPaths;
/** Avoid a tree-sized sort on the host when many directories are excluded. */
export declare function watchStreamPathsAsync(snapshot: WatchSnapshot, scopes: readonly WatchScope[]): Promise<WatchStreamPaths>;
