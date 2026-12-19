import { type ReplaceFileAtomicOptions } from "./replace-file.js";
import type { DirectoryMode } from "./directory-mode-options.js";
export type WriteTextAtomicOptions = Pick<ReplaceFileAtomicOptions, "beforeRename" | "tempPrefix" | "allowDrvfsRenameRecovery"> & {
    mode?: number;
    dirMode?: DirectoryMode;
    trailingNewline?: boolean;
    /** Defaults to true; false skips file and parent fsync without changing replacement. */
    durable?: boolean;
};
export declare function writeTextAtomic(filePath: string, content: string, options?: WriteTextAtomicOptions): Promise<void>;
