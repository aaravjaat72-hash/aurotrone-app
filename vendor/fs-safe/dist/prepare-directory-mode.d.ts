import { type AtomicIo, type Procedure } from "./atomic-io.js";
import type { AtomicMutation } from "./replace-file-mutation.js";
/** Retain numeric compatibility; preservation distinguishes exclusive creation from EEXIST. */
export declare function prepareDirectoryMode(io: AtomicIo, params: {
    dirPath: string;
    mode: number | "preserve";
    mutation?: AtomicMutation;
    ignoreChmodError?: boolean;
    allowDrvfsRenameRecovery?: boolean;
}): Procedure<void>;
