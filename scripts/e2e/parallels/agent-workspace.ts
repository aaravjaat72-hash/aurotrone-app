export function posixAgentWorkspaceScript(purpose: string): string {
  return `set -eu
workspace="\${AUROTRONE_WORKSPACE_DIR:-$HOME/.aurotrone/workspace}"
mkdir -p "$workspace/.aurotrone"
cat > "$workspace/IDENTITY.md" <<'IDENTITY_EOF'
# Identity

- Name: Aurotrone
- Purpose: ${purpose}
IDENTITY_EOF
rm -f "$workspace/BOOTSTRAP.md"`;
}

export function windowsAgentWorkspaceScript(purpose: string): string {
  return `$workspace = $env:AUROTRONE_WORKSPACE_DIR
if (-not $workspace) { $workspace = Join-Path $env:USERPROFILE '.aurotrone\\workspace' }
$stateDir = Join-Path $workspace '.aurotrone'
New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
@'
# Identity

- Name: Aurotrone
- Purpose: ${purpose}
'@ | Set-Content -Path (Join-Path $workspace 'IDENTITY.md') -Encoding UTF8
Remove-Item (Join-Path $workspace 'BOOTSTRAP.md') -Force -ErrorAction SilentlyContinue`;
}
