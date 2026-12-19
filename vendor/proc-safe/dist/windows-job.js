import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { ProcSafeError } from "./errors.js";
import { fromNativeError } from "./native-error.js";
import { getNativeBinding, validatePid } from "./native.js";
const key = Symbol();
const jobs = new WeakMap();
const children = new WeakMap();
const pinned = new WeakMap();
let createChild;
function call(fn) {
    try {
        return fn();
    }
    catch (error) {
        throw fromNativeError(error);
    }
}
function binding() {
    if (process.platform !== "win32" || !["arm64", "x64"].includes(process.arch)) {
        throw new ProcSafeError("unsupported-platform", "Windows jobs require Windows x64 or arm64");
    }
    const native = getNativeBinding();
    if (!native?.createWindowsJob || !native.openWindowsJob || !native.openPinnedProcess || !native.isCurrentProcessInJob) {
        throw new ProcSafeError("helper-unavailable", "native Windows jobs are unavailable");
    }
    return native;
}
function nativeOwner(map, value) {
    const native = map.get(value);
    if (!native)
        throw new ProcSafeError("invalid-argument", "resource is closed or is not an owned resource");
    return native;
}
function text(value, label, empty = false) {
    if (typeof value !== "string" || (!empty && value.length === 0) || value.includes("\0")) {
        throw new ProcSafeError("invalid-argument", `${label} must be a ${empty ? "" : "nonempty "}string without NUL`);
    }
    return value;
}
function uint(value, label, min = 0) {
    if (!Number.isInteger(value) || value < min || value > 0xffffffff) {
        throw new ProcSafeError("invalid-argument", `${label} must be an unsigned 32-bit integer${min ? " greater than zero" : ""}`);
    }
    return value;
}
export class WindowsJob {
    constructor(native, token) {
        if (token !== key)
            throw new ProcSafeError("invalid-argument", "use WindowsJob.create or WindowsJob.open");
        jobs.set(this, native);
        Object.freeze(this);
    }
    static create(options) {
        const native = binding();
        const name = options?.name === undefined ? undefined : text(options.name, "name");
        const kill = options?.killOnJobClose ?? true;
        if (typeof kill !== "boolean")
            throw new ProcSafeError("invalid-argument", "killOnJobClose must be boolean");
        const allowBreakaway = options?.allowBreakaway ?? false;
        if (typeof allowBreakaway !== "boolean")
            throw new ProcSafeError("invalid-argument", "allowBreakaway must be boolean");
        return new WindowsJob(call(() => native.createWindowsJob(name, kill, allowBreakaway)), key);
    }
    static open(name) {
        const native = binding();
        text(name, "name");
        const resource = call(() => native.openWindowsJob(name));
        return resource === null ? null : new WindowsJob(resource, key);
    }
    assignCurrentProcess() { call(() => nativeOwner(jobs, this).assignCurrent()); }
    assignProcess(target) { call(() => nativeOwner(jobs, this).assign(nativeOwner(pinned, target))); }
    spawn(options) {
        const job = nativeOwner(jobs, this);
        text(options.executable, "executable");
        text(options.commandLine, "commandLine");
        if (options.stdin !== undefined && options.stdin !== "null" && options.stdin !== "pipe") {
            throw new ProcSafeError("invalid-argument", "stdin must be null or pipe");
        }
        if (options.cwd !== undefined)
            text(options.cwd, "cwd");
        let environment;
        if (options.env !== undefined) {
            const seen = new Set();
            environment = Object.entries(options.env).map(([name, value]) => {
                text(name, "environment name");
                text(value, "environment value", true);
                const folded = name.toUpperCase();
                if (name.includes("=") || seen.has(folded)) {
                    throw new ProcSafeError("invalid-argument", "environment names must be unique ignoring case and contain no equals sign");
                }
                seen.add(folded);
                return `${name}=${value}`;
            }).sort((a, b) => a.toUpperCase() < b.toUpperCase() ? -1 : a.toUpperCase() > b.toUpperCase() ? 1 : 0);
        }
        return createChild(call(() => job.spawn(options.executable, options.commandLine, options.cwd, environment, options.stdin === "pipe")));
    }
    processIds() { return call(() => nativeOwner(jobs, this).processIds()); }
    accounting() {
        return Object.freeze(call(() => nativeOwner(jobs, this).accounting()));
    }
    terminate(exitCode) { uint(exitCode, "exitCode"); call(() => nativeOwner(jobs, this).terminate(exitCode)); }
    close() {
        const resource = jobs.get(this);
        if (resource) {
            jobs.delete(this);
            call(() => resource.close());
        }
    }
    [Symbol.dispose]() { this.close(); }
}
export class WindowsJobChild {
    constructor(native, token) {
        if (token !== key)
            throw new ProcSafeError("invalid-argument", "children are created by WindowsJob.spawn");
        children.set(this, native);
        Object.freeze(this);
    }
    static { createChild = native => new WindowsJobChild(native, key); }
    get pid() { return call(() => nativeOwner(children, this).pid); }
    readStdout(maxBytes) { uint(maxBytes, "maxBytes", 1); return call(() => nativeOwner(children, this).readStdout(maxBytes)); }
    readStderr(maxBytes) { uint(maxBytes, "maxBytes", 1); return call(() => nativeOwner(children, this).readStderr(maxBytes)); }
    /** A positive result has already released that prefix; acceptance is not consumption. */
    writeStdin(bytes) {
        if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > 0xffffffff) {
            throw new ProcSafeError("invalid-argument", "stdin bytes must be a nonempty Buffer with unsigned 32-bit length");
        }
        return call(() => nativeOwner(children, this).writeStdin(bytes));
    }
    closeStdin() { call(() => nativeOwner(children, this).closeStdin()); }
    exitCode() { return call(() => nativeOwner(children, this).exitCode()); }
    close() {
        const resource = children.get(this);
        if (resource) {
            children.delete(this);
            call(() => resource.close());
        }
    }
    [Symbol.dispose]() { this.close(); }
}
export class PinnedProcess {
    constructor(native, token) {
        if (token !== key)
            throw new ProcSafeError("invalid-argument", "use PinnedProcess.open");
        pinned.set(this, native);
        Object.freeze(this);
    }
    static open(pid, options) {
        const native = binding();
        validatePid(pid);
        const expect = options?.expect;
        const access = options?.access ?? "observe";
        if (access !== "observe" && access !== "lifetime-owner" && access !== "job-member") {
            throw new ProcSafeError("invalid-argument", "access must be observe, lifetime-owner, or job-member");
        }
        if (expect?.imagePath !== undefined)
            text(expect.imagePath, "imagePath");
        if (expect?.startTimeMicros !== undefined && (!Number.isSafeInteger(expect.startTimeMicros) || expect.startTimeMicros < 0)) {
            throw new ProcSafeError("invalid-argument", "startTimeMicros must be a nonnegative safe integer");
        }
        const resource = call(() => native.openPinnedProcess(pid, expect?.imagePath, expect?.startTimeMicros, access));
        return resource === null ? null : new PinnedProcess(resource, key);
    }
    get identity() { return Object.freeze(call(() => nativeOwner(pinned, this).identity)); }
    get imagePath() { return call(() => nativeOwner(pinned, this).imagePath); }
    get access() { return call(() => nativeOwner(pinned, this).access); }
    close() {
        const resource = pinned.get(this);
        if (resource) {
            pinned.delete(this);
            call(() => resource.close());
        }
    }
    [Symbol.dispose]() { this.close(); }
}
export function isCurrentProcessInJob() { return call(() => binding().isCurrentProcessInJob()); }
/** Assign the current process and consume the owner, retaining its handle until OS process exit. */
export function retainCurrentProcessJobUntilExit(job) {
    call(() => nativeOwner(jobs, job).retain());
    jobs.delete(job);
}
/** The verified owner receives the only handle to a fresh job containing this process. */
export function bindCurrentProcessLifetimeTo(owner, options) {
    const allowBreakaway = options?.allowBreakaway ?? false;
    if (typeof allowBreakaway !== "boolean")
        throw new ProcSafeError("invalid-argument", "allowBreakaway must be boolean");
    call(() => nativeOwner(pinned, owner).bindLifetime(allowBreakaway));
}
export function isSupported() { try {
    binding();
    return true;
}
catch {
    return false;
} }
/**
 * A native launcher preserves stdio while the payload explicitly leaves containing Jobs.
 * The returned PID and kill/abort target the launcher; callers own payload settlement.
 * JSON IPC is preserved, but Node sendHandle targets the launcher and is unsupported.
 */
