import fsSync, {} from "node:fs";
import path from "node:path";
import { sameFileIdentityForCleanup } from "./file-identity.js";
import { getNativeBinding } from "./native.js";
import { captureNativeFdClose } from "./native-binding.js";
import { annotateReadOnlyOpenError } from "./file-open-error.js";
export function nativeOpenFlags(flags) {
    const closeOnExec = fsSync.constants.O_CLOEXEC;
    return (flags |
        (closeOnExec ?? 0) |
        (typeof fsSync.constants.O_NOFOLLOW === "number" ? fsSync.constants.O_NOFOLLOW : 0));
}
export function removeNativeCreatedFileIfStillPinned(params) {
    if (!params.created) {
        return;
    }
    try {
        const parentPathStat = fsSync.lstatSync(params.parentPath, { bigint: true });
        const parentFdStat = fsSync.fstatSync(params.parentFd, { bigint: true });
        const targetPath = path.join(params.parentPath, params.basename);
        const target = fsSync.lstatSync(targetPath, { bigint: true });
        if (!parentPathStat.isSymbolicLink() && parentPathStat.isDirectory() &&
            sameFileIdentityForCleanup(parentPathStat, parentFdStat) &&
            !target.isSymbolicLink() && target.isFile() &&
            sameFileIdentityForCleanup(target, params.created)) {
            fsSync.rmSync(targetPath);
        }
    }
    catch {
        // Failed cleanup leaves a fail-closed artifact instead of deleting an
        // unverified pathname.
    }
}
export async function createNativeExclusiveFile(targetPath, mode) {
    const binding = getNativeBinding("openBeneath");
    if (!binding) {
        return undefined;
    }
    const closeFd = captureNativeFdClose(binding);
    const parentPath = path.dirname(targetPath);
    const basename = path.basename(targetPath);
    const parentFd = fsSync.openSync(parentPath, fsSync.constants.O_RDONLY |
        (typeof fsSync.constants.O_DIRECTORY === "number" ? fsSync.constants.O_DIRECTORY : 0));
    let fd;
    let created;
    try {
        let opened;
        try {
            opened = binding.openBeneath(parentFd, basename, nativeOpenFlags(fsSync.constants.O_WRONLY | fsSync.constants.O_CREAT | fsSync.constants.O_EXCL));
        }
        catch (error) {
            // The parent open above and every post-create operation remain untagged.
            // Only this exclusive-open failure has enough provenance for a caller to
            // classify a Windows lock-file denial without swallowing setup failures.
            const openError = error;
            if (process.platform === "win32" && openError.code === "EPERM") {
                openError.path = targetPath;
            }
            annotateReadOnlyOpenError(error, targetPath);
            throw error;
        }
        fd = opened.fd;
        fsSync.fchmodSync(fd, mode);
        created = fsSync.fstatSync(fd, { bigint: true });
        const ownedFd = fd;
        let open = true;
        return {
            fd: ownedFd,
            async close() {
                if (open) {
                    open = false;
                    closeFd(ownedFd);
                }
            },
            async writeFile(data, encoding) {
                const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data, encoding ?? "utf8");
                let offset = 0;
                while (offset < buffer.byteLength) {
                    const written = fsSync.writeSync(ownedFd, buffer, offset, buffer.byteLength - offset);
                    if (written <= 0) {
                        throw Object.assign(new Error("native file write made no progress"), { code: "EIO" });
                    }
                    offset += written;
                }
            },
        };
    }
    catch (error) {
        if (fd !== undefined) {
            try {
                closeFd(fd);
            }
            catch {
                // Preserve the original error.
            }
            removeNativeCreatedFileIfStillPinned({
                parentPath,
                parentFd,
                basename,
                created,
            });
        }
        throw error;
    }
    finally {
        try {
            fsSync.closeSync(parentFd);
        }
        catch { /* Preserve the creation outcome. */ }
    }
}
