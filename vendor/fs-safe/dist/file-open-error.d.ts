/** Enrich only an attempted open whose absolute pathname is known by its owner. */
export declare function annotateReadOnlyOpenError(error: unknown, filePath: string): void;
