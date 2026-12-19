import fs, {} from "node:fs";
import path from "node:path";
import { sidecarStagingPath, cleanupSidecarStages } from "./sidecar-lock-staging.js";
import { createSuppressedError } from "./suppressed-error.js";
import { FsSafeError } from "./errors.js";
import { sameFileIdentity, sameFileIdentityForCleanup } from "./file-identity.js";
import { readSidecarLockRawSnapshotSync } from "./sidecar-lock-reclaim.js";
import { isHardlinkFallbackError } from "./hardlink-fallback.js";
import { getNativeBinding } from "./native.js";
import { noReplaceUnavailable } from "./native-noreplace.js";
import { getFsSafeTestHooks } from "./test-hooks.js";
function optionalDirectoryPersistence(error) {
    return ["EACCES", "EPERM", "EINVAL", "ENOTSUP", "EOPNOTSUPP"].includes(error?.code ?? "");
}
function openPublicationParent(target) {
    try {
        return fs.openSync(path.dirname(target), fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY ?? 0));
    }
    catch (error) {
        if (!optionalDirectoryPersistence(error))
            throw error;
    }
}
// Final lock ownership never comes from staging cleanup or an observed PID.
class SidecarPublication {
    targetPath;
    raw;
    options;
    temporaryPath;
    identity;
    temporaryIdentity;
    publishedIdentity;
    published = false;
    ownedParent;
    parentIdentity;
    close() {
        const fd = this.ownedParent;
        this.ownedParent = undefined;
        if (fd !== undefined)
            try {
                fs.closeSync(fd);
            }
            catch { /* Preserve the creation outcome. */ }
    }
    constructor(targetPath, raw, options) {
        this.targetPath = targetPath;
        this.raw = raw;
        this.options = options;
        if (!options.nativeParent) {
            const binding = getNativeBinding();
            if (binding && (binding.renameNoReplace || binding.linkBeneath)) {
                this.ownedParent = openPublicationParent(targetPath);
                if (this.ownedParent !== undefined)
                    options = { ...options, nativeParent: { fd: this.ownedParent, binding } };
            }
        }
        this.options = options;
        try {
            this.parentIdentity = options.nativeParent
                ? fs.fstatSync(options.nativeParent.fd, { bigint: true })
                : fs.statSync(path.dirname(targetPath), { bigint: true });
            this.temporaryPath = sidecarStagingPath(targetPath);
            cleanupSidecarStages(targetPath, candidate => {
                this.assertParent();
                if (candidate)
                    options.assertCleanupCandidate?.(candidate);
            }, options.nativeParent);
        }
        catch (error) {
            this.close();
            throw error;
        }
    }
    assertParent() {
        this.options.assertCurrent?.();
        const parent = fs.statSync(path.dirname(this.targetPath), { bigint: true });
        if (!parent.isDirectory() || !sameFileIdentityForCleanup(parent, this.parentIdentity)) {
            throw new FsSafeError("path-mismatch", "sidecar publication parent changed");
        }
    }
    remember(fd, exclusive = false) {
        this.published = exclusive;
        this.identity = fs.fstatSync(fd, { bigint: true });
        if (this.options.requireExactIdentity && (!this.identity.isFile() || this.identity.nlink !== 1n ||
            !sameFileIdentityForCleanup(this.identity, this.identity))) {
            throw new FsSafeError("path-mismatch", "sidecar stage has no exact creation identity");
        }
        return this.identity;
    }
    assertNamed(name, fd, links) {
        this.assertParent();
        const opened = fs.fstatSync(fd, { bigint: true });
        const named = fs.lstatSync(name, { bigint: true });
        const previous = name === this.temporaryPath ? this.temporaryIdentity : this.publishedIdentity;
        const pathStable = !previous || sameFileIdentityForCleanup(named, previous);
        const heldMatches = this.identity && (this.options.requireExactIdentity
            ? sameFileIdentityForCleanup(opened, this.identity) : sameFileIdentity(opened, this.identity));
        let namedMatches = this.identity && sameFileIdentityForCleanup(named, this.identity);
        if (!namedMatches && !this.options.requireExactIdentity && named.isFile() && !named.isSymbolicLink()) {
            // Raw lock ownership already tolerates descriptor/path identity drift:
            // verify the complete in-memory owner token through a stable pathname.
            const snapshot = readSidecarLockRawSnapshotSync(name, { allowDescriptorIdentityDrift: true });
            namedMatches = !!snapshot?.stat && snapshot.raw === this.raw && sameFileIdentityForCleanup(named, snapshot.stat);
        }
        if (!opened.isFile() || !named.isFile() || named.isSymbolicLink() || !heldMatches ||
            !namedMatches || !pathStable || opened.nlink !== links || named.nlink !== links) {
            throw new FsSafeError("path-mismatch", "sidecar publication identity changed");
        }
        if (name === this.temporaryPath)
            this.temporaryIdentity ??= named;
        else
            this.publishedIdentity ??= named;
    }
    publish(fd) {
        this.assertNamed(this.temporaryPath, fd, 1n);
        getFsSafeTestHooks()?.beforeSidecarLockPublish?.(this.targetPath, this.temporaryPath);
        this.assertNamed(this.temporaryPath, fd, 1n);
        const native = this.options.nativeParent;
        const source = path.basename(this.temporaryPath), target = path.basename(this.targetPath);
        if (native?.binding.renameNoReplace) {
            try {
                native.binding.renameNoReplace(native.fd, source, native.fd, target);
                this.published = true;
            }
            catch (error) {
                if (!noReplaceUnavailable(error, "sidecar publication", true)) {
                    if (error.code === "EEXIST")
                        this.options.onConflict?.(error);
                    throw error;
                }
            }
        }
        if (!this.published) {
            try {
                if (native?.binding.linkBeneath)
                    native.binding.linkBeneath(native.fd, source, native.fd, target);
                else
                    fs.linkSync(this.temporaryPath, this.targetPath);
                this.published = true;
            }
            catch (error) {
                // These errors establish that linking cannot publish here. Permission
                // refusals still have to pass the final exclusive open; never mask it.
                if (isHardlinkFallbackError(error))
                    return false;
                if (error.code === "EEXIST")
                    this.options.onConflict?.(error);
                throw error;
            }
            this.assertNamed(this.targetPath, fd, 2n);
            this.assertNamed(this.temporaryPath, fd, 2n);
            this.removeTemporary(fd);
        }
        this.finish(fd);
        return true;
    }
    finish(fd) {
        this.assertNamed(this.targetPath, fd, 1n);
        const native = this.options.nativeParent;
        const parent = native?.fd ?? (process.platform !== "win32" ? openPublicationParent(this.targetPath) : undefined);
        if (parent !== undefined) {
            try {
                this.assertParent();
                try {
                    fs.fsyncSync(parent);
                }
                catch (error) {
                    if (!optionalDirectoryPersistence(error))
                        throw error;
                }
            }
            finally {
                if (!native)
                    fs.closeSync(parent);
            }
        }
        this.assertNamed(this.targetPath, fd, 1n);
    }
    cleanup(fd) {
        if (this.published)
            this.removeName(this.targetPath, fd);
        this.removeTemporary(fd);
    }
    removeTemporary(fd) {
        this.removeName(this.temporaryPath, fd);
    }
    removeName(pathname, fd) {
        if (!this.identity)
            return;
        this.assertParent();
        const current = fs.lstatSync(pathname, { bigint: true, throwIfNoEntry: false });
        if (!current)
            return;
        const expected = pathname === this.temporaryPath ? this.temporaryIdentity ?? this.identity
            : this.publishedIdentity ?? this.identity;
        if (!current.isFile() || current.isSymbolicLink() || !sameFileIdentityForCleanup(current, expected)) {
            return;
        }
        const native = this.options.nativeParent;
        if (native?.binding.removeStagedFile) {
            const removed = native.binding.removeStagedFile(native.fd, path.basename(pathname), fd);
            if (removed !== "removed" && removed !== "name-absent") {
                throw new FsSafeError("path-mismatch", "sidecar stage cleanup lost identity");
            }
        }
        else
            fs.unlinkSync(pathname);
    }
}
export function createSidecarFileSync(targetPath, raw, open, options = {}) {
    const publication = new SidecarPublication(targetPath, raw, options);
    let fd;
    try {
        publication.assertParent();
        fd = open(publication.temporaryPath);
        let identity = publication.remember(fd);
        options.prepare?.(fd);
        fs.writeFileSync(fd, raw, "utf8");
        fs.fsyncSync(fd);
        if (!publication.publish(fd)) {
            publication.removeTemporary(fd);
            const stagedFd = fd;
            fd = undefined;
            fs.closeSync(stagedFd);
            publication.assertParent();
            fd = open(targetPath);
            identity = publication.remember(fd, true);
            options.prepare?.(fd);
            // Unwritten NUL padding keeps even a complete JSON prefix unverifiable
            // until the trailing ownership token has also been written.
            fs.ftruncateSync(fd, Buffer.byteLength(raw));
            fs.writeFileSync(fd, raw, "utf8");
            fs.fsyncSync(fd);
            publication.finish(fd);
        }
        return { fd, identity };
    }
    catch (error) {
        if (fd !== undefined) {
            try {
                try {
                    publication.cleanup(fd);
                }
                finally {
                    fs.closeSync(fd);
                }
            }
            catch (cleanupError) {
                throw createSuppressedError(error, cleanupError, "sidecar preparation and cleanup both failed");
            }
        }
        throw error;
    }
    finally {
        publication.close();
    }
}
export async function createSidecarFile(targetPath, raw, open, options = {}) {
    const publication = new SidecarPublication(targetPath, raw, options);
    let handle;
    try {
        publication.assertParent();
        handle = await open(publication.temporaryPath);
        let identity = publication.remember(handle.fd);
        options.prepare?.(handle.fd);
        await handle.writeFile(raw, "utf8");
        fs.fsyncSync(handle.fd);
        if (!publication.publish(handle.fd)) {
            publication.removeTemporary(handle.fd);
            const stagedHandle = handle;
            handle = undefined;
            await stagedHandle.close();
            publication.assertParent();
            handle = await open(targetPath);
            identity = publication.remember(handle.fd, true);
            options.prepare?.(handle.fd);
            fs.ftruncateSync(handle.fd, Buffer.byteLength(raw));
            await handle.writeFile(raw, "utf8");
            fs.fsyncSync(handle.fd);
            publication.finish(handle.fd);
        }
        return { handle, identity };
    }
    catch (error) {
        if (handle) {
            try {
                try {
                    publication.cleanup(handle.fd);
                }
                finally {
                    await handle.close();
                }
            }
            catch (cleanupError) {
                throw createSuppressedError(cleanupError, error, "sidecar preparation and cleanup both failed");
            }
        }
        throw error;
    }
    finally {
        publication.close();
    }
}
