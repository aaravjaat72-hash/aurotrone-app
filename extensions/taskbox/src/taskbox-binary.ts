import path from "node:path";
import { executableFileExistsSync } from "aurotrone/plugin-sdk/path-existence-runtime";

type TaskboxBinaryOptions = {
  cwd?: string;
  explicit?: string;
  isExecutable?: (candidate: string) => boolean;
  aurotroneRoot?: string;
  pathEnv?: string;
  platform?: NodeJS.Platform;
};

function binaryCandidates(base: string, platform: NodeJS.Platform): string[] {
  return platform === "win32"
    ? [".exe", ".cmd", ".bat", ".com", ""].map((suffix) => `${base}${suffix}`)
    : [base];
}

export function resolveTaskboxBinary(params: TaskboxBinaryOptions): string {
  return params.explicit || findTaskboxBinary(params) || "taskbox";
}

export function findTaskboxBinary(params: TaskboxBinaryOptions): string | undefined {
  const platform = params.platform ?? process.platform;
  const isExecutable =
    params.isExecutable ?? ((candidate) => executableFileExistsSync(candidate, platform));
  if (params.explicit) {
    const candidate = params.cwd ? path.resolve(params.cwd, params.explicit) : params.explicit;
    return isExecutable(candidate) ? params.explicit : undefined;
  }
  if (params.aurotroneRoot) {
    const siblingBase = path.resolve(
      params.cwd ?? ".",
      params.aurotroneRoot,
      "../taskbox/bin/taskbox",
    );
    for (const candidate of binaryCandidates(siblingBase, platform)) {
      if (isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  const delimiter = platform === "win32" ? ";" : ":";
  const executableNames = binaryCandidates("taskbox", platform);
  for (const directory of (params.pathEnv ?? "").split(delimiter)) {
    if (!directory) {
      continue;
    }
    for (const name of executableNames) {
      const candidate = path.resolve(params.cwd ?? ".", directory, name);
      if (isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}
