export interface FilesystemRestrictedLaunchOptions {
    executable: string;
    args?: readonly string[];
    cwd?: string;
    /** Applied only to the target after the filesystem restriction is active. */
    env?: Readonly<Record<string, string>>;
    /** Existing files or directory trees that may be read and executed. */
    readOnlyPaths: readonly string[];
    /** Existing files or directory trees that may also be modified. */
    readWritePaths: readonly string[];
}
/** Prepare an exec wrapper for the caller's existing process owner.
 * This does not spawn or restrict the current process. The wrapper fails before
 * target execution if the kernel cannot enforce the complete filesystem policy.
 * Inherited descriptors remain capabilities; callers must select them explicitly.
 */
export declare function prepareFilesystemRestrictedLaunch(options: FilesystemRestrictedLaunchOptions): {
    command: string;
    args: string[];
};
