var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import fs from "node:fs";
import path from "node:path";
import { inspectDirectoryIdentitySync } from "./directory-guard.js";
import { finalizeCreatedDirectoryModeSync, nodeDirectorySearchOnlyFlags } from "./directory-mode-node.js";
import { FsSafeError } from "./errors.js";
import { getNativeBinding } from "./native.js";
import { captureNativeFdClose } from "./native-binding.js";
import { openExactNativeRootSync } from "./native-parent-admission.js";
import { hasNodeErrorCode } from "./path.js";
import { realpathSync } from "./realpath.js";
import { assertRootIdentityCurrentSync } from "./root-context.js";
import { verifyMkdirDirectory } from "./root-create-native.js";
import { directoryComponentNotDirectoryError } from "./root-errors.js";
import { isSafePathSegment } from "./safe-path-segment.js";
import { inspectFileIdentitySync } from "./strict-file-identity.js";
import { getFsSafeTestHooks } from "./test-hooks.js";
import { pathForWindowsFilesystem } from "./windows-path-alias.js";
export function tryMkdirNativeParents(root, relativePath, mode) {
    try {
        return mkdirOrdinaryNativeParents(root, relativePath, mode);
    }
    catch (error) {
        if (hasNodeErrorCode(error, "ENOTDIR"))
            throw directoryComponentNotDirectoryError(error);
        throw error;
    }
}
function mkdirOrdinaryNativeParents(root, relativePath, mode) {
    if (getFsSafeTestHooks()?.beforeRootFallbackMutation)
        return false;
    const segments = relativePath.split(path.sep === "\\" ? /[\\/]/ : "/");
    if (segments.length < 2 || segments.some(segment => !isSafePathSegment(segment, { allowDotPrefix: true }) || segment.endsWith(".")))
        return false;
    let rootStat;
    assertRootIdentityCurrentSync(root, stat => { rootStat = stat; });
    const target = path.join(root.rootReal, ...segments);
    const parentPath = path.dirname(target);
    try {
        const child = fs.lstatSync(pathForWindowsFilesystem(target), { throwIfNoEntry: false });
        if (child && (!child.isDirectory() || realpathSync.native(pathForWindowsFilesystem(target)) !== target))
            return false;
    }
    catch {
        return false;
    }
    let parentIdentity;
    try {
        parentIdentity = inspectDirectoryIdentitySync(parentPath);
    }
    catch (error) {
        // Reuse this exact Root snapshot and failed parent observation without an
        // intervening await. All opened ancestors still receive fresh native fences.
        return hasNodeErrorCode(error, "ENOENT") ? mkdirMissingParents(root, segments, rootStat, mode) : false;
    }
    try {
        if (realpathSync.native(pathForWindowsFilesystem(parentPath)) !== parentPath)
            return false;
    }
    catch {
        return false;
    }
    return mkdirExistingParent(root, segments, parentIdentity, mode);
}
/** Ordinary missing suffixes need no policy callbacks or repeated path resolution. */
function mkdirMissingParents(root, segments, rootStat, mode) {
    const binding = getNativeBinding("openBeneath", "mkdirChildBeneath");
    if (!binding?.openBeneath || !binding.mkdirChildBeneath || (!binding.mkdirOpenChildBeneath && mode === undefined))
        return false;
    let parentDepth = segments.length - 2;
    let parentPath;
    let parentIdentity;
    for (;;) {
        parentPath = path.join(root.rootReal, ...segments.slice(0, parentDepth));
        try {
            parentIdentity = inspectDirectoryIdentitySync(parentPath, undefined, parentDepth === 0 ? rootStat : undefined);
            if (realpathSync.native(pathForWindowsFilesystem(parentPath)) !== parentPath)
                return false;
            break;
        }
        catch (error) {
            if (!hasNodeErrorCode(error, "ENOENT") || parentDepth === 0)
                return false;
            parentDepth--;
        }
    }
    try {
        const env_1 = { stack: [], error: void 0, hasError: false };
        try {
            const rootOwner = __addDisposableResource(env_1, openExactNativeRootSync(binding, {
                rootPath: root.rootReal, rootIdentity: root.rootIdentity,
            }), false);
            const close = captureNativeFdClose(binding);
            const directories = [];
            const directoryOwner = __addDisposableResource(env_1, { [Symbol.dispose]() {
                    const errors = [];
                    for (const directory of directories.toReversed()) {
                        try {
                            close(directory.fd);
                        }
                        catch (error) {
                            errors.push(error);
                        }
                    }
                    if (errors.length)
                        throw new AggregateError(errors, "mkdir directory close failed");
                } }, false);
            const flags = (mode === undefined ? nodeDirectorySearchOnlyFlags()?.flags ?? fs.constants.O_RDONLY : fs.constants.O_RDONLY) |
                (fs.constants.O_DIRECTORY ?? 0) | (fs.constants.O_NOFOLLOW ?? 0);
            let current = rootOwner.fd;
            if (parentDepth > 0) {
                current = binding.openBeneath(rootOwner.fd, segments.slice(0, parentDepth).join("/"), flags).fd;
                directories.push({ fd: current, pathname: parentPath });
                inspectFileIdentitySync(() => fs.fstatSync(current, { bigint: true }), parentIdentity);
            }
            const assertCurrent = () => {
                assertRootIdentityCurrentSync(root);
                for (const directory of directories)
                    verifyMkdirDirectory(binding, directory.fd, directory.pathname);
                verifyMkdirDirectory(binding, rootOwner.fd, root.rootReal);
            };
            assertCurrent();
            for (const segment of segments.slice(parentDepth)) {
                const child = binding.mkdirOpenChildBeneath
                    ? binding.mkdirOpenChildBeneath(current, segment, mode ?? 0o777, flags)
                    : {
                        created: binding.mkdirChildBeneath(current, segment, mode ?? 0o777),
                        fd: binding.openBeneath(current, segment, flags).fd,
                    };
                parentPath = path.join(parentPath, segment);
                directories.push({ fd: child.fd, pathname: parentPath });
                // Retain every ancestor until the complete suffix is admitted. The
                // post-create fence also precedes the next synchronous child mutation.
                assertCurrent();
                if (mode !== undefined && child.created) {
                    finalizeCreatedDirectoryModeSync(child, mode);
                    assertCurrent();
                }
                current = child.fd;
            }
            return true;
        }
        catch (e_1) {
            env_1.error = e_1;
            env_1.hasError = true;
        }
        finally {
            __disposeResources(env_1);
        }
    }
    catch (error) {
        if (hasNodeErrorCode(error, "ENOTDIR"))
            throw directoryComponentNotDirectoryError(error);
        throw error;
    }
}
function mkdirExistingParent(root, segments, parentIdentity, mode) {
    const env_2 = { stack: [], error: void 0, hasError: false };
    try {
        const target = path.join(root.rootReal, ...segments);
        const parentPath = path.dirname(target);
        const binding = getNativeBinding("openBeneath", "mkdirChildBeneath");
        if (!binding?.openBeneath || !binding.mkdirChildBeneath) {
            throw new FsSafeError("helper-unavailable", "native confined creation is unavailable");
        }
        const rootOwner = __addDisposableResource(env_2, openExactNativeRootSync(binding, {
            rootPath: root.rootReal, rootIdentity: root.rootIdentity,
        }), false);
        verifyMkdirDirectory(binding, rootOwner.fd, root.rootReal);
        const flags = (mode === undefined ? nodeDirectorySearchOnlyFlags()?.flags ?? fs.constants.O_RDONLY : fs.constants.O_RDONLY) |
            (fs.constants.O_DIRECTORY ?? 0) | (fs.constants.O_NOFOLLOW ?? 0);
        const close = captureNativeFdClose(binding);
        const parent = binding.openBeneath(rootOwner.fd, segments.slice(0, -1).join("/"), flags).fd;
        const parentOwner = __addDisposableResource(env_2, { [Symbol.dispose]() { close(parent); } }, false);
        inspectFileIdentitySync(() => fs.fstatSync(parent, { bigint: true }), parentIdentity);
        verifyMkdirDirectory(binding, parent, parentPath);
        assertRootIdentityCurrentSync(root);
        const name = segments.at(-1);
        const child = binding.mkdirOpenChildBeneath
            ? binding.mkdirOpenChildBeneath(parent, name, mode ?? 0o777, flags)
            : {
                created: binding.mkdirChildBeneath(parent, name, mode ?? 0o777),
                fd: binding.openBeneath(parent, name, flags).fd,
            };
        const childOwner = __addDisposableResource(env_2, { [Symbol.dispose]() { close(child.fd); } }, false);
        assertRootIdentityCurrentSync(root);
        verifyMkdirDirectory(binding, child.fd, target);
        inspectDirectoryIdentitySync(parentPath, parentIdentity);
        verifyMkdirDirectory(binding, parent, parentPath);
        verifyMkdirDirectory(binding, rootOwner.fd, root.rootReal);
        if (mode !== undefined && child.created) {
            finalizeCreatedDirectoryModeSync(child, mode);
            verifyMkdirDirectory(binding, child.fd, target);
            verifyMkdirDirectory(binding, parent, parentPath);
            verifyMkdirDirectory(binding, rootOwner.fd, root.rootReal);
            assertRootIdentityCurrentSync(root);
        }
        return true;
    }
    catch (e_2) {
        env_2.error = e_2;
        env_2.hasError = true;
    }
    finally {
        __disposeResources(env_2);
    }
}
