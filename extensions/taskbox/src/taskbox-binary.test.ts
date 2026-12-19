import path from "node:path";
import { describe, expect, it } from "vitest";
import { findTaskboxBinary, resolveTaskboxBinary } from "./taskbox-binary.js";
import { resolveAurotroneRoot } from "./taskbox-worker-profile.js";

const AUROTRONE_ROOT = path.resolve(path.sep, "workspace", "aurotrone");
const SIBLING_BINARY = path.resolve(AUROTRONE_ROOT, "../taskbox/bin/taskbox");
const toolsDir = path.resolve(path.sep, "tools");
const pathBinary = path.join(toolsDir, "taskbox");

function discover(executables: string[], options: Parameters<typeof resolveTaskboxBinary>[0] = {}) {
  return {
    aurotroneRoot: AUROTRONE_ROOT,
    pathEnv: toolsDir,
    isExecutable: (candidate: string) => executables.includes(candidate),
    ...options,
  };
}

describe("Taskbox binary resolution", () => {
  it("prefers explicit, then sibling, then PATH, then the bare command", () => {
    const relativePathBinary = path.resolve("relative-tools", "taskbox");
    const explicitBinary = path.resolve(path.sep, "custom", "taskbox");

    expect(resolveTaskboxBinary(discover([], { explicit: explicitBinary }))).toBe(explicitBinary);
    expect(resolveTaskboxBinary(discover([SIBLING_BINARY, pathBinary]))).toBe(SIBLING_BINARY);
    expect(
      resolveTaskboxBinary(discover([SIBLING_BINARY, pathBinary], { aurotroneRoot: undefined })),
    ).toBe(pathBinary);
    expect(
      resolveTaskboxBinary(
        discover([pathBinary], {
          pathEnv: [path.resolve(path.sep, "not-executable"), toolsDir].join(path.delimiter),
        }),
      ),
    ).toBe(pathBinary);
    expect(
      resolveTaskboxBinary(discover([relativePathBinary], { pathEnv: "relative-tools" })),
    ).toBe(relativePathBinary);
    expect(resolveTaskboxBinary(discover([]))).toBe("taskbox");
  });

  it("prefers Windows executables to command scripts in sibling and PATH discovery", () => {
    const executables = [SIBLING_BINARY, pathBinary].flatMap((binary) =>
      ["", ".com", ".bat", ".cmd", ".exe"].map((extension) => `${binary}${extension}`),
    );
    const discovery = discover(executables, { platform: "win32" });
    expect(resolveTaskboxBinary(discovery)).toBe(`${SIBLING_BINARY}.exe`);
    expect(resolveTaskboxBinary({ ...discovery, aurotroneRoot: undefined })).toBe(
      `${pathBinary}.exe`,
    );
  });

  it("preserves Windows PATH directory order ahead of executable suffix preference", () => {
    const first = path.resolve(path.sep, "first-tools");
    const second = path.resolve(path.sep, "second-tools");
    const firstBinary = path.join(first, "taskbox.cmd");
    const secondBinary = path.join(second, "taskbox.exe");
    const executables = new Set([firstBinary, secondBinary]);

    expect(
      resolveTaskboxBinary({
        platform: "win32",
        pathEnv: `${first};${second}`,
        isExecutable: (candidate) => executables.has(candidate),
      }),
    ).toBe(firstBinary);
  });

  it("distinguishes executable discovery from the dispatch fallback", () => {
    const explicitBinary = path.resolve(path.sep, "custom", "taskbox");

    expect(findTaskboxBinary(discover([], { explicit: explicitBinary }))).toBeUndefined();
    expect(findTaskboxBinary(discover([]))).toBeUndefined();
  });

  it("derives the package root from source and bundled plugin roots", () => {
    expect(resolveAurotroneRoot(path.join(AUROTRONE_ROOT, "extensions", "taskbox"))).toBe(
      AUROTRONE_ROOT,
    );
    expect(resolveAurotroneRoot(path.join(AUROTRONE_ROOT, "dist", "extensions", "taskbox"))).toBe(
      AUROTRONE_ROOT,
    );
  });
});
