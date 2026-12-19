# @aurotrone/memory-wiki

Persistent wiki compiler and Obsidian-friendly knowledge vault for **Aurotrone**.

The active memory plugin handles recall. `memory-wiki` compiles durable knowledge into a navigable markdown vault with repeatable indexes, provenance, structured claim/evidence metadata, and optional Obsidian CLI workflows.

When the active memory plugin exposes shared recall, agents can use `memory_search` with `corpus=all` to search durable memory and the compiled wiki in one pass, then fall back to `wiki_search` / `wiki_get` when wiki-specific ranking or provenance matters.

## Modes

- `isolated`: own vault, own sources, no dependency on `memory-core`
- `bridge`: reads public memory artifacts and memory events through public seams
- `unsafe-local`: explicit same-machine escape hatch for private local paths

Default mode is `isolated`.

`vaultMode` controls the wiki's inputs. `vault.scope` separately controls
whether agents share one vault (`global`, the default) or resolve separate
vaults (`agent`).

## Config

Put config under `plugins.entries.memory-wiki.config`:

```json5
{
  vaultMode: "isolated",

  vault: {
    scope: "global", // or "agent"
    path: "~/.aurotrone/wiki/main",
    renderMode: "obsidian", // or "native"
  },

  obsidian: {
    enabled: true,
    useOfficialCli: true,
    vaultName: "Aurotrone Wiki",
  },

  bridge: {
    enabled: false,
    readMemoryArtifacts: true,
    indexDreamReports: true,
    indexDailyNotes: true,
    indexMemoryRoot: true,
    followMemoryEvents: true,
  },

  unsafeLocal: {
    allowPrivateMemoryCoreAccess: false,
    paths: [],
  },

  ingest: {
    autoCompile: true,
  },

  search: {
    backend: "shared", // or "local"
    corpus: "wiki", // or "memory" | "all"
  },

  context: {
    includeCompiledDigestPrompt: false, // opt in to append a compact compiled digest snapshot to memory prompt sections
  },

  render: {
    createBacklinks: true, // writes managed ## Related blocks with sources, backlinks, and related pages
    createDashboards: true,
  },
}
```

### Per-agent vaults

In agent scope, `vault.path` is a parent directory. Aurotrone appends the
normalized agent id:

```json5
{
  vaultMode: "bridge",
  vault: {
    scope: "agent",
    path: "~/.aurotrone/wiki",
  },
  bridge: {
    enabled: true,
    readMemoryArtifacts: true,
  },
  obsidian: {
    useOfficialCli: false,
  },
}
```

This resolves agents such as `support` and `marketing` to
`~/.aurotrone/wiki/support` and `~/.aurotrone/wiki/marketing`. With no explicit
path, the parent defaults to `<state-dir>/wiki`; the default `main` agent
therefore uses `<state-dir>/wiki/main`. The state directory is `~/.aurotrone` by
default and follows `AUROTRONE_STATE_DIR` when configured. In global scope,
`vault.path` remains the exact shared vault path; explicit paths and `~/`
expansion keep their existing behavior.

Wiki tools and compiled prompt/corpus supplements resolve the active runtime
agent on each call. In bridge mode, an agent vault imports only public memory
artifacts whose `agentIds` includes that agent; unowned and other-agent
artifacts are skipped. CLI operations use the configured default agent unless
the command passes `--agent <agentId>`; Gateway operations in multi-agent
setups require `agentId` on the `wiki.*` RPC request.

Configuration validation rejects agent scope with either
`vaultMode: "unsafe-local"` or `obsidian.useOfficialCli: true`. Obsidian-friendly
Markdown rendering still works with agent vaults when official CLI actions are
disabled.

Changing scope does not copy or split existing pages. Back up the vault and
move or import content deliberately. Per-agent paths are a same-process
knowledge boundary, not an operating-system security boundary; unsandboxed
plugins and tools can still access another agent's host files.

## Vault shape

The plugin initializes a vault like this:

```text
<vault>/
  AGENTS.md
  WIKI.md
  index.md
  inbox.md
  entities/
  concepts/
  syntheses/
  sources/
  reports/
  _attachments/
  _views/
  .aurotrone-wiki/
```

Generated content stays inside managed blocks. Human note blocks are preserved.

If lint cannot read an existing report, it reports the filesystem error without
replacing the report. Resolve the access or I/O error and run lint again. Missing
reports still receive their normal template.

Key beliefs can live in structured `claims` frontmatter with per-claim evidence, confidence, and status. Compile also persists a machine-readable snapshot in Aurotrone plugin state so agent/runtime consumers do not have to scrape markdown pages.

When `render.createBacklinks` is enabled, compile adds repeatable `## Related` blocks to pages. Those blocks list source pages, pages that reference the current page, and nearby pages that share the same source ids.

Local Markdown link paths are percent-decoded for lint and generated backlinks:
`[Target](%74arget.md)` resolves to `target.md`. Malformed percent escapes remain
literal, and Obsidian wikilinks keep their existing syntax.
In native render mode, generated links to paths with spaces or parentheses use
angle-bracket destinations, such as `[Meeting notes](<sources/meeting notes.md>)`.

