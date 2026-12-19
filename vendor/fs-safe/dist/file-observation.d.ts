type FailureKind = "hardlink" | "identity" | "resolution" | `open:${string}` | `sidecar-create-denial:${string}` | `exclusive-create:${string}` | `unlinked:${string}` | `changed:${string}` | `linked-change:${string}` | `stat-leaf-missing:${string}` | `stat-leaf-changed:${string}`;
type ObservationContext = {
    failures: Map<unknown, Set<FailureKind>>;
    publicationPending?: (filePath: string, identity: {
        dev: bigint;
        ino: bigint;
    }) => Promise<boolean>;
};
export declare function recordFileObservationFailure(error: unknown, kind: FailureKind): void;
export declare function isFileObservationFailure(error: unknown, kind: FailureKind): boolean;
export declare function observedFilePublicationPending(filePath: string, identity: {
    dev: bigint;
    ino: bigint;
}): Promise<boolean>;
export declare function fileObservation(options?: Pick<ObservationContext, "publicationPending">): {
    run<T>(operation: () => T): T;
    has(error: unknown, kind: FailureKind): boolean;
};
export {};
