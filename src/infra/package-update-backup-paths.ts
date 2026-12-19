export function isLegacyPackageBackupName(name: string): boolean {
  return /^\.aurotrone[.-]package-backup-\d+-\d+$/u.test(name);
}

export function isPackageUpdateRecoveryArtifactName(name: string): boolean {
  return /^\.aurotrone[.-]package-(?:backup-|activation-)/u.test(name);
}
