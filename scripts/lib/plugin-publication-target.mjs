export function isPluginPublicationEnabled(packageJson, target) {
  return (
    packageJson.aurotrone?.build?.bundledDist !== true &&
    (target === "npm"
      ? packageJson.aurotrone?.release?.publishToNpm === true
      : packageJson.aurotrone?.release?.publishToSkillHub === true)
  );
}
