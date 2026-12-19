import fs, {} from "node:fs";
import { assertDirectoryGuard, captureDirectoryGuard } from "./directory-guard.js";
import { openStagedDirectory, assertStagedDirectoryCurrent } from "./staged-directory.js";
import { inspectFileIdentitySync } from "./strict-file-identity.js";
import { mayPrepareDrvfsRecoveryAtFd, shouldPrepareDrvfsRecovery } from "./publication-recovery.js";
/** Retained only for an explicitly enabled operation; no new default-path I/O. */
export function retainDrvfsParent(directory, dev, filesystemChecked = false) {
    if (!shouldPrepareDrvfsRecovery(true, dev))
        return undefined;
    let parent;
    try {
        // Resolve through the filesystem first: lexical normalization of link/..
        // can select a different directory (and therefore a different mount).
        const guard = captureDirectoryGuard(directory, "native", { bigint: true });
        parent = openStagedDirectory(guard.realPath);
        const retained = parent;
        const assertCurrent = () => {
            inspectFileIdentitySync(() => fs.fstatSync(retained.fd, { bigint: true }), guard.stat);
            assertDirectoryGuard(guard, "native");
            assertStagedDirectoryCurrent(retained.receipt);
        };
        assertCurrent();
        if (!filesystemChecked && !mayPrepareDrvfsRecoveryAtFd(retained.fd, retained.receipt.identity.dev)) {
            parent = undefined;
            fs.closeSync(retained.fd);
            return undefined;
        }
        return { fd: retained.fd, assertCurrent, close() { fs.closeSync(retained.fd); } };
    }
    catch {
        if (parent)
            try {
                fs.closeSync(parent.fd);
            }
            catch { /* Preserve strict fallback. */ }
        return undefined;
    }
}
