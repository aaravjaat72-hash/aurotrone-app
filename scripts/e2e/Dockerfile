# syntax=docker/dockerfile:1.28.0@sha256:bb22d9815c728170f72750f4e5b0d672e06176142e1d602c7e66c050100b7e5b
#
# Shared Docker E2E image.
# `bare` is a clean Node/Git runner for install/update lanes. `functional`
# installs the prepared Aurotrone npm tarball into /app for built-app lanes.

ARG AUROTRONE_NODE_ALPINE_IMAGE="docker.io/library/node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f"

FROM node:24.24.0-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS e2e-runner

# openssl provisions short-lived fixture certificates for HTTPS-only provider
# routes. python3 covers package/plugin install paths that execute helper scripts.
# procps provides pgrep for E2E watchdogs that assert no package-manager work is
# still running after Gateway readiness.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git openssl procps python3 \
 && rm -rf /var/lib/apt/lists/*

RUN corepack enable
RUN npm install -g tsx@4.23.15 --no-fund --no-audit

# Mounted helpers resolve their tooling independently of installed packages.
COPY package.json /tmp/aurotrone-e2e-package.json
ENV AUROTRONE_E2E_SKILLHUB_FIXTURE_ROOT="/opt/aurotrone-e2e/skillhub-fixture"
RUN <<'INSTALL_TEST_TOOLS'
set -eu
typescript_version="$(node -p 'require("/tmp/aurotrone-e2e-package.json").devDependencies.typescript')"
npm install --prefix /opt/aurotrone-e2e "typescript@$typescript_version" \
  --no-save --package-lock=false --no-fund --no-audit
ln -s /opt/aurotrone-e2e/node_modules /node_modules
# Keep fixture-only tar out of /node_modules so it cannot satisfy product imports.
tar_version="$(node -p 'require("/tmp/aurotrone-e2e-package.json").devDependencies.tar')"
npm install --prefix "$AUROTRONE_E2E_SKILLHUB_FIXTURE_ROOT" "tar@$tar_version" \
  --ignore-scripts --no-save --package-lock=false --no-fund --no-audit
rm /tmp/aurotrone-e2e-package.json
INSTALL_TEST_TOOLS

COPY --chmod=0644 scripts/prepublish-plugin-registry-artifact.mjs /opt/aurotrone-e2e/scripts/
COPY --chmod=0755 scripts/e2e/lib/prepublish-plugin-registry.sh /opt/aurotrone-e2e/scripts/e2e/lib/
COPY --chmod=0644 scripts/e2e/lib/plugins/npm-registry-server.mjs /opt/aurotrone-e2e/scripts/e2e/lib/plugins/
COPY --chmod=0644 scripts/lib/bounded-response.mjs scripts/lib/release-version.mjs /opt/aurotrone-e2e/scripts/lib/

# COPY --chmod can also set modes on newly created parent directories.
RUN find /opt/aurotrone-e2e -type d -exec chmod 0755 {} +

RUN useradd --create-home --shell /bin/bash appuser \
 && mkdir -p /app \
 && chown appuser:appuser /app

ENV HOME="/home/appuser"
ENV PATH="/home/appuser/.local/bin:${PATH}"
ENV NODE_OPTIONS="--disable-warning=ExperimentalWarning"
# Docker E2E lanes start many loopback gateways concurrently; mDNS advertising
# is unrelated to those checks and can flap under container CPU/network load.
ENV AUROTRONE_DISABLE_BONJOUR="1"

USER appuser
WORKDIR /app

FROM e2e-runner AS bare

CMD ["bash"]

FROM bare AS build

CMD ["bash"]

FROM ${AUROTRONE_NODE_ALPINE_IMAGE} AS musl

# Native dependencies without musl prebuilds must compile during real npm installs.
RUN apk add --no-cache --upgrade ca-certificates-bundle=20261020-r0 \
 && apk add --no-cache bash g++ make python3
COPY --from=e2e-runner /opt/aurotrone-e2e /opt/aurotrone-e2e
COPY scripts/docker/verify-fs-safe-native.mjs /tmp/verify-fs-safe-native.mjs

CMD ["sh"]

FROM bare AS functional-manifest

# Per-PR tarballs differ only in built app bytes. Extract the dependency
# manifest alone so the expensive install layer below is keyed on it and stays
# a warm-cache hit until dependencies actually change.
COPY --from=aurotrone_package --chown=appuser:appuser aurotrone-current.tgz /tmp/aurotrone-current.tgz
# Bundled dependencies ship inside the tarball, and the packaged lifecycle
# scripts reference files outside this manifest-only tree. Drop both plus dev
# dependencies so the install below reifies registry dependencies only.
RUN <<'PREPARE_MANIFEST'
set -eu
mkdir -p /tmp/aurotrone-deps
tar -xzf /tmp/aurotrone-current.tgz -C /tmp/aurotrone-deps --strip-components=1 \
  package/package.json
node - <<'NODE'
const fs = require("node:fs");
const manifestPath = "/tmp/aurotrone-deps/package.json";
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
for (const name of manifest.bundleDependencies ?? []) {
  delete manifest.dependencies?.[name];
}
delete manifest.bundleDependencies;
delete manifest.devDependencies;
delete manifest.scripts;
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
NODE
PREPARE_MANIFEST

FROM bare AS functional-deps

# Registry dependencies share the npm cache; prepared core tarballs participate
# in the layer key so candidate code cannot reuse a different core build.
COPY --from=functional-manifest --chown=appuser:appuser /tmp/aurotrone-deps /tmp/aurotrone-deps
COPY --from=aurotrone_package --chown=appuser:appuser registry-identity.json /tmp/registry-identity.json
# Drop npm's hidden tree manifest so the copied node_modules matches a plain
# package install.
# The pinned Node image owns uid 1000, so useradd assigns appuser uid/gid 1001.
RUN --mount=type=cache,target=/home/appuser/.npm,uid=1001,gid=1001,sharing=locked \
    --mount=type=bind,from=aurotrone_package,source=prepublish-plugin-registry,target=/tmp/aurotrone-prepublish-plugin-registry \
    bash <<'INSTALL_DEPS'
set -euo pipefail
if [ -f /tmp/aurotrone-prepublish-plugin-registry/prepublish-plugin-registry.json ]; then
  read -r source_sha candidate_version manifest_sha256 < <(
    node -e 'const value=require("/tmp/registry-identity.json"); console.log(value.sourceSha, value.candidateVersion, value.manifestSha256)'
  )
  export AUROTRONE_PREPUBLISH_PLUGIN_REGISTRY_DIR=/tmp/aurotrone-prepublish-plugin-registry
  export AUROTRONE_DOCKER_E2E_SELECTED_SHA="$source_sha"
  export AUROTRONE_PREPUBLISH_PLUGIN_REGISTRY_CANDIDATE_VERSION="$candidate_version"
  export AUROTRONE_PREPUBLISH_PLUGIN_REGISTRY_MANIFEST_SHA256="$manifest_sha256"
fi
cd /tmp/aurotrone-deps
bash /opt/aurotrone-e2e/scripts/e2e/lib/prepublish-plugin-registry.sh \
  npm install --omit=dev --no-fund --no-audit
rm -f node_modules/.package-lock.json
INSTALL_DEPS

FROM bare AS functional

ARG AUROTRONE_FS_SAFE_NATIVE_CONTRACT=required

# The app under test enters through the named BuildKit context, not by copying
# checkout sources into the image.
COPY --from=aurotrone_package --chown=appuser:appuser aurotrone-current.tgz /tmp/aurotrone-current.tgz
COPY --from=functional-deps --chown=appuser:appuser /tmp/aurotrone-deps/node_modules /app/node_modules
COPY --chown=appuser:appuser scripts/docker/verify-fs-safe-native.mjs /tmp/verify-fs-safe-native.mjs
# Complete postinstall while the image is writable; read-only runs cannot finish
# a pending package lifecycle. Create the package self-link afterward so
# postinstall's prune walks cannot cycle through it.
RUN tar -xzf /tmp/aurotrone-current.tgz -C /app --strip-components=1 \
 && chmod +x /app/aurotrone.mjs \
 && node /app/scripts/postinstall-bundled-plugins.mjs \
 && ln -sfn /app /app/node_modules/aurotrone \
 && mkdir -p "$HOME/.local/bin" \
 && ln -sf /app/aurotrone.mjs "$HOME/.local/bin/aurotrone" \
 && AUROTRONE_FS_SAFE_NATIVE_CONTRACT="$AUROTRONE_FS_SAFE_NATIVE_CONTRACT" \
      node /tmp/verify-fs-safe-native.mjs --package-root /app --mode require \
 && rm -f /tmp/aurotrone-current.tgz

CMD ["bash"]