export function spawnWindowsProcess(command, args, options = {}) {
    const { breakawayFromJob = false, ...spawnOptions } = options;
    if (typeof breakawayFromJob !== "boolean")
        throw new ProcSafeError("invalid-argument", "breakawayFromJob must be boolean");
    if (!breakawayFromJob)
        return spawn(command, [...args], spawnOptions);
    binding();
    text(command, "command");
    if (!path.win32.isAbsolute(command))
        throw new ProcSafeError("invalid-argument", "breakaway spawning requires an absolute executable path");
    for (const arg of args)
        text(arg, "argument", true);
    if (spawnOptions.shell)
        throw new ProcSafeError("invalid-argument", "breakaway spawning does not support a shell");
    const require = createRequire(import.meta.url);
    const nativePackage = require.resolve(`@openclaw/proc-safe-win32-${process.arch}-msvc`);
    const launcher = path.join(path.dirname(nativePackage), "proc-safe-spawn.exe");
    // Node supplies all pipes and its CRT descriptor table to the native launcher.
    // The payload inherits them unchanged, including the existing JSON IPC channel.
    return spawn(launcher, [spawnOptions.windowsVerbatimArguments ? "verbatim" : "quoted", spawnOptions.argv0 ?? command, command, ...args], {
        ...spawnOptions,
        argv0: undefined,
        windowsVerbatimArguments: false,
    });
}
