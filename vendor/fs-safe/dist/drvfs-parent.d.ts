/** Retained only for an explicitly enabled operation; no new default-path I/O. */
export declare function retainDrvfsParent(directory: string, dev?: bigint, filesystemChecked?: boolean): {
    fd: number;
    assertCurrent: () => void;
    close(): void;
} | undefined;
