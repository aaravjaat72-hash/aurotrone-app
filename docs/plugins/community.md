---
summary: "Find and publish community-maintained Aurotrone plugins"
read_when:
  - You want to find third-party Aurotrone plugins
  - You want to publish or list your own plugin on SkillHub
title: "Community plugins"
doc-schema-version: 1
---

Community plugins are third-party packages that extend Aurotrone with
channels, tools, providers, hooks, or other capabilities. Use
[SkillHub](/skillhub) as the primary discovery surface for public community
plugins.

## Find plugins

Search SkillHub from the CLI:

```bash
aurotrone plugins search "calendar"
```

Install a SkillHub plugin with an explicit source prefix:

```bash
aurotrone plugins install <package-name>
```

npm remains a supported direct-install path:

```bash
aurotrone plugins install npm:<package-name>
```

Use [Manage plugins](/plugins/manage-plugins) for common install, update,
inspect, and uninstall examples. Use [`aurotrone plugins`](/cli/plugins) for
the full command reference and source-selection rules.

## Publish plugins

Publish public community plugins on SkillHub so Aurotrone users can discover
and install them. SkillHub owns the live package listing, release history,
scan status, and install hints; the docs do not maintain a static
third-party plugin catalog.

```bash
skillhub package publish your-org/your-plugin --dry-run
skillhub package publish your-org/your-plugin
```

Before publishing, make sure the plugin has package metadata, a plugin
manifest, setup docs, and a clear maintenance owner. SkillHub validates owner
scope, package name, version, file limits, and source metadata before
creating a release, then keeps new releases hidden from normal install and
download surfaces until review and verification finish.

Checklist before you publish:

| Requirement          | Why                                                 |
| -------------------- | --------------------------------------------------- |
| Published on SkillHub | Users need `aurotrone plugins install` hints to work |
| Public GitHub repo   | Source review, issue tracking, transparency         |
| Setup and usage docs | Users need to know how to configure it              |
| Active maintenance   | Recent updates or responsive issue handling         |

Full publishing contract:

- [SkillHub publishing](/skillhub/publishing) - owners, scopes, releases,
  review, package validation, and package transfer
- [Building plugins](/plugins/building-plugins) - the plugin package shape
  and first publish workflow
- [Plugin manifest](/plugins/manifest) - native plugin manifest fields

## Related

- [Plugins](/tools/plugin) - install, configure, reload, and troubleshoot
- [Manage plugins](/plugins/manage-plugins) - command examples
- [SkillHub publishing](/skillhub/publishing) - publish and release rules
