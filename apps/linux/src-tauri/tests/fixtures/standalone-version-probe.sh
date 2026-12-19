#!/bin/sh
[ "$HOME" = "$AUROTRONE_STATE_DIR" ] || exit 1
[ "$HOME" = "$TMPDIR" ] || exit 2
[ "$HOME" = "$TMP" ] || exit 3
[ "$HOME" = "$TEMP" ] || exit 4
[ "$AUROTRONE_CONFIG_PATH" = "$HOME/aurotrone.json" ] || exit 5
[ -z "${CODEX_HOME-}" ] || exit 6
[ "$#" = 1 ] && [ "$1" = --version ] || exit 7
printf 'synthetic probe\n' > "$HOME/probe-ran"
printf 'Aurotrone 2026.10.1\n'
