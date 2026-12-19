export type ChildWaitState = {
    readonly kind: "none";
} | {
    readonly kind: "running";
} | {
    readonly kind: "exited";
    readonly pid: number;
};
export type ChildExit = {
    readonly pid: number;
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly signalNumber: number | null;
};
/** Process-wide adoption setting. Coordinate all child owners before enabling it. */
export declare function becomeChildSubreaper(): void;
export declare function isChildSubreaper(): boolean;
/** Non-consuming wait observation. Omitting pid observes all our children. */
export declare function inspectChildWaitState(pid?: number): ChildWaitState;
/** Reap only a caller-selected child; never pass a libuv-owned child here. */
export declare function reapChild(pid: number): ChildExit | null;
/** True when the kernel supports the waitid mask the reaper contract requires. */
export declare function childObservationSupported(): boolean;
export declare function isSupported(): boolean;
