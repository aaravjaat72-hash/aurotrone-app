import type { OpenResult, Root } from "./root-impl.js";
export declare function rootSidecarPublicationPending(lockRoot: Root, relative: string, options?: {
    cleanAbandoned?: boolean;
    requireStage?: boolean;
    identity?: {
        dev: bigint;
        ino: bigint;
    };
}): Promise<boolean>;
export declare function openSidecarRoot(lockRoot: Root, relative: string, discardObservation?: "unlinked" | "changed", onOpenFailure?: (error: unknown) => void): Promise<OpenResult | null>;
