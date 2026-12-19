import { FsSafeError } from "./errors.js";
/** Exact nonprivate stage facts from one fresh named/retained observation. */
export function nativeStagedFileMode(binding, parentFd, name, fd, expectedMode) {
    if (typeof binding.stagedFileMetadata !== "function")
        return undefined;
    const stat = binding.stagedFileMetadata(parentFd, name, fd);
    if (!stat || typeof stat.mode !== "bigint" || stat.mode < 0n || stat.mode > 0xffffffffn ||
        typeof stat.nlink !== "bigint" || stat.nlink !== 1n || (stat.mode & 61440n) !== 32768n) {
        throw new FsSafeError("path-mismatch", "staged entry no longer names the exclusive created file");
    }
    const mode = Number(stat.mode & 4095n);
    if (expectedMode !== undefined && mode !== expectedMode) {
        throw new FsSafeError("insecure-permissions", "filesystem did not enforce the staged file mode");
    }
    return mode;
}
export function assertNativeStaging(binding) {
    if ([
        binding.closeOwnedFd,
        binding.createStagedFile,
        binding.stagedFileMatches,
        binding.removeStagedFile,
        binding.renameReplaceAsync,
        binding.renameNoReplaceAsync,
    ].some((fn) => typeof fn !== "function")) {
        throw new FsSafeError("helper-unavailable", "native retained-directory staging is unavailable");
    }
}
export function assertStagedFileBasename(name, portable) {
    if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\0") ||
        (portable && /[\\:\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(name))) {
        throw new FsSafeError("invalid-path", "publication requires one direct-child basename");
    }
}
