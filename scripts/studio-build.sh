#!/usr/bin/env bash
# Build Aurotrone inside the Lightning Studio and leave a log behind.
set -euo pipefail
cd /teamspace/studios/this_studio
rm -rf aurotrone-app
git clone --depth 1 https://github.com/aaravjaat72-hash/aurotrone-app.git
cd aurotrone-app
export PATH="$HOME/.local/share/pnpm:$HOME/.npm-global/bin:$PATH"
corepack enable >/dev/null 2>&1 || true
pnpm install --no-frozen-lockfile
AUROTRONE_TSDOWN_MAX_OLD_SPACE_MB=6144 pnpm build
node aurotrone.mjs --version
echo BUILD_OK
