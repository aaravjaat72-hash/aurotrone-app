import { type ChildProcess, type SpawnOptions } from "node:child_process";
import type { ProcessIdentity } from "./identity.js";
export type WindowsJobSpawnOptions = {
    readonly executable: string;
    readonly commandLine: string;
    readonly stdin?: "null" | "pipe";
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string>>;
};
export declare class WindowsJob implements Disposable {
    private constructor();
    static create(options?: {
        name?: string;
        killOnJobClose?: boolean;
        allowBreakaway?: boolean;
    }): WindowsJob;
    static open(name: string): WindowsJob | null;
    assignCurrentProcess(): void;
    assignProcess(target: PinnedProcess): void;
    spawn(options: WindowsJobSpawnOptions): WindowsJobChild;
    processIds(): number[];
    accounting(): {
        readonly activeProcesses: number;
        readonly totalProcesses: number;
        readonly terminatedProcesses: number;
    };
    terminate(exitCode: number): void;
    close(): void;
    [Symbol.dispose](): void;
}
export declare class WindowsJobChild implements Disposable {
    private constructor();
    get pid(): number;
    readStdout(maxBytes: number): Buffer | null;
    readStderr(maxBytes: number): Buffer | null;
    /** A positive result has already released that prefix; acceptance is not consumption. */
    writeStdin(bytes: Buffer): number | null;
    closeStdin(): void;
    exitCode(): number | null;
    close(): void;
    [Symbol.dispose](): void;
}
export declare class PinnedProcess implements Disposable {
    private constructor();
    static open(pid: number, options?: {
        expect?: {
            imagePath?: string;
            startTimeMicros?: number;
        };
        access?: "observe" | "lifetime-owner" | "job-member";
    }): PinnedProcess | null;
    get identity(): ProcessIdentity;
    get imagePath(): string;
    get access(): "observe" | "lifetime-owner" | "job-member";
    close(): void;
    [Symbol.dispose](): void;
}
export declare function isCurrentProcessInJob(): boolean;
/** Assign the current process and consume the owner, retaining its handle until OS process exit. */
export declare function retainCurrentProcessJobUntilExit(job: WindowsJob): void;
/** The verified owner receives the only handle to a fresh job containing this process. */
export declare function bindCurrentProcessLifetimeTo(owner: PinnedProcess, options?: {
    allowBreakaway?: boolean;
}): void;
export declare function isSupported(): boolean;
export type WindowsProcessSpawnOptions = SpawnOptions & {
    readonly breakawayFromJob?: boolean;
};
/**
 * A native launcher preserves stdio while the payload explicitly leaves containing Jobs.
 * The returned PID and kill/abort target the launcher; callers own payload settlement.
 * JSON IPC is preserved, but Node sendHandle targets the launcher and is unsupported.
 */
export declare function spawnWindowsProcess(command: string, args: readonly string[], options?: WindowsProcessSpawnOptions): ChildProcess;
