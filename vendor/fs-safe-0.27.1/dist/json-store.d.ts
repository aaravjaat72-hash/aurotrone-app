import type { DirectoryMode } from "./directory-mode-options.js";
import { type JsonFileStoreOptions, type JsonStore, type JsonStoreLockOptions } from "./json-document-store.js";
export type JsonStoreOptions<T> = JsonFileStoreOptions & {
    filePath: string;
    dirMode?: DirectoryMode;
    mode?: number;
};
export type { JsonFileStoreOptions, JsonStore, JsonStoreLockOptions };
export declare function jsonStore<T>(options: JsonStoreOptions<T>): JsonStore<T>;
