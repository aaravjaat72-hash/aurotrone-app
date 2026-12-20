#!/usr/bin/env bash
# Build Aurotrone inside the Lightning Studio and leave a log behind.
set -euo pipefail
cd /teamspace/studios/this_studio

# The studio image has no Node; install one locally.
if [ ! -x "$HOME/node24/bin/node" ]; then
  curl -fsSL https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz -o /tmp/node24.tar.xz
  mkdir -p "$HOME/node24"
  tar -xJf /tmp/node24.tar.xz -C "$HOME/node24" --strip-components=1
fi
export PATH="$HOME/node24/bin:$HOME/.local/share/pnpm:$PATH"
node -v
corepack enable >/dev/null 2>&1 || true

rm -rf aurotrone-app
git clone --depth 1 https://github.com/aaravjaat72-hash/aurotrone-app.git
cd aurotrone-app
pnpm install --no-frozen-lockfile
AUROTRONE_TSDOWN_MAX_OLD_SPACE_MB=6144 pnpm build
node aurotrone.mjs --version
echo BUILD_OK
