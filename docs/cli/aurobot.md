---
summary: "CLI reference for `aurotrone aurobot` (legacy alias namespace)"
read_when:
  - You maintain older scripts using `aurotrone aurobot ...`
  - You need migration guidance to current commands
title: "Aurobot"
---

# `aurotrone aurobot`

Legacy alias namespace kept for backward compatibility. It registers the same QR command as the top-level CLI, so `aurotrone aurobot qr` accepts every [`aurotrone qr`](/cli/qr) flag. No removal is scheduled; prefer the top-level commands in new scripts.

## Migration

Prefer the modern top-level command:

- `aurotrone aurobot qr` -> `aurotrone qr`

## Related

- [CLI reference](/cli)
