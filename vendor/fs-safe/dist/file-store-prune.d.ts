export type FileStorePruneOptions = {
    ttlMs: number;
    recursive?: boolean;
    maxDepth?: number;
    pruneEmptyDirs?: boolean;
};
export declare function pruneExpiredStoreEntries(params: {
    rootDir: string;
    dirMode: number | "preserve";
    options: FileStorePruneOptions;
}): Promise<void>;
