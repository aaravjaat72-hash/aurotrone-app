import {
  writeSiblingTempFile as writeSiblingTempFileBase,
  type WriteSiblingTempFileOptions,
} from "@aurotrone/fs-safe/advanced";

export async function writeSiblingTempFile<T>(options: WriteSiblingTempFileOptions<T>) {
  return await writeSiblingTempFileBase({
    ...options,
    producerIsolation: "private-directory",
    allowDrvfsRenameRecovery: options.allowDrvfsRenameRecovery ?? true,
  });
}
