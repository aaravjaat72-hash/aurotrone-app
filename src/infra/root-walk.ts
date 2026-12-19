import { root, type RootWalkEntry, type RootWalkOptions } from "@aurotrone/fs-safe/root";

export type { RootWalkEntry, RootWalkOptions } from "@aurotrone/fs-safe/root";

export async function* walkRootDirectory(
  rootDir: string,
  relativePath: string,
  options: RootWalkOptions,
): AsyncGenerator<RootWalkEntry> {
  const capability = await root(rootDir);
  yield* capability.walk(relativePath, options);
}
