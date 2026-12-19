export function julyLegacyCryptoStoreOptions(storageRootDir: string) {
  return {
    namespace: "legacy-crypto-migration",
    maxEntries: 10,
    env: { AUROTRONE_STATE_DIR: storageRootDir },
  };
}
