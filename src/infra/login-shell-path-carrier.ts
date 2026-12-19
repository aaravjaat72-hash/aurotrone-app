export function prependShellPath(
  command: string,
  env: Record<string, string | undefined>,
  prefix: string,
): string {
  env.AUROTRONE_PREPEND_PATH = prefix;
  return `export PATH="\${AUROTRONE_PREPEND_PATH}\${PATH:+:$PATH}"; unset AUROTRONE_PREPEND_PATH; ${command}`;
}
