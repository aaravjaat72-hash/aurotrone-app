import type { RootEntryObservation } from "./root-directory-list-types.js";
import { type RootContext } from "./root-context.js";
import type { WatchSnapshot } from "./watch-scan.js";
import type { WatchOptions } from "./watch-types.js";
export type WatchObservation = RootEntryObservation;
/** Do not retain or clone unused Stats fields for every cached entry. */
export declare function watchObservation(stat: WatchObservation): WatchObservation;
export declare const sameWatchObservation: (a: WatchObservation, b: WatchObservation) => boolean;
/** Advisory only: these stats can suppress unchanged work, never admit new names or authority. */
export type WatchProbe = {
    reuse: Set<string>;
    stable: boolean;
};
export declare function probeWatchSnapshot(root: RootContext, snapshot: WatchSnapshot, signal: AbortSignal, exclude?: WatchOptions["exclude"]): Promise<WatchProbe | undefined>;
/** Fence reused directory observations after traversal, including ancestors swapped during leaf probes. */
export declare function verifyWatchReuse(root: RootContext, snapshot: WatchSnapshot, reused: Set<string>, signal: AbortSignal): Promise<boolean>;
