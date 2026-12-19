import { type BigIntStats } from "node:fs";
import fs from "node:fs/promises";
/** Pin the published name before releasing a descriptor opened through its stage. */
export declare function openPublicationHandle(targetPath: string, identity: BigIntStats): Promise<fs.FileHandle>;
