export declare const realpathSync: ((input: string) => string) & {
    native: (input: string) => string;
};
/** Async on Node; retain runtime-specific native canonicalization guarantees. */
export declare function realpathNative(input: string): Promise<string>;
