export function snapshotWriteOptions(options, durabilityFirst = true) {
    if (options == null)
        return undefined;
    return durabilityFirst ? {
        maxBytes: options.maxBytes,
        allowDrvfsRenameRecovery: options.allowDrvfsRenameRecovery,
        durable: options.durable,
        dirMode: options.dirMode,
        mode: options.mode,
    } : {
        maxBytes: options.maxBytes,
        allowDrvfsRenameRecovery: options.allowDrvfsRenameRecovery,
        dirMode: options.dirMode,
        mode: options.mode,
        durable: options.durable,
    };
}
