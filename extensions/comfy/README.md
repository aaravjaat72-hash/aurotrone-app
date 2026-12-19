# @aurotrone/comfy-provider

Official ComfyUI image, video, and music generation provider plugin for
Aurotrone.

## Install

```bash
aurotrone plugins install @aurotrone/comfy-provider
aurotrone gateway restart
```

## Configure

Local ComfyUI workflows do not require credentials. Comfy Cloud workflows use
`COMFY_API_KEY` or `COMFY_CLOUD_API_KEY`.

Full workflow, model, and provider configuration:

- https://github.com/aaravjaat72-hash/aurotrone-app/tree/main/docs/providers/comfy

## Package

- Plugin id: `comfy`
- Package: `@aurotrone/comfy-provider`
- Minimum Aurotrone host: `2026.7.2`