When `render.createDashboards` is enabled, compile also maintains report dashboards under `reports/` for open questions, contradictions, low-confidence pages, and stale pages.

Unmanaged raw Markdown can live under `sources/` without Aurotrone page frontmatter. Add `<!-- aurotrone:wiki:raw-source -->` near the top of the page body to opt it out of wiki page metadata and freshness lint; generated or source-sync tracked imports still require their structured metadata.

## CLI

```bash
aurotrone wiki status
aurotrone wiki doctor
aurotrone wiki init
aurotrone wiki ingest ./notes/alpha.md
aurotrone wiki compile
aurotrone wiki lint
aurotrone wiki search "alpha"
aurotrone wiki get entity.alpha --from 1 --lines 80
aurotrone wiki chatgpt import --export ./chatgpt-export

aurotrone wiki apply synthesis "Alpha Summary" \
  --body "Short synthesis body" \
  --source-id source.alpha

aurotrone wiki apply metadata entity.alpha \
  --source-id source.alpha \
  --status review \
  --question "Still active?"

aurotrone wiki bridge import
aurotrone wiki unsafe-local import

aurotrone wiki obsidian status
aurotrone wiki obsidian search "alpha"
aurotrone wiki obsidian open syntheses/alpha-summary.md
aurotrone wiki obsidian command workspace:quick-switcher
aurotrone wiki obsidian daily

# Agent-scoped vault
aurotrone wiki status --agent support
aurotrone wiki search "refund policy" --agent support
```

Wiki search ignores sentence-final periods in query terms, so `gateway port.` can
find a page containing those words without the final period. Internal dots in
identifiers such as `config.yaml` remain part of the term.

ChatGPT imports preserve active-branch message text, including pasted JSON.
Serialized image parts are omitted; serialized text parts are decoded as text.

## Agent tools

- `wiki_status`
- `wiki_lint`
- `wiki_apply`
- `wiki_search`
- `wiki_get`

The plugin also registers a non-exclusive memory corpus supplement, so shared `memory_search` / `memory_get` flows can reach the wiki when the active memory plugin supports corpus selection.

`wiki_apply` accepts structured `claims` payloads for synthesis and metadata updates, so the wiki can store claim-level evidence instead of only page-level prose.

When `context.includeCompiledDigestPrompt` is enabled, the memory prompt supplement also appends a compact snapshot from the lifecycle-owned in-memory cache. Legacy prompt assembly sees that automatically, and non-legacy context engines can pick it up when they explicitly consume memory prompt supplements via `buildActiveMemoryPromptSection(...)`.

## Gateway RPC

Read methods:

- `wiki.status`
- `wiki.doctor`
- `wiki.search`
- `wiki.get`
- `wiki.obsidian.status`

Write methods:

- `wiki.init`
- `wiki.compile`
- `wiki.ingest`
- `wiki.lint`
- `wiki.bridge.import`
- `wiki.unsafeLocal.import`
- `wiki.apply`
- `wiki.obsidian.search`
- `wiki.obsidian.open`
- `wiki.obsidian.command`
- `wiki.obsidian.daily`

For agent-scoped vaults, pass `agentId` to vault-backed RPC methods. Missing or
unknown ids fail in multi-agent setups.

## Notes

- `unsafe-local` is intentionally experimental and non-portable.
- Bridge mode reads the active memory plugin through public seams only.
- Agent scope is incompatible with `unsafe-local` and official Obsidian CLI actions.
- Wiki pages are compiled artifacts, not the ultimate source of truth. Keep provenance attached to raw sources, memory artifacts, and daily notes.
- The compiled snapshot in shared SQLite plugin state is the stable machine-facing view of the wiki.
- Upgrades support state written by July 2026 or newer releases. Doctor no longer imports the older `.aurotrone-wiki/source-sync.json` or `import-runs/<runId>.json` formats. Aurotrone continues to use the current SQLite state, and retired JSON and import snapshots remain untouched. If Doctor cannot find the current state, it reports how to restore a supported backup or safely set aside the retired file; an empty source-sync store cannot be distinguished from unmigrated state.
- After editing or restoring vault files, compile again before expecting tools or prompts to use that source state. Lifecycle refresh rejects SQLite snapshots newer than a restored vault, and causal publication chaining rejects compilers started before the restore, without polling or watching files.
- Rollback quarantine clears immediately for an in-process compile. After a separate compiler process publishes, refresh the plugin lifecycle so the daemon can validate that durable publication.
- Pre-publication-epoch cache rows are rebuildable misses, not migrated state; the next compile replaces them.
- Obsidian CLI support requires the official `obsidian` CLI to be installed and available on `PATH`.
- Whole-vault scans for `wiki_search`, `wiki_get` id lookups and misses, and `wiki_apply` metadata updates run in a plugin-owned pool of two worker threads, handing their shared compute slot or worker to a waiting task at the next 64-page checkpoint (deadlines stay with the caller: `wiki_search` keeps its 30-second deadline, other scans run to completion as before); single-page reads (`wiki_get` by exact path, by basename or by claim id) stay on the calling thread, and the gateway main thread only merges returned results and reads a lookup's one matched page, so the gateway event loop stays responsive and short reads never wait behind a scan.
