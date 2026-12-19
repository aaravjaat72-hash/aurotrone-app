/** Preserve verified existing directories; finalize exclusively created directories at 0700. */
export type DirectoryMode = number | "preserve";
export declare function rejectPrivateDirectoryPreservation(mode: DirectoryMode | undefined): asserts mode is number | undefined;
