export declare const realpathSync: ((input: string) => string) & {
    native: (input: string) => string;
};
/** POSIX async canonicalization retains Bun's native path and record-lock semantics. */
export declare function realpathNative(input: string): Promise<string>;
