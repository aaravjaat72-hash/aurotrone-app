export declare function writeFileSyncAtomic(params: {
    rootDir: string;
    filePath: string;
    content: string | Uint8Array;
    privateMode: boolean;
    allowDrvfsRenameRecovery?: boolean;
    durable: boolean;
    dirMode: number | "preserve";
    mode: number;
}): string;
