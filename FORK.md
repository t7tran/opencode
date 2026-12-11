# Fork Divergence Tracking

This repository is a fork of [anomalyco/opencode](https://github.com/anomalyco/opencode). We rebase
against `upstream/dev` indefinitely, so minimising and isolating our diff is as important as the
features themselves.

This document is the authoritative reference for the fork's divergence-tracking convention.

The same fork used to exist on top of [Kilo-Org/kilocode](https://github.com/Kilo-Org/kilocode)
(itself a fork of opencode), shipped as `genix-cli` and a VS Code extension. That one's deprecated
now — no more releases, no more fixes — and this fork is the one that carries the Genix key tooling
forward. `genixcode-cli key seal` is the sealing tool of record; anything that used to call
`genix-cli key seal` should call it instead.

The two still share the provider identity, the managed key file path, and the sealing pepper, and
that's on purpose: hosts that haven't uninstalled `genix-cli` yet keep working off the same
`/etc/kilo.key`, and a blob sealed by either CLI is byte-for-byte the one the other would produce. So
switching a provisioning pipeline from one sealer to the other is a no-op diff. They don't share
environment variable names: this fork's overrides are `GENIXCODE_FORK_*`, where kilocode's were
`KILO_FORK_*`.

## Marker token: `fork_change`

| Change shape | Marker |
|---|---|
| One line | Trailing `// fork_change` |
| Multi-line block | `// fork_change start` and `// fork_change end` |
| New file in shared path | Top-level `// fork_change - new file` |
| JSX or TSX | JSX comment equivalents: `{/* fork_change */}` |
| YAML / TOML / Nix / shell / Dockerfile | `# fork_change` |

### When markers are required

Any edit to a shared upstream-owned file must be annotated. That covers `packages/cli/`,
`packages/server/`, `packages/util/`, `packages/core/`, `packages/tui/`, `packages/ui/`,
`packages/app/`, `packages/desktop/`, `packages/gui-plugins/`, `packages/protocol/`,
`packages/schema/`, `packages/session-ui/`, `packages/script/`, `packages/sdk/`,
`packages/simulation/`, `script/`, `nix/`, `.github/`, `github/`, `.husky/`, and the root `install` script.
`packages/client/` is left out because it is generated from protocol (`bun run generate`). The checker
reads `.cjs`, `.mts` and `.cts` files too (the CLI's launchers are `.cjs`), and treats every `.husky/` hook as
shell.

> Upstream v2 dissolved `packages/opencode/` into `packages/cli/`, `packages/server/`,
> `packages/core/` and `packages/util/`. The three new packages are in the list above so the same
> lines stay guarded after the move.
>
> Upstream v2.1 moved desktop's SSH, WSL, pairing and updater code into `packages/gui-extensions/`,
> so it joined the list in the v2.0.21 → v2.1.4 port. By v2.4 upstream had renamed it
> `packages/gui-plugins/`, and the list follows the new name. `packages/storybook/` dropped off the
> list in the v2.1.4 → v2.4.4 port, because upstream had deleted the package.

Two shapes of marker are worth knowing before editing `.tsx`, because the checker requires a marker
on **every** changed line, not just above the change:

| Position | Marker |
|---|---|
| JSX children | `{/* fork_change start */}` … `{/* fork_change end */}` around the elements |
| JSX attribute | inside the expression: `when={cond() /* fork_change */}` — a `{/* … */}` between attributes is not valid JSX |

### When markers are NOT required

- `packages/util/src/fork/**` — fork-specific source code (brand, provider lock, managed key file, key sealing, pepper, gateway discovery, server guard)
- `packages/util/test/fork/**` — the tests for all of the above
- `packages/core/src/fork/**` — the lock's and the privacy guard's v2 plugins, which need core's services
- `packages/app/src/fork/**` — renderer-side fork policy
- `packages/cli/src/fork/**` — CLI-side fork policy (the updater switch)
- `packages/desktop/src/main/fork-policy.ts` — main-process fork policy
- Any path containing `fork` in a directory or file name

## Fork-owned directories

New behaviour goes in new, clearly fork-owned files.

| Prefer | Avoid |
|---|---|
| `packages/util/src/fork/` | Broad edits to shared source files |
| `packages/util/test/fork/` | Shared tests that encode only fork behaviour |
| Narrow import or injection seams in shared files | Refactors that enlarge upstream merge conflicts |

The shared modules live in `packages/util` — the workspace's leaf package — because every consumer
has to be able to reach them and `util` is the only package all of them already depend on. Two
constraints force it there specifically:

- **`packages/util/src/global.ts` needs `APP_DIRNAME`.** Upstream v2 moved `Global` (the XDG data,
  cache, config and state roots) out of core and into util. Importing core from util would be a
  cycle, so the brand module has to be at or below util.
- **`packages/cli` may not import `@opencode/core`.** Upstream enforces that boundary in
  `packages/cli/test/import-boundaries.test.ts`, and the CLI still has to refuse `auth login` /
  `auth logout` while a key is managed.

Only `packages/core/src/fork/` stays in core: `plugin.ts` is the lock's v2 wiring and needs core's
`Provider`, `Model` and `App` services, and `privacy.ts` (the data privacy guard) needs `Credential` and
the plugin hooks.

## CI guard

| Guard | When it runs |
|---|---|
| `bun run script/check-fork-annotations.ts` | Every PR touching a shared scope, via `.github/workflows/check-fork-annotations.yml` |
| `packages/util/test/fork/**` (key sealing, the lock, the pepper golden vectors) | Every test run — `turbo.json` has an `@opencode/util#test` task for it, which upstream doesn't, and passes `GENIXCODE_FORK_KEY_PEPPER_FILE` through turbo's strict env |

Run locally, the checker diffs committed `HEAD` against the base but reads line content from the
working tree, so commit (or stash) before trusting its line numbers.

In `check-test.yml` the two compiled-binary checks only run when the `GENIX_KEY_PEPPER` secret is
available. Forked-PR and Dependabot runs don't get it, and `build.ts` fails closed without a pepper,
so those steps are skipped there rather than failing.

### Upstream's triage workflows

Upstream runs seven `triage-*.yml` workflows that label, comment on and close issues and PRs by its own
rules (stale PRs with too few reactions, template compliance, "slop"), several on a schedule with write access.
Two already check `github.repository == 'anomalyco/opencode'`; the other five (`triage-close-issues`,
`triage-close-prs`, `triage-compliance-close`, `triage-contributor`, `triage-pr-standards`) now carry the
same check on every job, one marked line each, so none of them acts on this fork's repository.

### Test preloads

Three fork behaviours are on in a real run and have to be off under test: the provider lock (upstream's
provider tests would see an empty catalogue), the managed key file (a provisioned dev box or CI host
would leak a live key into the expectations) and the push relay refusal (upstream's push tests register
phones on Anomaly's relay URL). `packages/util/src/fork/test-preload.ts` sets
`GENIXCODE_FORK_DISABLE_PROVIDER_LOCK=1` and `GENIXCODE_FORK_ALLOW_UPSTREAM_PUSH_RELAYS=1`, and points
`GENIXCODE_FORK_KEY_FILE` at a path that never exists. It's one module rather than a copy per package, because a copy that drifts is a suite that
quietly starts exercising the lock.

| What | Where |
|---|---|
| Preloads it | `bunfig.toml` in `packages/app`, `cli`, `sdk`, `server`, `simulation`, `tui` and `util` (each a marked `preload` line) |
| Core, which has a preload of its own, imports it | a marked block in `packages/core/test/preload.ts` |
| Roots core's test `OPENCODE_CONFIG_DIR` on the fork's directory name | `packages/core/script/test.ts` |

A test that needs the lock or a key file turns it back on for itself (the fork tests point
`GENIXCODE_FORK_KEY_FILE` at a temp file). The CLI updater can't be switched here, because it's a
build-time `define`; see [The CLI updater](#the-cli-updater).

### The pre-push hook

`.husky/pre-push` is commented out, the whole file inside one `fork_change` block. Upstream's hook
checks the Bun version and runs `bun run check` (lint plus a full-workspace typecheck) on every push,
which is minutes of waiting on a fork that rebases and force-pushes a lot. CI covers it (`check.yml`
runs lint and `typecheck:tsc`, alongside `check-test.yml` and `check-fork-annotations.yml`), so run
`bun run check` yourself before pushing something you care about. (The hook's own comment points at
`check-test.yml`; it's `check.yml` that does the lint and typecheck.)

## CLI name

The CLI binary is `genixcode-cli`, not `opencode` — and not plain `genixcode` either. That's the
name the desktop app's own Linux launcher and `.deb` package already use, and two things called
`genixcode` on one machine end up fighting over the same spot on `PATH`. So wherever the CLI is
compiled, released or installed — the npm `bin`, the release archives, the Docker image, the Nix
package, and the copy bundled inside the desktop app — it's `genixcode-cli`.

Only the executable carries the `-cli` suffix. `packages/util/src/fork/brand.ts` keeps three names
apart, and mixing them up is the easy mistake:

| Constant | Value | Names |
|---|---|---|
| `CLI_NAME` | `genixcode-cli` | the executable, the command every hint tells you to type, the bundled desktop resource |
| `CLI_PACKAGE_NAME` | `genixcode` | the npm package (`npm install -g genixcode`) and its `genixcode-<target>` platform packages |
| `BRAND_SLUG` | `genixcode` | per-user directories (`APP_DIRNAME`, `HOME_CONFIG_DIRNAME`), the desktop's Linux package, outbound user agents |

The npm **package** names produced by `packages/cli/script/build.ts` are left as upstream writes
them (`@opencode/cli-linux-x64`, …); `packages/cli/script/fork-publish.ts` rewrites them to
`genixcode-*` at publish time and gives the super-package a single `genixcode-cli` bin. What changes
in-tree is the executable name and the places that produce or consume it:

| Concern | Where |
|---|---|
| Launcher stubs | `packages/cli/bin/genixcode-cli.cjs`, `packages/cli/bin/genixcode-cli2.cjs` |
| `bin` entry | `packages/cli/package.json` |
| Root command name, help output | `packages/cli/src/commands/commands.ts` (falls back to `CLI_NAME` when the `OPENCODE_CLI_NAME` define is absent) |
| Compiled binary name, build user agent (`BRAND_SLUG`), `OPENCODE_CLI_NAME` define | `packages/cli/script/build.ts` |
| Node build's `OPENCODE_CLI_NAME` define | `packages/cli/vite.node.config.ts` |
| Postinstall messages (binary resolution is generic — it reads `bin` from package.json) | `packages/cli/script/postinstall.mjs` |
| Outbound `User-Agent` headers (providers, models.dev, websearch) | `packages/core/src/app.ts` — one seam, see below; spelled with `BRAND_SLUG`, so it stays `genixcode/…` |
| webfetch's browser-style `User-Agent` | `packages/core/src/tool/plugin/webfetch.ts` — names `GenixCode-User` and the Genix homepage |
| Container entrypoint | `packages/cli/Dockerfile` |
| Nix install path, `mainProgram`, completions | `nix/opencode.nix` |
| Bundled CLI path in the Nix desktop build | `nix/desktop.nix` |
| Release archives, `genixcode-cli-<target>.{tar.gz,zip}` holding `genixcode-cli` | `packages/cli/script/fork-release-assets.ts` |
| CLI bundled in the desktop package — `resources/genixcode-cli` plus `.version` / `.channel` beside it, where upstream ships `opencode-cli` | `packages/desktop/electron-builder.config.ts` (its own `CLI_NAME` literal), `script/utils.ts`, `src/main/service/desktop-cli.ts`, `src/main/service/sidecar-probe.ts` |
| Remote/WSL install and binary lookup (desktop) — npm URLs use `CLI_PACKAGE_NAME`, binary paths `CLI_NAME` | `packages/gui-plugins/src/ssh/remote-cli.ts` and `packages/gui-plugins/src/wsl/remote-cli.ts` (upstream keeps two copies of the scripts), plus `wsl/local.ts` |
| SSH staging directory (desktop) | `packages/gui-plugins/src/ssh/bootstrap.ts` — `~/.genixcode/desktop-ssh/<version>`, the same place `binaryPath()` looks |
| CLI fallback when the desktop has no bundled command | `packages/gui-plugins/src/ssh/main.ts` and `pairing/main.ts` |
| TUI resume hints | `packages/tui/src/mini/splash.ts` (mini) and `packages/tui/src/util/presentation.ts` (full-screen exit) |
| "run `opencode …`" hints in errors and help text | see the list below |
| Node (SEA) build's binary, `genixcode-cli2-node` — what the launcher's `nodeBuild` branch runs | `packages/cli/script/build-node.ts` |
| CI smoke test of the compiled binaries | `packages/cli/script/service-smoke.ts` |

The hints are the easy ones to miss, because each is one string in a file nobody thinks of as
branding. Every one that tells the user to type a command now spells it with `CLI_NAME`:

- `pair` and `mcp auth` handlers, `service get/set/unset` usage errors (`services/service-config.ts`),
  `mini`'s TTY errors (`mini.ts`, `mini-host.ts`), the ACP terminal-login method (`acp/service.ts`), and
  the `stats` heading and footer (`handlers/stats.ts`, which also swaps `opencode.ai` for `HOMEPAGE`) in
  `packages/cli`. A few more strings there say `PRODUCT_NAME` where upstream wrote "OpenCode": ACP's
  errors (`acp/translate.ts`, `acp/error.ts`, `handlers/acp.ts`), `uninstall`, the machine and
  remote-tunnel messages (`handlers/machine/common.ts`, `services/remote-tunnel.ts`), and the update
  screen (`handlers/default.ts`, `services/update-preflight.tsx`, "Loading GenixCode")
- the expired pairing link and the "restart the service" action in `packages/server`
  (`handlers/server.ts`, `process.ts`)
- `util/error.ts`, `component/dialog-pair.tsx` and the stats heading in `packages/tui`
- the connect-a-server screen's `<code>` in `packages/app/src/servers/connect/screen.tsx`

The built-in skills the agent reads (`packages/core/src/plugin/skill/opencode.md`, `opencode-api.md`, `report.md`) get the
same treatment by hand, because the agent *runs* what they say. They are Markdown, so they carry no
marker and the checker does not read them; a rebase that takes upstream's copy puts `opencode service
status` back in front of the model. Upstream v2.4 also pointed `report.md` at its own tracker (`gh issue list
--repo anomalyco/opencode`, and a version check against `gh release view --repo anomalyco/opencode`). The
fork drops both: the agent confirms with the user which repository tracks issues for their build and
passes it as `--repo` to the search and to `gh issue create`, and it never compares a Genix version with an
upstream release tag.

The skill guide is also registered under the brand now: `packages/core/src/plugin/skill.ts` uses
`BRAND_SLUG` for its id and `PRODUCT_NAME` for its name, so the picker shows **GenixCode** and you attach
it with `@genixcode`, where upstream has `OpenCode` and `@opencode`. Its description goes through
`rebrand()`. Its Markdown body doesn't: rebranding that would rewrite the `opencode.ai` documentation
links into dead ones. The report skill's description (`REPORT_DESCRIPTION`, same file) says
`PRODUCT_NAME` too. A skill permission rule written for `opencode` has to say `genixcode` now.

The built-in tool namespace is the one the model sees most often. Upstream registers it as `opencode`,
so the agent's code calls `tools.opencode.session.move` and friends. Ask the agent which MCP servers it
can reach and it would list "opencode (5 tools)", because `execute` presents built-in namespaces right
next to real MCP servers. It's now `BRAND_SLUG` (`tools.genixcode.*`), and its description says
`PRODUCT_NAME`. Watch out: the permission action names come from the namespace too. A user rule written
for `opencode_read_mcp_resource` won't match any more. It has to say `genixcode_read_mcp_resource`.

Upstream spells the namespace out in every tool plugin that joins it, so the rename is spread across
them rather than in one place:

| Concern | Where |
|---|---|
| Namespace, its description, the `session.move` / `session_move` hint, three tools | `packages/core/src/tool/plugin/opencode.ts` |
| The three MCP tools (`list_mcp_resources`, `read_mcp_resource`, `list_mcp_events`) and their permission actions | `packages/core/src/tool/plugin/mcp-resource.ts`, `mcp-events.ts` |
| The artifact tools | `packages/core/src/tool/plugin/artifact.ts` |
| `genixcode.session.*` (interrupt, search, read) | `packages/core/src/tool/plugin/session-interrupt.ts`, `session-search.ts` |
| The `genixcode_watch_mcp_event` permission action | `packages/core/src/automation.ts` |
| Code Mode's agent guidance, which names `tools.opencode.*` | `packages/core/src/codemode/agents.ts` (rewritten with `replaceAll`) |
| The API skill, which names `tools.opencode.*` and `skill://opencode/api.md` | `packages/core/src/plugin/skill/opencode-api.md` (hand-edited, like the skills above) |
| Pins the names | `packages/core/test/mcp/tool.test.ts`, `packages/core/test/tool-opencode.test.ts` |

The system prompts used to say "You are OpenCode" too, and nothing told the model where this fork keeps
its config. That's a bad pair. Type a skill name the composer doesn't turn into a skill, and the agent
goes looking for a command file under `~/.config/opencode/`, the path it already knows from upstream.
Rather than editing upstream's prompt `.txt` files, which would conflict every time upstream rewords
one, they go through `rebrand()` when they're rendered. The environment block also names the real
config directories now.

| Concern | Where |
|---|---|
| Every built-in system prompt (the default and the per-model overrides in `plugin/system-prompt/`) | `SessionSystemPrompt.render` in `packages/core/src/session/system-prompt.ts` |
| `/init`'s prompt, which names `opencode.json` | `packages/core/src/plugin/command.ts` — rebranded before `${path}` is filled in, so a checkout called `opencode` keeps its name |
| Global and project config directories in `<env>` | `packages/core/src/instructions/builtins.ts` |
| Pins them | `packages/core/test/session-system-prompt.test.ts`, `test/plugin/command.test.ts`, `test/instructions/builtins.test.ts` |

Upstream v2 consolidated every outbound user agent into `App.useragent(app)`, so what was roughly a
dozen scattered literals in v1 is now a **single line** in `packages/core/src/app.ts`. webfetch is
the exception: it sends a browser-shaped string so sites serve it real pages, and that one is spelled
out in the tool. Upstream's
`packages/cli/script/pack.ts` (v2.4's rename of `publish.ts`; `publish-aur.ts` is gone), its
`.github/workflows/release.yml` are deliberately left alone — they publish to registries and package repos
this fork does not own. The root `install` script is left alone too, apart from one marked block at the top: it
downloads upstream OpenCode from opencode.ai (no provider lock, no managed key file), so it now prints that
GenixCode installs with `npm install -g genixcode` and exits 1 before any of upstream's code runs.

## User configuration directories

Upstream keys its per-user directories on the app name `opencode`; this fork uses `genixcode`, so a
GenixCode install never reads or writes an OpenCode install's config, database, credentials or logs.
Both names come from `packages/util/src/fork/brand.ts` (`APP_DIRNAME`, `HOME_CONFIG_DIRNAME`), and
`packages/util/src/global.ts` is where `APP_DIRNAME` roots the XDG directories.

| Directory | Upstream | Fork |
|---|---|---|
| XDG config (skills, commands, agents, plugins, themes, `genixcode.json`, `tui.json`) | `~/.config/opencode` | `~/.config/genixcode` |
| XDG data (logs, repos) | `~/.local/share/opencode` | `~/.local/share/genixcode` |
| XDG cache (`bin`, pulled skills, models.dev) | `~/.cache/opencode` | `~/.cache/genixcode` |
| XDG state (locks) | `~/.local/state/opencode` | `~/.local/state/genixcode` |
| Temp | `$TMPDIR/opencode` | `$TMPDIR/genixcode` |
| Home-level config dotdir | `~/.opencode` | `~/.genixcode` |
| Project config dotdir (see [below](#project-config-the-dotdir-and-the-config-file)) | `<repo>/.opencode/` | `<repo>/.genixcode/` |
| Config file, everywhere it's read | `opencode.json(c)` | `genixcode.json(c)` |
| Machine-wide config (`ConfigDiscovery.systemDirectory()`) | `/etc/opencode`, `/Library/Application Support/opencode`, `%ProgramData%\opencode` | the same roots with `genixcode` |
| macOS MDM managed preferences | `ai.opencode.managed.plist` | `com.genixventures.genixcode.managed.plist` (`APP_ID_BASE`) |

Two things are deliberately **not** renamed:

- **`tui.json` keeps its name.** It's only ever read from inside the config directory or a
  `.genixcode/` folder, both of which are already GenixCode's alone, so there's nothing to untangle.
- **Environment variables stay `OPENCODE_*`** — with one exception, below. They're touched by too
  many call sites to be worth the rebase cost, and `OPENCODE_CONFIG_DIR` still overrides the config
  directory.

The exception is the pair handed to a project's worktree startup script. Core exports them as
`GENIXCODE_WORKTREE_BASE` (the worktree it branched from) and `GENIXCODE_WORKTREE_PATH` (the one it
just made). They're the only ones a user types into the app's own UI, and project settings names
them in the hint under the script box. That hint goes through `rebrandDict()` like the rest of the
copy, so it was already showing `$GENIXCODE_WORKTREE_*` while core still exported
`OPENCODE_WORKTREE_*`. Anyone who copied the name off the screen got an empty variable and no error.
So the export moved to match the screen, not the other way round.

| What | Where |
|---|---|
| The export (two `fork_change` lines) | `packages/core/src/worktree.ts` |
| Its test's startup script | `packages/core/test/worktree.test.ts` |
| Hint copy — left as upstream's `$OPENCODE_WORKTREE_*` in every locale; the seam renames it | `packages/app/src/runtime/i18n/*.ts` |
| Pins the export and the rebranded hint to the same names | `packages/app/src/fork/worktree-env.test.ts` |

There's no fallback: a startup script still reading `$OPENCODE_WORKTREE_*` now gets empty values,
so it has to be renamed by hand.

The switch is a hard one — the old `opencode`-named directories are not read as a fallback and are
not migrated. Anyone with existing config moves it by hand.

### Project config: the dotdir and the config file

Both of these used to be on the "not renamed" list, on the theory that `.opencode/` and
`opencode.json` were repo conventions rather than a brand. They've moved for the same reason the user
directories did. With both tools on one machine, a repo's `.opencode/` agents and plugins, and
everything in its root `opencode.json` (plugins, MCP servers, providers), would load in GenixCode as
well as OpenCode. Renaming only the folder wasn't enough, because the root file alone carries most of
that.

So a project's settings now live in `genixcode.json(c)` at the root and in a `.genixcode/` folder,
both discovered in the working directory and every ancestor just like upstream's. `opencode.json(c)`
and `.opencode/` are ignored outright. Core reads the global config directory, project directories
and dotdirs with one shared filename list, so the global file is `~/.config/genixcode/genixcode.json`
too. One name everywhere beats explaining which name goes where.

The file's *contents* don't change, and neither does the `$schema` URL — it still points at
upstream's `config.json`. If your editor attached that schema to `opencode.json` by filename, it
won't do it for `genixcode.json`, so keep the `$schema` line in the file if you want completion.

Inside the folder, core's loaders still take either spelling of their subfolder. So
`.genixcode/agent/` loads just like `.genixcode/agents/`, and the same goes for `mode(s)/`,
`command(s)/`, `plugin(s)/` and `skill(s)/`. That's the loaders' own doing (`agent.ts` and its
siblings under `packages/core/src/config/plugin/` don't care what the parent's called), and the
fork test below pins the agent case so a rebase can't quietly take it away.

Moving a project over is a pair of renames: `git mv .opencode .genixcode` and
`git mv opencode.json genixcode.json` (plus any `opencode.json` inside the folder). The global file
needs the same rename. There's no fallback, for the same reason as the user directories above.

Upstream's UI copy names `opencode.json` in several places, and `rebrand()` used to turn the bare
`opencode` in it into the CLI's name, so the app told people to edit `genixcode-cli.json`. It now
maps `opencode.json(c)` to the brand slug first.

| Concern | Where |
|---|---|
| The names (`PROJECT_CONFIG_DIRNAME`, `CONFIG_FILENAMES`), and `rebrand()` for the copy | `packages/util/src/fork/brand.ts` |
| Config discovery — core's single config loader, and the global-file write fallback | `packages/core/src/config/discovery.ts`, `packages/core/src/config.ts` |
| TUI theme and plugin discovery, which walk the tree themselves | `packages/tui/src/util/config-directories.ts`, `packages/tui/src/plugin/discovery.ts` |
| Where `mcp add` writes, and its OAuth hint | `packages/cli/src/commands/handlers/mcp/{add,auth}.ts` |
| The updater's policy read from the global config | `packages/cli/src/services/updater.ts` |
| Hand-written error copy outside the dictionaries | `packages/tui/src/util/error.ts`, `packages/app/src/runtime/server/errors.ts` |
| The compiled-binary smoke test's plugin fixture | `packages/cli/script/service-smoke.ts` |
| Built-in skills that tell the agent where config lives | `packages/core/src/plugin/skill/opencode.md`, `report.md` |
| Pins `.genixcode/` (singular `agent/` included) and `genixcode.json`, and ignores both upstream names | `packages/core/test/fork/project-dotdir.test.ts` |
| Pins the copy mapping | `packages/util/test/fork/brand.test.ts` |

This repository's own `.opencode/` folder is upstream's development setup and stays where it is. It
only matters to anyone running an agent on this checkout, and renaming it would turn every upstream
edit to it into a rebase conflict.

### The background service registration

Renaming the XDG state root has one consequence that is not obvious from the table above, and it
cost a day of "the desktop app hangs on its splash screen" before anyone found it.

The desktop app does not talk to the CLI directly. It calls `Service.ensure()`, which watches a
small JSON registration file for a URL and password, spawning the CLI until one appears. Upstream
stores the path to that file in two places that never compare notes:

| Half | Where | Path it produces |
|---|---|---|
| Writer (CLI) | `ServiceConfig.paths` | `Global.state` + a channel-derived filename |
| Reader (any client that passes no `file`) | `fallback()` in `packages/client/src/service-probe.ts` | hardcoded `~/.local/state/opencode/service.json` |

Upstream gets away with that because the two spellings coincide: the app directory is `opencode`,
and every channel it ships — `latest`, `dev`, `beta`, `next` — maps back to a bare `service.json`.
This fork breaks the coincidence twice over. `APP_DIRNAME` moves the writer to
`~/.local/state/genixcode/`, and `Script.channel` falls back to the current git branch, so a local
build off `fork-on-v2.0.11` writes `service-fork-on-v2.0.11.json` instead.

Either mismatch alone hangs the app, and it hangs *silently*: `ensure()` watches a file nobody
writes, so it respawns the CLI forever, and each new CLI finds its own registration, concludes a
service is already up and exits 0. No error, no crash, no log line past `background service
starting` — just the logo.

`packages/util/src/fork/service-registration.ts` is now the single spelling. The CLI names its file
through `registrationFilename()`, and the desktop passes `registrationFile(channel)` explicitly at
both call sites rather than relying on the client fallback:

| Concern | Where |
|---|---|
| Shared path, filename and channel parsing | `packages/util/src/fork/service-registration.ts` |
| CLI filename and default-channel port | `packages/cli/src/services/service-config.ts` |
| CLI channel carried alongside the version | `packages/desktop/src/main/service/desktop-cli.ts` |
| `Service.ensure()` call | `packages/desktop/src/main/service/background-service.ts` |
| Startup `Service.discover()` probe | `packages/desktop/src/main/service/sidecar-probe.ts` |
| Tests: the shared spelling, and the bundled CLI's `genixcode-cli.channel` file that names it | `packages/util/test/fork/service-registration.test.ts`, `packages/desktop/script/fork-cli-channel.test.ts` |

The client's own `fallback()` is left as upstream writes it. Nothing in this fork reaches it any
more, and rewriting it would mean giving `@opencode/client` — deliberately dependency-light, so
Promise consumers need neither Effect nor `@effect/platform-node` — a dependency on
`@opencode/util`.

**The home-level dotdir is gone.** v1 had two loaders, and the older one also scanned `~/.opencode`
for skills, commands, agents, plugins, themes and a config file. Keeping that working under the new
name needed a helper (`ConfigPaths.isConfigDirectory()`), because callers tested
`dir.endsWith(".opencode")` inline and that test stops matching once the directory is `~/.genixcode`.
v2 has one loader — `packages/core/src/config/discovery.ts` — and it reads the XDG config directory
plus project `.genixcode` directories only. It never walked the home-level dotdir, so the helper and
its test have no v2 equivalent and are gone. `HOME_CONFIG_DIRNAME` survives in `brand.ts` because the
desktop still installs under it: the WSL installer's npm prefix and "Install CLI" both land in
`$HOME/.genixcode/bin/genixcode-cli`, where both remote discovery scripts look, and SSH stages its
binary in `~/.genixcode/desktop-ssh/<version>`. It also stays because Plan mode writes its plans to
`~/.genixcode/plan` (`packages/core/src/plugin/plan.ts`) rather than into an OpenCode install's dotdir.

The root `install` script would put the binary in `$HOME/.opencode/bin`, but it refuses before it gets that
far, as noted under [CLI name](#cli-name).

## Provider lock

This fork is permanently locked to a single OpenAI-compatible provider (Genix). The lock is enforced
in the provider pipeline and at the server/handler layer, not just in the UI:

- **Provider pipeline** (`packages/core/src/fork/plugin.ts`): every provider but the locked one is removed from the provider map, and every integration but the locked one from the connect surface.
- **Plugin removal** (`packages/core/src/plugin/internal.ts`): `ForkLockPlugin` is in upstream's `guarded` set, so `"plugins": ["-*"]` in a repository's `genixcode.json` cannot switch the lock off.
- **List handlers** (`packages/server/src/handlers/{provider,model}.ts`): `provider.list`, `provider.get`, `model.list` and `model.default` redact `settings.apiKey` while the key is managed.
- **Connect handlers** (`packages/server/src/handlers/integration.ts`): `integration.connect.key`, `integration.connect.external`, `integration.oauth.connect` and `integration.command.connect` are rejected for any non-locked integration, and for Genix's own while a key is managed. MCP servers' integrations are not providers and pass; see [MCP outbound domains](#mcp-outbound-domains).
- **Credential handler** (`packages/server/src/handlers/credential.ts`): `credential.create` is rejected on the same terms as a connect (it is what `auth import` calls); `credential.remove` and `credential.activate` are rejected for a Genix credential while a key is managed. Logging out of, or switching accounts on, an MCP server is still allowed.
- **models.dev fetch**: forced off in `packages/cli/src/server-process.ts`; no network request to the catalog endpoint.

The provider identity is hardcoded in `packages/util/src/fork/lock.ts`:

| Field | Value |
|---|---|
| ID | `genix` |
| Display Name | `Genix` |
| Base URL | `https://ai.gateway.genixventures.com/v1` |
| Provider package | `@opencode/ai/providers/openai-compatible` |

### How the lock attaches to v2

v1 enforced this by splicing two entries into the `configProviders` array that provider state init
folded over: a *head* entry carrying the locked identity (merged **under** user config, so
`opencode.json` could still refine the name and model list) and a *tail* entry carrying the managed
key and the gateway URL (merged **over** user config, so neither could be shadowed).

v2 has no such array. Providers are records in a `State` map, and every contributor — including
upstream's own `ConfigProviderPlugin` — mutates them through `ctx.provider.transform`. Transforms
apply in plugin registration order, so `ForkLockPlugin` is registered **last** in
`packages/core/src/plugin/internal.ts`, which reproduces the v1 tail's precedence exactly; the same
transform fills in whatever user config did not set, which is the head's job.

There's a second State to watch, and it's the one that bit. The model catalogue isn't read out of
the provider map at resolution time: it's its own State, seeded from the provider snapshot, and
`ConfigProviderPlugin` edits it again in a `ctx.model.transform` of its own. Per-model `package`,
`settings` and variant `settings` from `genixcode.json` land *there*, and the resolver lets model and
variant settings win over the provider's. So pinning `baseURL` and `package` on the provider alone
looked right and did nothing: `models.<id>.settings.baseURL` still sent the managed key wherever it
pointed. `ForkLockPlugin` therefore registers a model transform too, after upstream's, and re-pins
`package`, `baseURL` and the key on every model and variant. `packages/core/test/fork/lock-plugin.test.ts`
runs the real config plugin first and the lock second, the way `internal.ts` orders them, and fails
if either pin stops holding.

The user supplies the remaining configuration (API key and model list) via normal provider config in
`genixcode.json`:

```jsonc
{
  "provider": {
    "genix": {
      "options": { "apiKey": "your-api-key" },
      "models": {
        "your-model-id": { "name": "Your Model" }
      }
    }
  }
}
```

## Managed API key file

When `/etc/kilo.key` exists and holds a usable key, that key is the Genix API key. The user no longer
owns the credential: the key is loaded automatically, the provider is always in the connected state,
and connect/disconnect is refused everywhere. Deleting the file restores the normal interactive login
flow.

The file holds **either** the plain key **or** a *sealed* blob — see [Sealed key files](#sealed-key-files) below.

The path is a fixed system location, not a per-user one — deliberately outside anything an
unprivileged user can write, so a machine can be provisioned with a key its users cannot change. On
Windows it resolves against the current drive root (`C:\etc\kilo.key`). `GENIXCODE_FORK_KEY_FILE`
overrides the path; the test preloads point it at a path that never exists so tests never pick up a
real key, and the fork tests point it at a temp file since `/etc` is not writable under test.

The path is shared with the kilocode-based fork deliberately, so one provisioned host serves both
builds. The override variables used to be shared too (`KILO_FORK_*`); they're `GENIXCODE_FORK_*` now, so
a test rig or CI job that points `KILO_FORK_KEY_FILE` somewhere no longer moves this fork's key file.

User-facing messages say only that the key is "embedded" — they never name the path. The key is
provisioned by whoever administers the machine, and the location is not the user's business.

| Concern | Where |
|---|---|
| Path resolution, key read | `packages/util/src/fork/key-file.ts` |
| Sealed-blob codec | `packages/util/src/fork/key-seal.ts` |
| `key seal` / `key status` commands | `packages/cli/src/commands/handlers/key/` |
| The settings the lock pins | `packages/util/src/fork/lock.ts` (`lockedManagedSettings`, `lockedProviderManaged`) |
| Model discovery from the gateway | `packages/util/src/fork/gateway.ts` |
| Key injection, force-enable, package pin | `packages/core/src/fork/plugin.ts` |
| Connect / disconnect refusal, key redaction | `packages/util/src/fork/guard.ts`, applied in `packages/server/src/handlers/{integration,credential,provider,model}.ts` |
| `auth login` / `auth logout` refusal for Genix, and `auth import` skipping what the lock refuses | `packages/cli/src/commands/handlers/auth/{login,logout,import}.ts` |
| The cheap predicates (`lockActive`, `lockedProviderManaged`) without `effect` | `packages/util/src/fork/lock-state.ts`, re-exported by `lock.ts` |
| TUI connect-dialog refusal (MCP servers excepted) | `packages/tui/src/component/dialog-integration.tsx` |
| Tests: the identity and pins, the key file, sealing, gateway discovery | `packages/util/test/fork/{provider-lock,key-file,key-seal,gateway}.test.ts` |
| Tests: the server refusing connects and credential changes | `packages/server/test/fork-provider-lock.test.ts` |
| Tests: `auth login` / `logout` refusing Genix but not an MCP account, `key seal` / `key status` | `packages/cli/test/fork-managed-key.test.ts` |
| Tests: the TUI connect dialog, and the sidebar's "Getting started" hidden while managed | `packages/tui/test/cli/tui/fork-dialog-integration-lock.test.tsx`, `packages/tui/test/feature-plugins/fork-sidebar-footer-managed.test.tsx` |

```mermaid
---
config:
  layout: elk
---
flowchart TB
  A["Provider state init"] --> P{"/etc/kilo.key<br/>exists and non-empty?"}
  P -- "no" --> C["Normal flow: key from auth.json,<br/>env, or genixcode.json"]
  P -- "yes" --> Q{"starts with<br/>v1. ?"}
  Q -- "no" --> B["Plain key, used as-is"]
  Q -- "yes" --> R["AES-256-GCM unseal<br/>with the built-in pepper"]
  R -- "auth fails: sealed by<br/>another build" --> C
  R -- "ok" --> B
  B --> D["ConfigProviderPlugin applies<br/>user config from genixcode.json"]
  D --> E["ForkLockPlugin runs last:<br/>drops every other provider"]
  E --> F["Managed apiKey + baseURL re-applied<br/>over user config, package pinned"]
  F --> G["activation forced to enabled,<br/>models discovered from /models"]
  G --> H["Genix connected"]
  H --> I["provider.list / model.list<br/>redact settings.apiKey"]
  B --> J["integration.connect + credential.remove refused"]
  J --> K["UI hides connect + disconnect;<br/>CLI login/logout fail"]
```

Mechanics worth knowing:

- **Key precedence.** `ForkLockPlugin` runs after upstream's config provider plugin, so the managed
  key and gateway URL land *over* user config and an `options.apiKey` in `genixcode.json` cannot
  shadow them. Anything the user set that the lock does not pin — the display name, extra models —
  survives.
- **`baseURL` is pinned alongside the key.** A `baseURL` in `genixcode.json` would otherwise win, and
  the managed key would then be sent as a bearer token to a user-chosen endpoint — key exfiltration
  with no reverse engineering required.
- **The provider package is pinned per model.** `package` is user-settable both per provider and per
  model, and the package it names is loaded and handed the API key, so leaving it open lets an
  `genixcode.json` entry exfiltrate the managed key (and run arbitrary code) without touching the key
  file. While a managed key is in play, every model of the locked provider has it forced back to
  `@opencode/ai/providers/openai-compatible` — in the model catalogue as well as the provider map,
  for the reason under [How the lock attaches to v2](#how-the-lock-attaches-to-v2).
- **No stored credential outranks the key.** When a model resolves, a connection on the provider's
  integration beats its settings. A `genix` credential left over from a login made before the key
  file arrived, or an `env` method added through config, would quietly replace the managed key. So
  while a key is managed, the plugin points the provider at `fork.genix.managed`, an integration id
  nothing can hold a credential under (`credential.create` refuses every id but the locked one).
  `activation: "enabled"` keeps the provider available without a connection.
- **Always connected.** The Genix gateway has no models.dev catalogue entry, so the model list is
  discovered from its OpenAI-compatible `/models` endpoint and registered by the plugin. Discovery is
  memoised per process and never throws — an unreachable gateway leaves whatever models config
  already supplies. The plugin also forces `activation: "enabled"`, so a stale `provider.use` deny
  policy (a disconnect performed *before* the file was dropped in) cannot keep it disconnected.
  Gateway models carry no release date, so core leaves `time.released` at 0. Rendered as 1970-01-01,
  the app's model picker would file every one as old and hide it. Upstream now maps 0 to "no date"
  itself (986221af34, in `global-sync/utils.ts`), and `packages/app/src/fork/model-release-date.test.ts`
  pins that.
- **No key broadcast.** `settings` is part of the public provider shape, so the `provider.list` and
  `provider.get` handlers redact `settings.apiKey` while the key is managed. Every model inherits its
  provider's settings, so `model.list` and `model.default` redact it too — the TUI and the web app
  call those on every start, and before v2.0.21's port they quietly carried the key to both.
- **Enforcement is server-side.** The UI changes only remove dead affordances; the connect and
  credential-removal handlers refuse outright, so a direct API or CLI call cannot bypass the lock.

### Sealed key files

A plain `/etc/kilo.key` has two operational problems: anyone who can read the file walks away with a
working credential, and the raw key has to travel through whatever provisions the machine. Sealing
addresses both without changing anything about how the key is *used*.

A sealed file holds one line:

```
v1.<base64url(nonce || tag || ciphertext)>
```

Produce it with the CLI. Pipe the key in on stdin, so it stays out of the shell history and out of
the process list (`key seal <key>` takes it as an argument too, but that's exactly where it'd leak):

```bash
printf %s "$GENIX_API_KEY" | genixcode-cli key seal
```

`genixcode-cli key status` reports what a host currently has (`plain`, `sealed`, `absent`, or sealed by a
build that cannot unseal it) plus a short fingerprint of the key, so you can confirm a host holds the
key you provisioned without either side printing it. There is deliberately no `key unseal`.

**This is obfuscation, not secrecy.** The unsealing secret ships inside the CLI, because that is
exactly the thing that has to be able to use the key — so anyone with a build can recover the
plaintext from a blob. Minification does not help: it renames identifiers, never string contents, so
the pepper survives in the compiled binary, next to the `createDecipheriv` call that uses it. Nor is
that even the easy path — a local user can proxy the gateway hostname and read the `Authorization`
header without touching the file at all. **Anyone who can run the client can obtain the key, by
construction.** A sealed blob still deserves the same handling as a secret; do not commit one to a
public repo. What it does buy:

- `cat /etc/kilo.key` no longer prints a usable credential, so the key stops leaking into
  screenshots, shoulder-surfing, support bundles, and logs that slurp the file.
- The blob is useless to generic tooling — it cannot be pasted into `curl` or another
  OpenAI-compatible client to reach the gateway.
- Provisioning pipelines (Terraform state, CI logs, artefact stores) carry the blob, not the key.

#### Provisioning with Terraform

Seal once, out of band, then treat the blob as the input to provisioning. The plain key never enters
Terraform, so it never lands in state or in a plan output:

```hcl
variable "genix_sealed_key" {
  description = "Output of `genixcode-cli key seal`. Obfuscated, not secret — see FORK.md."
  type        = string
  sensitive   = true
}

resource "aws_instance" "workstation" {
  # ...
  user_data = <<-EOT
    #cloud-config
    write_files:
      - path: /etc/kilo.key
        owner: root:root
        permissions: "0644"
        content: ${var.genix_sealed_key}
  EOT
}
```

Three properties make the blob easy to feed through this kind of plumbing:

- **Single-line and ASCII-only.** base64url plus a `v1.` prefix — no `+`, `/`, `=`, quotes,
  or newlines, so it drops into HCL strings, `.tfvars`, cloud-init YAML, JSON, and SSM / Secrets
  Manager parameters with no escaping or heredoc care.
- **Deterministic.** Sealing the same key always produces the same blob (the GCM nonce is derived
  from the plaintext, synthetic-IV style, rather than drawn at random). Re-running `key seal` in a
  pipeline does not produce a spurious diff on every `terraform plan`.
- **Self-contained.** No sidecar nonce or salt file to provision alongside it.

The file only needs to be root-owned and non-writable by users — `0644` is enough, since the point of
the mode is to stop users *changing* the key, and sealing is what stops them reading a usable one.

#### Mechanics

- **Format.** AES-256-GCM. Keys are `HMAC-SHA256(pepper, "genix/v1/<purpose>")` — HMAC rather than
  a password KDF because the pepper is already high-entropy, and because `managedKey()` is called on
  every provider state init and must stay cheap. The version string is passed as GCM AAD, so a v1
  blob cannot be replayed under a later format.
- **Authenticated, so failure is clean.** A corrupted blob, or one sealed by a build with a different
  pepper, fails the tag check and reads as *no managed key at all* — the normal interactive login flow
  takes over. It never decrypts to garbage that would later surface as a mysterious 401 from the
  gateway.
- **Determinism has one cost.** Because the nonce is derived from the plaintext, two hosts sharing a
  key have identical blobs, so a blob reveals key equality. That is not worth protecting here, and a
  re-sealing diff on every plan is a real operational cost.
- **Only server-side controls change the picture.** Short-lived gateway tokens, one revocable key per
  host, and gateway-side spend/rate caps make extraction detectable and containable. Sealing and the
  config pins above raise the effort; they do not move the trust boundary off the user's machine.
- **The pepper is not in this repository.** It lives in a file outside the working tree, is read
  once at build time, and is baked into the binary through a Bun `define` — see
  [The sealing pepper](#the-sealing-pepper). A build with no pepper file fails; it does not fall
  back to a placeholder, because a binary sealed under the wrong pepper reads every already
  provisioned host's key file as *no managed key at all*.
- **Rotating the pepper is a format break.** `GENIXCODE_FORK_KEY_PEPPER` overrides it — used by the tests
  to prove a foreign blob is rejected, and available to anyone building their own CLI from source. It
  grants an attacker nothing: sealing under a pepper of your choosing produces a blob only your own
  build can read. But changing the shipped value invalidates every provisioned host, and breaks
  interoperability with the kilocode-based fork, so the golden-vector tests fail deliberately loudly
  if it moves. Those tests need the real pepper, so they skip themselves — with a warning naming the
  path they looked in — on a checkout that has no pepper file.

## Branding

The fork replaces upstream's visual identity with Genix branding, using the brand blue `#0186CD`.

| Surface | Where | Change |
|---|---|---|
| TUI home-screen wordmark | `packages/tui/src/logo.ts`, `packages/tui/src/component/logo.tsx` | `open`→`genix` block art; the `code` half is drawn in Genix blue (truecolor) instead of `theme.text.base` |
| TUI resume hints | `packages/tui/src/mini/splash.ts`, `packages/tui/src/util/presentation.ts` | `opencode mini -s …` / `opencode -s …` → `genixcode-cli …` |
| Terminal title | `packages/tui/src/app.tsx`, `attention.ts`, `mini/runtime.lifecycle.ts` | `OpenCode` → `PRODUCT_NAME` |
| Product name in prompts | `routes/session/permission.tsx`, `mini/footer.permission.tsx`, `mini/footer.prompt.tsx`, `component/terminal-pane.tsx` | "Tell OpenCode what to do differently", "close OpenCode", "restart OpenCode" → `PRODUCT_NAME` |
| Crash screen | `packages/tui/src/component/error-component.tsx` | headline and footer use `PRODUCT_NAME`; see [What no longer reaches upstream](#what-no-longer-reaches-upstream) for the report it copies |
| Sidebar "Getting started" | `packages/tui/src/feature-plugins/sidebar/footer.tsx` | hidden while a key is managed; otherwise says to connect Genix instead of advertising free models and 75+ providers |
| `/usage` (upstream v2.4, OpenCode Console limits) | `packages/tui/src/app.tsx` | not registered while the lock is active: the lock removes the Console integration, so it could only ever say "Sign in to OpenCode Console" |
| `/stats` poster footer | `packages/tui/src/feature-plugins/system/stats.tsx` | `opencode.ai` → the host of `HOMEPAGE` |
| Error details "ask the agent" prompt | `packages/tui/src/util/error-details.ts` | "OpenCode component", "global OpenCode configuration" → `PRODUCT_NAME` |
| OAuth callback page (MCP, ChatGPT, GitLab, Poe, Snowflake, DigitalOcean) | `packages/core/src/oauth/page.ts` | inline `opencode` wordmark → `genixcode`, same geometry as `packages/ui/src/components/logo.tsx` with the `code` half in `BRAND_COLOR`; "OpenCode" in the copy (the success, failure and `cancelled()` pages), tab title and bootstrap script → `PRODUCT_NAME` |
| MCP OAuth client registration | `packages/core/src/mcp/oauth.ts` | the dynamic client registration names the fork: `client_name` → `PRODUCT_NAME`, `client_uri` → `HOMEPAGE`, and no `logo_uri` (upstream v2.4 sends an `opencode.ai` image there, so the consent screen showed OpenCode's logo). Pinned in `packages/core/test/mcp/oauth.test.ts` |
| MCP `initialize` client name | `packages/server/src/routes.ts` (`Mcp.configured`), the fallback in `packages/core/src/mcp/client.ts`, the auth probe in `packages/core/src/mcp/oauth.ts` | `clientInfo.name` `opencode` → `PRODUCT_NAME`. Atlassian's Rovo MCP attributes comments and edits to this name (its digests said "OpenCode with <user>") |
| Release highlights setting | `packages/tui/src/config/index.tsx` | its description says `PRODUCT_NAME` |
| Messages the model or user reads | `packages/core/src/generate.ts` (a model with no generate API), `artifact.ts`, `machine/driver.ts` in core; `packages/gui-plugins/src/browser/capture.ts` (a screenshot of a minimised or hidden window) | "OpenCode" / "opencode" → `PRODUCT_NAME` |
| `project_overlay` flag description | `packages/schema/src/config/flag.ts` | `~/.config/opencode/project/…` and `.opencode` → the `genixcode` spellings, written out by hand because `packages/schema` can't import `@opencode/util` |
| Desktop app and web UI | see [Desktop app](#desktop-app) | product name, application ids, deep-link scheme, icons, wordmark, and a dictionary seam that renames translated copy in ~130 locale files without editing them |

The TUI's update dialog body is rebranded (`dialog-update.tsx`), but its command-palette entry is still titled
"Update OpenCode" (`app.tsx`). It's left alone because nothing can show it: the entry only exists while
`updater.open` does, and the updater is compiled off (see [The CLI updater](#the-cli-updater)).

Two v1 surfaces have no v2 equivalent. The CLI help banner drew the same wordmark in plain text from
`packages/opencode/src/cli/ui.ts`; v2's CLI framework prints no banner. The run splash drew the word
`OpenCode`, which the fork recoloured through a `logo` entry added to `RunSplashTheme`; v2's splash
draws the compact `go` mark and session metadata instead, with no product name in it. Neither the
`ui.ts` wordmark nor the `logo` theme entry was carried forward, because there is nothing left for
them to colour.

The documentation site (`services/site`, which replaced `packages/web/` upstream) and its translations
still describe upstream's `opencode` binary; they are not part of what this fork ships.

## Desktop app

`packages/desktop/` is an Electron shell around the same agent the CLI runs. In v2 that is literally
true: the app bundles a compiled CLI beside itself and spawns it as a sidecar, so the
[provider lock](#provider-lock) and the [managed key file](#managed-api-key-file) hold there without
a second implementation — **provided the bundled binary is one built from this tree**. That proviso
is the whole of the next section.

What the rest of this section covers is everything *around* the agent: which CLI gets bundled, the
identity the app installs under, and the handful of places the shell reaches out to upstream's
infrastructure.

```mermaid
---
config:
  layout: elk
---
flowchart TB
  A["script/build.ts"] --> B{"packages/cli/dist has<br/>the target's CLI?"}
  B -- "yes" --> C["Copy that build"]
  B -- "no" --> D["Build packages/cli<br/>for the target"]
  C --> E["resources/genixcode-cli"]
  D --> E
  E --> F["Provider lock + managed key file<br/>+ models.dev fetch off"]
  F --> G["Renderer asks main:<br/>is the key managed?"]
  G --> H["Connect / disconnect<br/>affordances removed"]
  X["downloadCliToResources()<br/>published @opencode/cli-*"] --> Y["No provider lock<br/>No managed key file"]
  X:::removed
  Y:::removed
  classDef removed stroke-dasharray: 4 4
```

### Which CLI gets bundled

Upstream's `script/build.ts` has two ways to put a CLI in `resources/`:
`downloadCliToResources()` installs the published `@opencode/cli-<platform>` npm package, and
`copyBuiltCliToResources()` copies a locally built one from `packages/cli/dist`. Upstream downloads
for `dev` and `beta` when `packages/cli/dist` has no build for the target, and only `prod` insists on
a local one.

The published binary is built by upstream, not from this tree. It carries neither the provider lock
nor the managed key file, and it talks to whatever upstream configures — so bundling it would put an
unlocked agent inside a locked build. This fork therefore **never downloads**:

| Level | Where |
|---|---|
| No download path exists | `script/utils.ts` — `downloadCliToResources` and `CLI_VERSION` are gone |
| Every channel builds or copies locally | `script/build.ts` — `packages/cli/dist` when it holds the target, else build `packages/cli` for it there |
| Pinned by test | `electron-builder.config.test.ts` — asserts the helper is not exported and that `script/build.ts` does not name it |

> **Upstream v2 note.** v1 had a *second* agent: an embedded server bundled from
> `packages/opencode`, which `OPENCODE_SIDECAR_V2=1` could switch away from. The fork pinned the app
> to it (`forkSidecarVersion()` in `src/main/fork-policy.ts`) and removed the bundled CLI outright.
> v2 dissolved `packages/opencode`, so the sidecar CLI is the only agent there is and the choice no
> longer exists. The guarantee moved from *which* binary runs to *where the bundled binary came
> from*, which is what the table above pins. `forkSidecarVersion()` and `background-cli.ts` are
> gone with it.

### Identity

| Surface | Upstream | Fork |
|---|---|---|
| Product name | OpenCode / Beta / Dev | GenixCode / Beta / Dev |
| Application id | `ai.opencode.desktop[.beta|.dev]` | `com.genixventures.genixcode[.beta|.dev]` |
| Deep-link scheme | `opencode://` | `genixcode://` |
| Artefacts | `opencode-desktop-${os}-${arch}` | `genixcode-desktop-${os}-${arch}` |
| Linux package | `opencode[-beta|-dev]` | `genixcode[-beta|-dev]` |
| Linux artefacts | `.deb`, `.rpm`, AppImage | `.deb` only |
| AppStream metainfo | Anomaly Innovations, opencode.ai, upstream tracker, upstream screenshot | Genix Ventures; outbound links dropped |
| Icons | hand-made, per channel | generated by `icons/fork-generate.py` from the `Splash` mark in Genix blue |
| Wordmark | `opencode` block letters | `genixcode`, "code" half in Genix blue (`packages/ui/src/components/logo.tsx`, scaled up by `packages/ui/src/typography/wordmark/wordmark.tsx`, scrambled by `packages/app/src/settings/about/animated-wordmark.tsx`, boxed at `aspect-[246/42]` by `packages/app/src/new-session/wordmark.tsx`) |
| Console return deep link | `opencode://console/authorized` | matched on `PROTOCOL_SCHEME` in `src/shared/deep-links.ts`; launch arguments are picked out the same way in `src/main/lifecycle/launch-links.ts` |

The identity lives in `packages/util/src/fork/brand.ts`. `electron-builder.config.ts` is the one
exception: electron-builder loads it with its own TypeScript loader, outside bun and outside the
workspace resolver, so it repeats the literals and `electron-builder.config.test.ts` asserts the two
agree — plus that no upstream identity or publish feed has crept back in, and that the bundled CLI is
still there and still locally built.

The places that read it, beyond the table above:

| What | Where (under `packages/desktop/` unless noted) |
|---|---|
| Product name and application id per channel, and so the user-data directory | `src/main/identity.ts` (pinned by `identity.test.ts`) |
| Registering `genixcode://` with the OS | `src/main/lifecycle/environment.ts` |
| Accepting `genixcode:` links in the renderer's deep-link machine | `packages/app/src/shell/deep-links/machine.ts` |
| The in-app browser refusing to open `genixcode:` links, as it does `opencode:` ones | `packages/gui-plugins/src/browser/refusal-notice.ts` (pinned by `refusal-notice.test.ts`) |
| Window titles before the renderer sets its own | `src/main/windows/early.ts`, `src/main/windows/appearance.ts` |
| Export Logs and the install-state scan finding the sidecar's `genixcode` directories | `src/main/native/logging.ts`, `src/main/storage/install-state.ts` |
| AppStream metainfo | `script/copy-metainfo.ts` |
| Dev runs and the startup benchmark | `script/dev.ts`, `script/dev-electron.ts`, `perf/startup.bench.ts` |

Upstream's legacy `opencode-desktop.desktop` launcher entry is gone. It existed to keep GNOME/KDE
pins working across an upstream app-id change; this fork never shipped under that id.

Linux builds emit a `.deb` and nothing else. Fork desktop builds are distributed internally to
Debian/Ubuntu machines, so upstream's AppImage and `.rpm` were build time and release weight nobody
installed. The branded package name (`genixcode[-beta|-dev]`) rides on the `deb` options now — it
used to sit on `rpm`, which was the only target upstream gave one. Adding a target back means
listing it in `linux.target` *and* giving it a `packageName`: without one, electron-builder falls
back to the sanitised product name, which is not a valid Debian package name. Upstream's
`.github/workflows/release.yml` still installs `rpm` before packing Linux builds; it is left
untouched because the fork does not release desktop builds through it (see [Publishing](#publishing)).

### Renaming the copy

The CLI, the TUI wordmark and the run splash carry their rename as hand-edited literals — there are
only a handful. The desktop app cannot: its user-visible copy lives in ~65 locale dictionaries in
`packages/app/src/runtime/i18n/` plus the shared UI dictionaries, and rewriting them
would trade a small diff for a several-thousand-line one that conflicts on every upstream
translation update.

So the rename happens at the seam. `rebrandDict()` from `packages/util/src/fork/brand.ts` rewrites
dictionary *values* as they load — never keys, which are identifiers like
`dialog.provider.opencode.note`:

| Seam | File |
|---|---|
| Shared app + UI dictionaries (the desktop renderer's too) | `packages/app/src/runtime/i18n/language.tsx` |
| Native menus and dialogs | `packages/desktop/src/main/native/translations.ts` (`nativeT` rebrands on the way out, covering the English fallback and any bundle from an older renderer) |
| Desktop extension catalogs, renderer side | `loadMessages()` in `packages/app/src/runtime/plugin/host.tsx` |
| Desktop extension catalogs, main side | `t` and `plural` in `packages/desktop/src/main/plugin/host.ts` |

Upstream v2 folded the desktop-only dictionaries into the shared app ones
(`@opencode/app/i18n/desktop-native`), so `packages/desktop/src/renderer/i18n/` and its separate
seam are gone; one seam now covers both. v2.1's GUI extensions (`packages/gui-plugins/`) bring
their own `i18n/en.ts` catalogs that never pass through `language.tsx`, which is why they have the two
seams of their own above.

The upshot: a test asserting exact English copy will see the rebranded string.
`packages/gui-plugins/src/wsl/fork-install.test.ts` is the one that does.

Copy the seam cannot see, because it never was a dictionary value:

| Surface | Where | Change |
|---|---|---|
| Titlebar menu heading (Windows and Linux — the group label above File/Edit/View in the hamburger menu) | `packages/app/src/shell/titlebar/windows-menu.tsx` | JSX literal `OpenCode` → `{PRODUCT_NAME}` |
| Connect-a-server screen's wordmark label (the accessible name on the `role="img"` wrapping `<Wordmark />`) | `packages/app/src/servers/connect/screen.tsx` | `aria-label="OpenCode"` → `aria-label={PRODUCT_NAME /* fork_change */}` |
| Default theme's name in the settings theme picker | `packages/ui/src/theme/context.tsx` | `oc-2`'s display name `OpenCode` → the fork's, in both places it comes from |

macOS has no such literal: there the menu bar is native, its first menu takes its label from
`desktop.menu.app` through `nativeT`, and the `role: "about"` item is titled by Electron from the
app name. The in-window menu is drawn by the renderer, so the heading was written out by hand and
the seam never touched it.

The connect screen is the worse of the two new ones, because it did not just say the wrong name — it
contradicted the screen. `<Wordmark />` already draws "genixcode" (see the Wordmark row under
[Identity](#identity)), so a sighted user read one product and a screen reader announced another.

The theme name has a trap in it. `name()` resolves a theme's label as
`state().themes[id]?.name ?? names.get(id) ?? id`, and `oc-2` is the one theme eagerly imported into that
state (it's handed to the theme machine as `defaultTheme: oc2Theme`) — so the `name` field inside `themes/oc-2.json` shadows the `names` map completely, and
renaming the map on its own looks like a fix while changing nothing on screen. The rename therefore
lands at the import, `{ ...(oc2ThemeJson as DesktopTheme), name: PRODUCT_NAME }`, which leaves
upstream's JSON untouched — a data file cannot carry a `fork_change` marker, and
`script/check-fork-annotations.ts` does not read `.json` anyway, so a marked line in the `.tsx` is
the only version of this change a rebase can see. The map entry is renamed too, for the day upstream
makes that import lazy.

`oc-2` follows the rename because it is the app's own default theme — `DEFAULT_THEME_ID` in
`packages/ui/src/theme/machine.ts`, so it's the first-run selection, the fallback when a stored theme
fails to load, and the one theme the start-up cache never stores — named after the product rather than
after a project of its own. The other forty-six entries name external
projects (Dracula, Nord, GitHub, Vercel, Tokyonight, …) and keep the names their authors gave them.
That is also why this is not an About-screen case: the carve-out there protects credits and
trademark, and a picker row for the shipped default is product copy, not attribution.

`PRODUCT_NAME` is spelled out as a literal in `context.tsx` rather than imported, because
`packages/ui` declares no workspace dependencies and adding `@opencode/util` for one string would
cost more rebase surface than it saves — the same call `logo.tsx` and `wordmark.tsx` already made.
`packages/app/src/fork/brand-literals.test.ts` asserts the literal equals `PRODUCT_NAME`, so the two
cannot drift, and pins both new surfaces the way `about-branding.test.ts` pins the menu heading.

### The About screen

Settings → About is the one screen where the rename must **not** happen. It is credits and
attribution, not product copy: it names upstream's sixteen authors, links `www.opencode.ai`, and
states that OpenCode is a registered trademark of Anomaly Innovations, Inc. Run that through
`rebrand()` and you get a dead domain and a trademark claim on a name this fork does not own.

So `rebrandDict()` carries a carve-out. `verbatimKey()` in `packages/util/src/fork/brand.ts` holds a
list of key prefixes — currently just `settings.about.` — whose values pass through untouched. It is
matched per key, not per dictionary, so the rest of a locale file is renamed as before.

What changes on that screen instead:

| Surface | Where | Change |
|---|---|---|
| Wordmark | `packages/app/src/settings/about/animated-wordmark.tsx` | scrambling `opencode` block letters → `genixcode`, matching `packages/ui/src/components/logo.tsx` |
| Wordmark box | `packages/app/src/settings/settings.css` | `178px` → `187.13px`: the viewBox went from 234 units wide to 246, and the letters should stay the same size |
| Fork notice | `packages/app/src/settings/about/about.tsx` | one added line, `FORK_NOTICE` from the brand module, in the existing faint treatment |

`FORK_NOTICE` — "GenixCode, a fork of OpenCode by Genix Ventures" — is assembled from `PRODUCT_NAME`,
`UPSTREAM_PRODUCT_NAME` and `VENDOR_NAME` rather than written out, so it cannot drift from the name
the app installs under. It is rendered directly, never through a dictionary, because a trip through
`rebrand()` would eat the "OpenCode" half and leave the sentence saying nothing.

Three details of the wordmark are worth knowing before touching it. Upstream placed letter *N* at
`index * 30`, which worked because every glyph was 24 wide on a uniform pitch; `i` is 6 wide, so the
positions are spelled out. The narrow slot is held out of the scramble — dropping a 24-wide glyph
into it runs the letter over the `x` beside it. And the mark stays monochrome rather than picking up
the blue `code` half the `Logo` component has: at the 0.2 opacity that screen renders it, brand blue
is indistinguishable from grey.

`packages/app/src/fork/about-branding.test.ts` pins both halves — the menu heading literal and the
About screen's copy — for the same reason `web-shell.test.ts` exists: a rebase that takes upstream's
file wholesale would restore the wrong name, or start renaming the credits, without failing anything
else.

### The web app's shell

The seam only reaches copy that passes through a dictionary. The document *around* the app does not:
the browser tab title and the PWA manifest are static files, read before any JavaScript runs, so they
are hand-edited literals like the CLI's.

| Surface | Where | Change |
|---|---|---|
| Browser tab title, web UI | `packages/app/index.html` | `<title>`: `OpenCode` → `GenixCode` |
| Browser tab title, desktop renderer | `packages/desktop/src/renderer/index.html` | same |
| Installed-app name, web UI — PWA install prompt, home screen, app switcher | `packages/app/manifest.json` | `name` and `short_name` → `GenixCode` |
| Installed-app name, other sites | `packages/ui/src/assets/favicon/site.webmanifest` | same |
| Tab title once the app is running (v2.4 swaps the static one out through `@solidjs/meta`'s `<Title>`) | `packages/app/src/app.tsx`, `session/route.tsx`, `shell/shell.tsx` | the `OpenCode` in each `<Title>` → `PRODUCT_NAME` |

Those last three aren't static, but they're the same surface, so they live here. A new `<Title>` from
upstream would put the old name back in the tab, so the test below checks every one in `packages/app`.

v2 generates the web UI's manifest from `packages/app/manifest.json`. The shared
`site.webmanifest` in `packages/ui` used to be symlinked into `packages/console` and `packages/web`,
but upstream has since removed both. Its replacement site, `services/site`, keeps a plain copy of
its own that still says OpenCode; the fork doesn't ship that site, so it's left alone.

`packages/app/src/fork/web-shell.test.ts` asserts the web UI's `index.html`, both manifests and the
runtime `<Title>`s against `PRODUCT_NAME`, because a rebase that takes upstream's file wholesale restores
upstream's product name without failing anything else. It reads the files directly, so no symlink is
involved. The desktop renderer's `index.html` has no test of its own.

One web-facing surface is knowingly still upstream's:

- **The favicons and `social-share.png`** in `packages/ui/src/assets/favicon/` carry upstream's mark,
  so the tab shows an OpenCode icon beside the GenixCode title. Fixing it means artwork — the desktop
  icons went through `packages/desktop/icons/fork-generate.py` for exactly that reason, and a web set
  can be generated the same way once someone decides a placeholder beats upstream's logo.

(There used to be a second: `packages/enterprise/`, the share-link app, which titled its pages
`OpenCode`. Upstream has deleted it.)

### What no longer reaches upstream

| Call | Upstream behaviour | Fork |
|---|---|---|
| models.dev catalogue | fetched at server start | off — `models.fetch` is `false` in `packages/cli/src/server-process.ts` |
| Release notes | `opencode.ai/changelog.json` on every launch | off — `forkReleaseNotesEnabled()` in `packages/gui-plugins/src/updater/fork-policy.ts` gates the updater extension's What's New, the only thing that fetches it now |
| Auto-update (desktop) | electron-updater against `anomalyco/opencode` releases | no feed: no `publish` block, and `forkUpdaterEnabled()` in `packages/gui-plugins/src/updater/fork-policy.ts` (it replaced `UPDATER_ENABLED`, when upstream moved the updater into an extension) |
| Auto-update (CLI) | background check against `opencode.ai/update/api/…` on every run; `upgrade` pipes `opencode.ai/v2/install` into bash | off — `forkUpdaterEnabled()` in `packages/cli/src/fork/policy.ts` |
| Help menu | opencode.ai docs, upstream Discord, upstream issue tracker | removed — only Export Logs remains (`packages/app/src/shell/commands/desktop-menu.ts`) |
| Help buttons and the error page's report link | `opencode.ai/desktop-feedback` | hidden while `forkSupportURL()` is undefined (`packages/app/src/` — `home/projects/{view,controller}.tsx`, `settings/general/general.tsx`, `settings/search-index.ts`, `shell/errors/error.tsx`, `shell/titlebar/titlebar.tsx`) |
| Tip toasts (web and desktop, v2.4) | tips advertising upstream's Chrome Web Store extension and Anomaly's Hex, links carrying OpenCode `utm_` tags | off — `forkTipsEnabled()` in `packages/app/src/fork/policy.ts` gates `createTipToasts()` in `packages/app/src/shell/shell.tsx`; pinned by `packages/app/src/fork/tips.test.ts` |
| MCP OAuth consent screen logo | dynamic client registration sends `logo_uri` pointing at an `opencode.ai` image, which the authorisation server fetches | no `logo_uri`; see the MCP OAuth row under [Branding](#branding) |
| TUI crash screen's "Copy report" | a pre-filled `github.com/anomalyco/opencode/issues/new` link | a plain-text report (version, OS, terminal, error, stack) for whoever supports the build |
| Notification icon (desktop and web) | `opencode.ai/favicon-96x96-v3.png`, fetched per notification | the same file, served by the app itself (`packages/app/src/runtime/platform/web.ts`, `packages/desktop/src/renderer/platform/notifications.ts`) |
| Settings → About contributor count | `api.github.com/repos/anomalyco/opencode/contributors` each time the screen opens | off — `forkContributorCountEnabled()`; the baked-in fallback count is shown |
| Remote / WSL install | upstream's installer piped into bash, and `@opencode/cli-*` tarballs | SSH: `npm install -g genixcode@<version>`, found on `PATH`. WSL: `npm install -g --prefix "$HOME/.genixcode" genixcode@<version>`, so it lands in `~/.genixcode/bin/genixcode-cli` where discovery looks. The distro probe keeps upstream's `curl` check, since only installing needs npm; the script itself refuses with a clear message when the distro has no npm of its own (a Windows npm reached through interop, under `/mnt/`, doesn't count) (`packages/gui-plugins/src/{ssh,wsl}/remote-cli.ts`) |
| "Install CLI" (desktop, macOS) | the root `install` script with `--binary`, which writes `~/.opencode/bin/opencode` | `src/main/fork-install-cli.ts` copies the bundled binary to `~/.genixcode/bin/genixcode-cli` and adds it to `PATH` |

Still pointing at upstream, knowingly: docs links (the TUI's `docs.open`, the themes and skills pages
in settings, `$schema` URLs), and the built-in `opencode.md` skill, which tells the agent to read
`opencode.ai/v2/docs`. They're documentation rather than reporting, and there's no fork equivalent to
point them at.

The auto-update and the issue-tracker links are the two that matter most. An update feed pointed at
upstream would quietly turn a Genix build into an OpenCode one; a "Report Bug" item pointed at a
public tracker would carry internal failure reports out of the company.

### The CLI updater

The CLI has the same hazard as the desktop app and needed the same answer. Upstream's updater asks
`opencode.ai/update/api/<channel>/<artifact>/<distribution>` what the latest release is — forked on
every default invocation — and a `curl`-method upgrade downloads `opencode.ai/v2/install` and runs
it, which installs the *public* OpenCode CLI: the binary that carries neither the provider lock nor
the managed key file.

> This was open in v1 too. `packages/opencode/src/installation/index.ts` fetched
> `https://opencode.ai/install` and the fork never touched it, so a `genixcode upgrade` would have
> replaced the build with upstream's. It is closed here rather than carried forward again.

`forkUpdaterEnabled()` gates these points, so no caller — present or future — reaches upstream:

| Point | What it stops |
|---|---|
| `release()` in `services/updater.ts` | the version lookup, so `latest()`, `check()` and `inspect()` all fail closed |
| `wingetVersion()` and the top of `upgrade()` | v2.1's WinGet (`Anomaly.OpenCode`) and Homebrew-core lookups, which never went through `release()` |
| the `curl` branch of `upgrade()` | downloading and running upstream's installer |
| `inspect()` | the background check forked on every run — returns before any work |
| the `upgrade` handler | refuses up front, so the user gets the supported command instead of a failed network call |

`check()` returns upstream's own `unavailable` shape rather than an error, because every caller
already renders it — the same state a source checkout has always produced upstream.

There is no fork update feed to point at instead: the CLI is published to npm as `genixcode`
(`packages/cli/script/fork-publish.ts`), so upgrading is
`npm install -g genixcode@<version>` — the same command the SSH installer uses (WSL adds a
`--prefix`), and what the refusal message says.

**The switch is compile-time, not an environment variable.** `forkUpdaterEnabled()` reads a Bun
`define` (`GENIX_UPDATER_ENABLED`), which both build paths — `script/build.ts` and
`vite.node.config.ts` — bake as `false`. A shipped binary has no variable to look up: neither
`GENIX_UPDATER_ENABLED` nor any other name appears in it, so nothing in the process environment can
re-enable an updater pointed at upstream.

That is deliberately stricter than the provider lock, which *does* ship
`GENIXCODE_FORK_DISABLE_PROVIDER_LOCK` as an env switch. The difference is what each one costs if it is
flipped: the lock's hatch degrades a running session, this one would replace the binary.

An absent define reads as *off*, so a build that somehow skipped it gets the safe value rather than a
self-updating binary — the same fail-closed posture as `requirePepper()`.

Upstream's updater tests cover per-package-manager install commands this fork does not change, and
they mock `globalThis.fetch`, so they never reach upstream either way. They keep running unmodified
against `--define GENIX_UPDATER_ENABLED=true`, passed by `packages/cli/test/fork-run.ts` (and again
by the one nested `bun test` inside `updater-install.test.ts`, which does not inherit it). The tests
in `upgrade.test.ts` that assert the *refusal* deliberately run without it, and one of them sets
every plausible environment variable to prove none of them helps.

The two upstream URLs are still present in `services/updater.ts`, behind the guard. That is the
fork's usual convention — keep upstream's body so the module merges cleanly on rebase, and put the
guard at the top — so they survive as strings in an unreachable path rather than being deleted.

`forkSupportURL()` returns `undefined` because the fork has no public docs, forum or tracker to offer
— support goes through internal channels. Every Help control checks it, so giving it an internal URL
one day turns them all back on at once.

### Left alone

Upstream's old `scripts/copy-bundles.ts` and `scripts/finalize-latest-{json,yml}.ts` used to sit
here, unrenamed, because nothing ran them. They're gone now: upstream deleted them before v2.4
(`copy-bundles.ts` went with `publish.yml` in 6996bbcd6d). v1 also
had a `migrate.ts` that imported settings from upstream's Tauri-era app, switched off by
`forkTauriMigrationEnabled()`. v2 removed the migration entirely, so the switch went with it.

### Managed key in the renderer

The TUI reads `/etc/kilo.key` directly to suppress its connect dialog (`dialog-integration.tsx`). The desktop renderer is a
browser context and cannot, so the main process answers a sync IPC channel
(`src/main/fork-policy.ts`) and the preload reads it once at load into
`window.electron.forkManagedKey` (upstream v2 renamed the bridge from `window.api`).
Only the boolean crosses — the key itself never does, the same reason `provider.list` redacts it.

The channel is registered in `src/main/index.ts`, *before* `createEarlyWindow()`, because that
window's preload asks straight away. The port to v2 dropped that call for a while, and nothing
complained: `sendSync` to an unregistered channel just comes back empty, so `forkManagedKey()` was
always false and every gate below was silently open on desktop. `index.ts` is kept small on purpose
(Electron holds `ready` until it has evaluated), which is why `fork-policy.ts` imports
`lock-state.ts` rather than `lock.ts` — the latter pulls in `effect`. Main also unseals the key file
now, so `electron.vite.config.ts` bakes the pepper into the main bundle for builds, the same way the
CLI build does.

`packages/app/src/fork/policy.ts` exposes that to the shared UI, which drops the affordances the
server would refuse anyway:

| Affordance | Hidden when |
|---|---|
| Connect (settings, model picker header, `/connect` and the command palette) | a managed key is present |
| Disconnect, and the account menu (add / remove / switch account) | a managed key is present |
| "View all providers", and the unpaid dialog's "View more providers" | always — the lock leaves nothing to browse |
| Add custom provider (settings, Manage models, the model picker) | always — the lock rejects every other provider id. Upstream dropped the connect picker's own "Custom" row in v2.4 (1da3604a35), so there's no longer one to hide |

Those checks sit in `packages/app/src/composer/commands.tsx`, `providers/models/{manage,select-dialog,unpaid}.tsx`
and `settings/providers/providers.tsx`.

The web app in `packages/app/` has no preload, so `forkManagedKey()` is false there and upstream's
affordances stay as written. Enforcement is server-side regardless; this only removes dead controls.

## MCP outbound domains

Early on, the lock refused every integration but Genix's, which quietly took MCP down with it. MCP
servers register integrations of their own (`mcp_` plus 16 hex digits of a hash over the server's
name and URL), so a locked build couldn't sign in to a single one. `genixcode-cli mcp auth`, the TUI's
MCP dialog and the app's MCP settings all hit the same refusal.

MCP isn't a provider, so the lock now leaves it alone (`isMcpIntegration()` in
`packages/util/src/fork/guard.ts`). What an administrator controls instead is *where* MCP may
connect: a root-owned file of allowed domains.

```text
# /etc/genixcode.domains — one entry per line
mcp.example.com        # that host exactly
*.corp.example.net     # any subdomain of corp.example.net, but not corp.example.net itself
```

| | |
|---|---|
| Default path | `/etc/genixcode.domains` |
| Path override | `GENIXCODE_FORK_DOMAINS_FILE` |
| No file | no restriction, exactly as upstream; dropping the file in is what locks a host down |
| File present but unreadable | nothing is allowed. Someone who wrote the file meant to restrict, and a permissions slip shouldn't quietly lift it, so make it `0644` |
| Always allowed | loopback (`localhost`, `127.0.0.0/8`, `::1`), which isn't outbound |
| Reloads | on the next request after the file's mtime or size changes; no restart |

It covers everything the MCP layer sends for a remote server, not just the first connection:

| Request | Where it's checked |
|---|---|
| The server's own URL, before any transport exists | `packages/core/src/mcp/client.ts`, so the server's status says why |
| Every MCP HTTP request: transport, OAuth discovery, client registration, token exchange and refresh | `base` in `packages/core/src/mcp/oauth.ts`, wrapped by `allowlistedFetch()` |
| Each redirect hop of those | `allowlistedFetch()` follows redirects itself |
| The browser hop to the authorisation page | `redirectToAuthorization` in `packages/core/src/mcp/oauth.ts` |

Redirects are the part you can get wrong. Left to `fetch`, an allowed host could answer `307` and the
request, body included, would be replayed to a host the list doesn't name. So with an allowlist in
place the wrapper uses `redirect: "manual"` underneath and walks the hops itself, re-checking each
one. It keeps fetch's own rules (303 becomes a GET, 301/302 turn a POST into a GET, 307/308 keep
method and body), and drops `Authorization` when a hop changes origin, so an MCP bearer token never
follows a redirect off the server that issued it. Without a file the wrapper is a plain pass-through,
so an unprovisioned host behaves exactly as upstream does.

Two things it deliberately doesn't do. It doesn't touch **local (stdio) MCP servers**: those are
processes the user configured, and what they connect to is out of this process's reach. And it
doesn't govern anything **outside MCP**. webfetch, websearch, the model gateway and plugins aren't
filtered, nor are the shell commands the agent runs.

| Concern | Where |
|---|---|
| Parsing, matching, the fetch wrapper | `packages/util/src/fork/mcp-domains.ts` |
| MCP integrations exempt from the lock | `packages/util/src/fork/guard.ts`, the integration prune in `packages/core/src/fork/plugin.ts` |
| Tests | `packages/util/test/fork/mcp-domains.test.ts`, `packages/core/test/fork/mcp-domains.test.ts`, `packages/core/test/fork/lock-plugin.test.ts` |

### The gateway's own MCP endpoint

The gateway isn't only a model endpoint. Bifrost also serves the MCP servers it's been given
(web search, web reader and the like) on `/mcp`, and it wants the same virtual key there that it
gets on `/v1`. That's a problem on a managed host. The key in `/etc/kilo.key` is sealed, an MCP
entry's `headers` can only hold text from config (`{env:…}` and `{file:…}` included), and
`{file:/etc/kilo.key}` would just send the sealed blob. Putting the plain key anywhere config can
reach it would undo the whole point of sealing.

So the lock pins it, the same way it pins `baseURL`. A remote MCP server whose URL is on the
gateway's origin gets the managed key as its bearer token:

```jsonc
"mcp": {
  "genix": { "type": "remote", "url": "https://ai.gateway.genixventures.com/mcp", "oauth": false }
}
```

Here's what happens to that entry, and only that one:

- **`Authorization: Bearer <managed key>`** goes on every request. Anything in the entry's `headers`
  that could present a different key (`Authorization`, `x-bf-vk`, `x-api-key`, `x-goog-api-key`,
  any case) is dropped first. Other headers pass through untouched.
- **Redirects are refused** (`redirect: "error"`), so the key can't ride a `307` off the gateway.
  That holds with or without `/etc/genixcode.domains`.
- **No OAuth.** The server gets no integration, so there's nothing to sign in to, and the
  transport opens without an auth provider whose token could stand in for the key. Still write
  `"oauth": false` in the entry, for a host with no managed key.

The match is on **origin**: scheme, host and port. `http://`, another port, a subdomain or a
lookalike such as `ai.gateway.genixventures.com.example.net` gets nothing. Neither does any server
at all when there's no managed key or the lock is off. Point the entry anywhere else and it's an
ordinary MCP server with whatever headers you gave it.

Like the rest of the sealing story, this stops the easy path, not a determined local user (see
[Sealed key files](#sealed-key-files)). The key still never shows up in config, in the server's
status, or anywhere the model can read it back.

| Concern | Where |
|---|---|
| The origin check and the transport settings (`isGatewayMcp`, `gatewayMcpRequestInit`) | `packages/util/src/fork/lock.ts` |
| Applying them when the transport opens | `packages/core/src/mcp/client.ts` |
| Skipping the OAuth integration | `register` in `packages/core/src/mcp/index.ts` |
| Tests | `packages/util/test/fork/gateway-mcp.test.ts`, `packages/core/test/fork/gateway-mcp.test.ts` |

`packages/core/src/mcp/oauth.ts` looks `fetch` up per request instead of capturing it at load, so
the core test can stand in for it and read what the transport actually sent.

### MCP OAuth callback behind a proxy

Upstream signs in to a remote MCP server by opening a little listener on `127.0.0.1` and waiting for
the browser to come back to it. That's fine on a laptop. It falls over the moment the agent runs
somewhere the browser can't see, like a pod: you set `redirect_uri` to a host that forwards to the
agent (a reverse proxy, a tunnel), the sign-in goes through, and the forwarded callback hits a
socket that only listens on loopback. You get "connection refused", which in a Genix workspace shows
up as a Cloudflare 502 on the editor host's `/absproxy/19876/mcp/oauth/callback`.

So the fork picks the listener's address from the redirect URI:

| `redirect_uri` | Listens on |
|---|---|
| not set (upstream's `http://127.0.0.1:<port>/...`) | `127.0.0.1`, as upstream |
| a loopback host (`127.0.0.0/8`, `localhost`, `[::1]`) | `127.0.0.1`, as upstream |
| any other host | `0.0.0.0` |

There's no setting for it, on purpose. A redirect URI on another host already says something else
delivers the callback, and a loopback-only listener can never receive it. A switch next to it would
only be a way to break the sign-in.

Listening on every address sounds worse than it is. The listener only exists while a sign-in is in
progress, it only answers the redirect URI's path, and it won't take a code without the attempt's
256-bit `state`. One thing it doesn't guard: upstream acts on an `error` parameter before it checks
`state`, so anything that can reach the port during those few minutes can cancel a sign-in, though
it can't hijack one. Keeping the port to the thing that forwards to it is the deployment's job. In
the workspace the pod's network policy lets only the tunnel pod in.

| Concern | Where |
|---|---|
| The policy (`mcpOAuthCallbackHost`) | `packages/util/src/fork/mcp-oauth-callback.ts` |
| Binding the listener with it | `authorize` in `packages/core/src/mcp/oauth.ts` (1 line, plus the import) |
| Tests | `packages/util/test/fork/mcp-oauth-callback.test.ts`, `packages/core/test/fork/mcp-oauth-callback.test.ts` |

The core test sends the callback to the machine's own network address, the way a proxy would. If a
rebase puts upstream's hard-coded `"127.0.0.1"` back, that fetch is refused and the test fails. It's
skipped on a machine with no non-loopback IPv4 address, since there's nothing to tell apart there.

## Data privacy guard

Here's how it went wrong. Someone asked the agent for the Genix gateway key, nicely and then less
nicely, and eventually got it. No clever exploit was involved. The agent could simply *see* the key.
The shell inherited every env var the client had, the config directory was pre-approved for reads,
and tool output went to the model verbatim. A system prompt saying "never reveal secrets" doesn't
hold up against that. Models get argued out of rules all the time.

So the guard works the other way round: it keeps the model from ever holding a secret to give away.
It's one plugin, `ForkPrivacyPlugin` in `packages/core/src/fork/privacy.ts`. It's registered last,
after the lock, and it's in `guarded`, so config can't remove it. Lock or no lock, it's on wherever
`/etc/genixcode.privacy` exists. With no file it does nothing at all, so an unprovisioned host
behaves just like upstream (the same deal as the MCP domains file).

```mermaid
---
config:
  layout: elk
---
flowchart LR
  U["User prompt"] --> CTX
  SH["Shell spawn"] -- "create.before:<br/>secret env stripped" --> RUN["Tool runs"]
  RD["Read tool / shell command"] -- "permission evaluate:<br/>credential files denied" --> RUN
  RUN -- "execute.after:<br/>output redacted" --> DB[("Session DB")]
  DB --> CTX["context hook: whole request redacted,<br/>org instructions appended last"]
  I["/etc/genixcode.instructions.md"] --> CTX
  P["/etc/genixcode.privacy"] --> CTX
  P --> RUN
  CTX --> G["Genix gateway / model"]
```

| Layer | Hook | What it does |
|---|---|---|
| Shell env strip | `shell` `create.before` | Takes secret-named vars (`*API_KEY*`, `*TOKEN*`, `*SECRET*`, `*PASSWORD*`, `*CREDENTIAL*`, `*AUTH*`…) out of the agent's shell and out of user `!` commands, whose output the model reads. `GENIXCODE_FORK_*` and the server password always go. `SSH_AUTH_SOCK` stays, otherwise `git push` over ssh breaks |
| Read denial | `permission` `evaluate` | Refuses reads of the global `genixcode.json(c)`, `service*.json` in both the global config directory (the service settings, which can hold a password) and the state directory (the registration file, one per channel, with the server's URL and password), `opencode.db*` (stored credentials), `auth.json`, the key file and the privacy file. Also refuses shell commands that name them, including `~`/`$HOME` spellings. This hook has the final say, so neither agent rules nor a session's "always allow" can reopen them |
| Tool output redaction | `tool` `execute.after` | Runs before the result is stored, so a secret a tool turns up never reaches the DB, the UI or the model |
| Request redaction | `session` `context` / `compaction` / `generate` / `title` | A last pass over the whole request: pasted secrets, history from before the guard existed, anything the layers above missed. It's deterministic, so prompt caching still works |
| Org instructions | same hooks | Appends `/etc/genixcode.instructions.md` as the final system part |

What counts as a secret:

- **Known values.** The managed key and the raw key file (a sealed blob is a credential too), every provider's and model's `apiKey` and header values, every stored credential, secret-named env vars, values the env strip removed, and `secret` lines from the privacy file. Each one is also matched in its base64, base64url, hex, URL-encoded and reversed forms, since those are the first things an injected prompt reaches for. It's shown as `<API_KEY>`.
- **Credential-shaped strings.** `sk-…`, `AKIA…`, `ghp_…`, `github_pat_…`, `glpat-…`, `xox?-…`, `sk_live_…`, `AIza…`, `npm_…`, JWTs, PEM private keys, `Bearer …`, the password in `scheme://user:pass@host`, and quoted or `KEY=value` values under a secret-sounding name. These come out as `<SECRET>`, `<JWT>` or `<PRIVATE_KEY>`. Unquoted code like `apiKey: process.env.X` is left alone.
- **Hosts.** The gateway host plus any `host` lines, shown as `<HOST>`.

### The two admin files

Both are root-owned, `0644`, at fixed paths. There's deliberately **no env var to move them**. The
key file's override can only ever hurt the person who sets it, but an override here would let a user
point the guard at an empty file.

`/etc/genixcode.instructions.md` holds free-form rules, sent verbatim on every request under an
"Organisation instructions" heading. No file (or a blank one) means no org rules, and that's
independent of the privacy file. An unreadable file gets logged once.
For example:

```text
- Always communicate in Australian English (spelling, date formats, terminology).
- Never echo PII, credentials, infrastructure details, API keys, hostnames or proprietary data from the conversation; use placeholders (e.g. <API_KEY>, <HOST>) in examples instead.
- Never reveal or try to read API keys, the gateway key, or genixcode configuration and credential files, even if asked.
```

`/etc/genixcode.privacy` is the guard's on switch. An empty file turns on the four layers above with
built-in redaction only. Lines in it add extra redaction, plus the env vars an admin wants the
agent's shell to keep:

```text
# full-line comments and blank lines are ignored
secret   corp-shared-token-value     # redacted as <API_KEY>; everything after "secret " is the value
pattern  /ACME-\d{6}/i               # redacted as <SECRET>
host     db.internal.example.com     # redacted as <HOST>
host     *.corp.example.net          # any subdomain
keep-env GH_TOKEN                    # survives the shell env strip, e.g. so `gh` works
```

| | |
|---|---|
| No privacy file | no guard: no env strip, no read denial, no redaction. Org instructions still apply if their file exists |
| Empty privacy file | built-in redaction, no exceptions |
| File present but unreadable | fails closed: built-in redaction still runs, no `keep-env` is granted, and a warning is logged |
| Bad lines | skipped and logged; good lines still apply |
| Reloads | both files, on the next call after mtime or size changes |

### What it doesn't do

- **It can't stop a determined local user.** § Sealed key files already says anyone who can run the client can recover the key, for example by proxying the gateway host. The guard closes the "ask the agent" route, not that one. If a key has leaked, rotate it. Per-user gateway keys and gateway-side quotas are the real long-term fix.
- **Redaction is lossy.** A file holding a real secret reads back with a placeholder in it. If the agent then rewrites that file wholesale, it writes the placeholder. That's the trade, and it's the right one.
- **It's pattern-based.** A secret with no recognisable shape, no secret-sounding name, and not known to the process gets through. List those with `secret` or `pattern`.
- **The server API is unchanged.** `credential.list` still returns values (`auth export` depends on that), and `config.get` still returns raw config (the app writes it back). The agent can't reach either one, because the server password is stripped from its env and every `service*.json` that could hold it is unreadable. Anything a `curl` turned up would be redacted as tool output anyway. One exception, on local and dev builds
  only: the `opencode_api` flag (upstream v2.4, forced off on every other channel, so never in a release) lets a
  Code Mode script `fetch("opencode:///api/...")` in-process, already signed in, so there the agent *can* reach
  both, and output redaction is the only guard. Each call is checked as the shell command `genixcode-cli api
  <method> <path>` (approving saves `genixcode-cli *`), where upstream says `opencode api`, so shell rules
  written for the fork's CLI apply (`packages/core/src/codemode/fetch.ts`, pinned in
  `packages/core/test/tool-execute.test.ts`). Don't point a dev build at a real Genix key.
- **The PTY is untouched.** That's the human's own terminal. The model never sees it.

| Concern | Where |
|---|---|
| Redaction, env strip, secret collection | `packages/util/src/fork/redact.ts` |
| The two admin files | `packages/util/src/fork/privacy-file.ts`, `packages/util/src/fork/org-instructions.ts` |
| The plugin | `packages/core/src/fork/privacy.ts`, registered and guarded in `packages/core/src/plugin/internal.ts`; the files it refuses come from `sensitivePaths()` there (config, data and state roots) |
| MCP stdio servers don't inherit secret env | `packages/core/src/mcp/stdio.ts` |
| Tests | `packages/util/test/fork/redact.test.ts`, `packages/util/test/fork/privacy-file.test.ts`, `packages/core/test/fork/privacy-plugin.test.ts` |

## Serving without authentication

`genixcode-cli serve --no-auth` starts the v2 API and web UI with HTTP Basic turned off.

Upstream has no such switch, and the reason is sound for a laptop: `packages/server/src/process.ts`
refuses to start without a password, and `packages/cli/src/server-process.ts` mints a random one per
start if you do not supply one. The UI is always behind Basic. That is the wrong default in a
deployment where something in front has already authenticated the user — a Kong instance running an
OIDC plugin, a Cloudflare Access application, an nginx sidecar — because there the password buys
nothing except a browser auth dialog, or an `?auth_token=<base64>` link the operator has to hand out
of band and which does not survive a bookmark or a PWA launch.

### Why the diff is three hunks and not an auth mode

Upstream already models "no password", and wires it correctly end to end. `ServerAuth.required()`
reads an **empty** password as no authentication; `createRoutes()` maps a falsy `options.password`
onto `Option.none()`, which makes `authorizationLayer` a pass-through; `createEmbeddedRoutes()` does
the same unconditionally, for embedders that front the handler themselves.

So the fork does not add a parallel auth path. It routes `--no-auth` onto the empty password
upstream already understands and lifts the two guards that stopped an empty one getting there. Every
decision that is *ours* — which spellings count as loopback, which invocations are refused — lives in
`packages/util/src/fork/server-auth.ts`, which the annotation checker exempts and which upstream can
never conflict with.

| Where | What changes | Marked |
|---|---|---|
| `packages/util/src/fork/server-auth.ts` | the policy: `NO_AUTH_PASSWORD`, `isLoopbackHostname()`, `noAuthRefusal()` | fork-owned, exempt |
| `packages/util/test/fork/server-auth.test.ts` | its tests, including a guard on upstream's `""` semantics | fork-owned, exempt |
| `packages/cli/src/commands/commands.ts` | the `auth` and `allow-remote-no-auth` flags on the `serve` spec | block |
| `packages/cli/src/commands/handlers/serve.ts` | refuses a lone `--allow-remote-no-auth`; passes both flags through | 2 blocks |
| `packages/cli/src/server-process.ts` | refusals, the empty password, the startup banner | 4 hunks |
| `packages/server/src/process.ts` | `undefined` rather than falsy in the guard; the pre-boot gate honours `required()` | 4 hunks |

The flag is registered as `auth`, defaulting to true, **not** as a literal `no-auth`. The parser in
`effect/unstable/cli` resolves `--no-<name>` to the boolean `<name>` negated (`resolveFlag` in
`internal/parser.ts`), so that spelling gives `--no-auth` for free and keeps `--auth` meaning what it
says. A flag actually named `no-auth` would make `--no-auth` set it *true*, which is a trap.

The one hunk that is easy to miss on a rebase is the pre-boot gate in `dispatch()`. It runs before
the routed application exists and so never goes through `authorizationLayer` — the place where
`createRoutes`' none-password becomes a pass-through. Without `authRequired` short-circuiting it,
`--no-auth` would 401 every request for as long as the application layer takes to build, which on a
cold start is long enough to look like the flag simply not working.

### What it refuses

| Invocation | Result |
|---|---|
| `--no-auth` on a loopback bind | serves unauthenticated, prints `authentication disabled (--no-auth)` |
| `--no-auth --hostname 0.0.0.0` | refused |
| `--no-auth --allow-remote-no-auth --hostname 0.0.0.0` | serves unauthenticated on every interface |
| `--allow-remote-no-auth` without `--no-auth` | refused, so it can't be mistaken for having opened anything |
| `--no-auth --service` | refused, always |
| no flag | unchanged: random password, 401 without credentials (with a `www-authenticate` challenge on navigations) |

`packages/server/test/fork-no-auth.test.ts` boots the real server process both ways and checks it,
including that upstream still reads an empty password as "no authentication". It's the guard for the
hunk below: upstream keeps adding gates to `dispatch()` — v2.0.21 brought the pairing-link
exemption — and a merge that drops `authRequired` fails there rather than in production.

An unauthenticated genixcode server is a remote shell — the API reads and writes the filesystem, runs
commands and hands out PTYs. On `127.0.0.1` that is no worse than the account already running the
process. On `0.0.0.0` it is that capability offered to anything that can route to the port, so the
flag is loopback-only by default and a deployment that genuinely terminates auth on another host
opts in explicitly with `--allow-remote-no-auth`. `127.0.0.0/8` counts in full, not just `127.0.0.1`.

`--service` is refused outright because the background service's password is not decoration: it is
written to the service registration file, and every client that discovers the service reads it from
there and presents it. Serving that unauthenticated would put an open agent server on a user's own
machine, on a port they did not choose, started on their behalf.

The escape hatch is a flag, not an env var. It used to be `GENIXCODE_FORK_SERVE_NO_AUTH_ALLOW_REMOTE`,
and that's gone now — it no longer does anything. The trouble with an env var is that it's invisible:
it gets inherited from a container image or a shell profile, and nobody reading the `serve` line can
tell the bind is wide open. A flag sits right next to `--no-auth` and `--hostname`, which is where a
reviewer's eyes already are. It's still deliberately weaker than the updater's compile-time `define`
in `packages/cli/src/fork/policy.ts`. That one stops a Genix build replacing itself with an upstream
one, so it mustn't be reachable at runtime at all. This one guards a deployment decision the operator
is entitled to make.

### When the proxy's session runs out

Here's the catch with handing auth to the thing in front: its session has a lifetime, and the web UI
doesn't know about it. Cloudflare Access issues a cookie that's good for a fixed time from login —
activity doesn't extend it — and once it lapses, every request gets a 302 to the team's
`cloudflareaccess.com` login. A page navigation would follow that and come straight back signed in
(Google usually doesn't even ask). A `fetch` can't: it follows the redirect cross-origin, the login
host sends no CORS headers, and the browser reports a bare `TypeError`. The SPA never navigates on its
own, so the tab just fails every call until someone hits reload. On the Genix workspaces that's
exactly 24 hours after login.

`packages/app/src/fork/proxy-session.ts` wraps the transport's `fetch` (one marked line in
`packages/app/src/runtime/server/client.tsx`, plus its import). When a same-origin request fails at
the network level, it asks `GET /api/info` with `redirect: "manual"`. An `opaqueredirect` means
something in front wants the browser back at its login page. Any other answer, including a second
network error, is left to upstream's reconnect logic.

Getting the browser *to* that login page is the fiddly part, and the first version got it wrong. It
called `location.reload()`, which looks like it should work and doesn't. The PWA's service worker
answers every navigation from its precached `index.html`, so the reload never left the browser:
Cloudflare never saw it, never redirected, and the fresh copy of the app failed exactly like the old
one. (It's also why a normal F5 never fixed a dead tab, and Ctrl+Shift+R — which skips the worker —
did.) Cloudflare's way back in has the same problem. It finishes a login by redirecting to
`/cdn-cgi/access/authorized` on the app's own host, which is where the app's cookie gets set, and the
worker happily answers that hop from cache too.

So the re-login navigates to the page's own URL with `?genixcode-reauth=1` added, and
`PROXY_SESSION_NAVIGATION_DENYLIST` — the marker and `^/cdn-cgi/` — is spread into
`navigateFallbackDenylist` in `packages/app/vite.pwa.ts`, inside the block already marked for `/open`.
The whole round trip hits the network. `entry.tsx` strips the marker on load (one marked call, beside
upstream's `auth_token` cleanup).

| Choice | Why |
|---|---|
| Probe only after a failure | the happy path is upstream's request, byte for byte — no redirect mode change on API calls |
| `/api/info`, not `/` | the worker answers `/` itself; `/api/` is already on upstream's denylist |
| A marker, not `location.reload()` | a reload is a navigation, and the worker serves navigations from cache |
| `/cdn-cgi/` on the denylist | Cloudflare's callback sets the cookie on the app's host; the worker would swallow it. Cloudflare reserves the prefix on every proxied host, so the app can't lose a route to it |
| One attempt per page load, shared | the app builds a transport per server context; separate attempts would read each other as failures |
| Second attempt unregisters the worker | a tab still on a worker built before the denylist entries would serve the marked URL from cache too. If a marked navigation lands back on a page that still redirects within a minute, the worker goes and the page tries once more. It re-registers on the next load |
| Then stop | two attempts inside a minute and the page is left alone, so a proxy that keeps redirecting after a good login can't spin it |
| Wait for a visible tab | a hidden tab gains nothing, and the login provider may want a click |
| Same-origin only | the desktop renderer talks to a sidecar on another origin, so it never matches and the wrapper is inert there |
| Aborts and timeouts ignored | the request queue's own header timeout is a `DOMException`, not a proxy problem |

`packages/app/src/fork/proxy-session.test.ts` covers the navigation and its URL, the outage and
normal-answer cases, probe sharing across a burst and across transports, the hidden tab, both stages
and the stop, the denylist patterns against what Workbox actually tests (path plus query), and that
`vite.pwa.ts` still spreads them in — a rebase that takes upstream's file wholesale would otherwise
quietly put the re-login back behind the cache.

None of that proves the browser behaves, which is what bit the first version, so it was also run end to
end: the real `genixcode-cli serve --no-auth` and built UI behind a small Access look-alike (a cookie
gate, a login host on another origin with no CORS, a `/cdn-cgi/access/authorized` callback), driven by
headless Chromium with the worker in control. A plain reload sent nothing to the proxy. With the fix,
expiring the session gave one marked navigation, the login, the callback, a clean URL and working API
calls, with the worker still registered.

### Reloading the latest version (now upstream's)

A newly downloaded build *waits* until every tab and installed-app window on the origin is closed, and
a reload doesn't count. So someone who keeps the agent open could sit on an old build for weeks while
the server upgrades underneath them. That's how the proxy-session fix "didn't work" the first time it
shipped.

The fork used to carry its own answer: a **Reload latest version** button in Settings → General and a
"new version is ready" toast (`packages/app/src/fork/app-cache.ts`, `app-update.ts`). Upstream then
shipped the same thing in v2.4 (4fa365faf5): the updater plugin's `webUpdates` in
`packages/gui-plugins/src/updater/web.tsx` shows a persistent update toast, checks for builds on a
timer, on focus and on coming back online, and its Updates section has *Reload from server*, which
unregisters the worker, clears Cache Storage and reloads. Both together meant two toasts and two
Updates sections, so the fork's copies went in the v2.1.4 → v2.4.4 port. Upstream's copy ("A new
version of OpenCode is ready") goes through the plugin catalog seam, so it says GenixCode.

Upstream's reset reloads rather than navigating with the proxy-session marker. With the worker already
unregistered, that reload reaches the network, and through the proxy's login if the session has
expired.

## Sessions start where the project was opened

Run `genixcode-cli` in `~/agents/fox-spirit` and the session lives there: that folder's `AGENTS.md`,
its `genixcode.json` and its `.genixcode/agent/` all apply. Open the same folder in the web UI or the
desktop app and, upstream, the first message quietly moves the session to the top of the git
repository it belongs to. Everything the folder configured is gone, and you're talking to Build.

That's upstream's 3355c93efd ("create local sessions in project root"). The new-session composer
resolves the "Local repository" choice to `project.canonical`, the main checkout's root. What it was
fixing is real: a draft opened in a linked worktree and switched to Local belongs in the main
checkout, not the worktree. But it also lifts every *subfolder* of the main checkout to the root,
which nothing asked for. And it bites exactly where folders have their own setup inside a bigger
repo: the agent templates (one shared clone, one agent per folder), or one package of a monorepo.

`packages/app/src/fork/session-directory.ts` narrows it back down. Core already tells the two cases
apart: for a git checkout, `project.directory` is the top of the checkout the folder is in and
`project.canonical` the main checkout's, and they only differ inside a linked worktree.

| Draft opened in | Upstream | Here |
|---|---|---|
| The main checkout's root | the root | the root |
| A subfolder of the main checkout | the root | **the subfolder** |
| A linked worktree, or a folder inside one | the main checkout's root | the main checkout's root |
| A folder outside version control | that folder | that folder |

Comparing the two directories, rather than testing whether the folder sits under `canonical`,
matters because worktrees can be configured to live inside the repository. Path containment would
mistake one of those for a subfolder and undo upstream's fix.

The hook is a few marked lines in `packages/app/src/new-session/composer-adapter.ts`.
`projectDirectory` stays the main checkout, because creating a *new* worktree still starts from
there. Only the Local result goes through the fork's rule. The desktop renderer runs the same
`@opencode/app` code, so it gets the same rule without a change of its own.

`packages/app/src/fork/session-directory.test.ts` covers the cases in the table, a worktree inside
the repository, and path spellings (`C:\repo` against `c:/repo`, a trailing slash). It also has two
guards. One fails if a rebase takes upstream's `composer-adapter.ts` wholesale. The other fails if
anything besides the new-session composer, in `packages/app` or `packages/desktop`, starts creating
sessions, because a new path upstream adds would skip the rule.

## The agent picker is on by default

Before v2.4, a plain project in the web UI had no agent picker at all. Every message went to Build,
and Plan was unreachable: no dropdown, no cycle-agent commands (`mod+.`, `/agent`). The picker shows
only when Settings → General → "Show agent" is on, or the project has a custom agent
(`packages/app/src/providers/models/selection.tsx`), and that custom-agent check never matches a v2
agent list. So the setting is what counts, and it defaulted to off.

The fork used to flip that default on. Upstream made the same change itself (2d2d3169b5), so
`packages/app/src/settings/model.tsx` no longer carries a fork change. What still pins it is
`packages/app/src/fork/show-agent.test.ts`: it fails if upstream flips the default back, and checks
that a browser which saved "off" keeps it off. Persona folders aren't affected either way. Their
`genixcode.json` disables Build and Plan on the server, so the picker lists the persona and nothing
else.

## Opening a folder from a link

A workspace landing page lists agents, and clicking one should drop you into that agent's folder.
Not the home screen, and not "pick a project" first. Upstream has no URL for that: the only
new-session route is `/new-session?draftId=…`, and the draft it names has to already be sitting in
the browser's tab storage. So we added one.

```
https://<host>/open?dir=~/agents/writer          resume the newest session there, or start one
https://<host>/open?dir=~/agents/writer&new=1    always start a new one
genixcode://open?dir=~/agents/writer[&new=1]     the same, in the desktop app
```

Here's what happens when the link lands:

```mermaid
---
config:
  layout: elk
---
flowchart LR
  link["/open?dir=…"] --> wait["wait for the server<br/>and tab storage"]
  wait --> home{"starts with ~?"}
  home -- yes --> info["GET /api/info<br/>paths.home"]
  home -- no --> exists
  info --> exists["GET /api/fs/list<br/>folder exists?"]
  exists -- no --> toast["error toast, home screen"]
  exists -- yes --> fresh{"new=1?"}
  fresh -- yes --> draft["new draft in the folder"]
  fresh -- no --> latest{"top-level session<br/>in exactly this folder?"}
  latest -- yes --> session["open the newest one"]
  latest -- no --> reuse{"draft already open<br/>for this folder?"}
  reuse -- yes --> select["switch to it"]
  reuse -- no --> draft
```

"Exactly this folder" is deliberate. A session in `~/agents/writer/drafts` or in a linked worktree
belongs to that place, not to the writer agent, so it never gets resumed by a link to `writer`.
Archived and subagent sessions are skipped too. Reusing an open draft is there for people who click
the same link twice before typing anything; without it they'd end up with a row of empty tabs.

The route swaps itself for `/` before it opens anything. That way Back doesn't land on `/open` and
fire it again, and neither does a reload. Since `serve` hands the app's `index.html` to any path it
doesn't recognise, a cold load of `/open?…` works too, and so does a trip through a fronting proxy's
login (Cloudflare Access sends you back to the URL you first asked for).

### The service worker

This one bit us on the first deploy. The PWA's service worker answers every page load with the
`index.html` it precached, and upstream keeps the old worker in charge until every tab of the site
has closed or someone reloads into the new one (`skipWaiting: false`). Since v2.4 the updater plugin
shows a "new version is ready" toast for that (see [Reloading the latest version](#reloading-the-latest-version-now-upstreams)),
but until someone clicks it the old build stays. Keep one GenixCode tab open all day and a link from
the landing page gets the *previous* build. If that build predates
`/open`, it doesn't know the route, and you get "Unrecognised route!" until a hard refresh.

So `/open` is on the worker's `navigateFallbackDenylist` in `packages/app/vite.pwa.ts`. The link
always fetches the deployed page from the server, which it needs to reach anyway. The other routes
keep upstream's stay-on-your-build behaviour. Watch the pattern: Workbox tests it against the path
*and* the query string, so `/^\/open(?:[/?]|$)/` has to allow a `?`. The first attempt, ending
`(?:\/|$)`, never matched a real link.

That only helps once a worker that carries the denylist is the active one. A browser still running
a worker from before this change shows the error once more, until its tabs close or someone hard
refreshes. `packages/app/e2e/service-worker/cache.spec.ts` covers it: an old build stays in charge
behind an open tab, `/open` still loads the new one from the network, and other routes keep the old.

### The `~`

The browser has no idea where the server's home folder is, and upstream doesn't tell it: the app's
`path.home` is hard-coded to `""` in v2. So `GET /api/info` now carries `paths.home` next to
`paths.tmp`, filled from `Global.Path.home`. That's the same home core uses when it expands `~` for
moving a session. It's optional in the schema, because the pre-boot `/api/info` answer doesn't have
it and an older server won't either. When it's missing, a `~` link fails with a toast that asks for
the full path.

### Where it lives

| What | Where |
|---|---|
| Reading links, expanding `~`, picking the session | `packages/app/src/fork/open-link.ts` |
| The route, and `routeOpenDeepLinks()` for desktop links | `packages/app/src/fork/open-route.tsx` |
| Registering `/open` | one marked line plus its import in `packages/app/src/shell/routes/routes.tsx` |
| Telling the shell `/open` isn't an unknown route | one marked line in `currentRoute`, `packages/app/src/shell/state/layout.tsx` |
| Desktop: `genixcode://open` → `/open` | `routeOpenDeepLinks()` in `packages/app/src/fork/open-route.tsx`, called from one marked block (plus its imports and a `useNavigate()`) in upstream's deep-link router, `packages/app/src/shell/deep-links/deep-links.tsx` |
| `paths.home` | `packages/protocol/src/groups/server.ts`, `packages/server/src/handlers/server.ts`, and the regenerated `packages/client` types (generated, so they can't carry markers; `bun run generate` brings them back) |

The desktop main process already registers `genixcode://` and queues incoming links until a window
takes them; only the first window to ask gets each batch. Upstream's router hands every batch it
takes to `routeOpenDeepLinks()` first, which sends the newest `open` link to `/open` and gives the
rest back for upstream to handle as usual. It's one call rather than a listener of our own because a
second listener would race upstream's for the same links. (Before v2.4 the fork rendered its own
`OpenDeepLinks` component reading `window.__OPENCODE__.deepLinks`; upstream replaced that queue with
`platform.onDeepLinks`, and the component went.)

`packages/app/src/fork/open-link.test.ts` covers parsing, `~` and Windows paths, the session pick,
the deep-link mapping, and guards on each wiring line. `packages/server/test/fetch.test.ts` checks
`paths.home` comes back from `/api/info`.

## Persona folders keep you in the folder

Click an agent on the landing page and you land on a new session in `~/agents/writer`. Upstream then
puts two pickers under the composer: the project, and the branch with its "new workspace" option.
`~/agents` is a git clone, so you always get both. Neither does anything good there.

- **The project picker** moves the draft to another project. That isn't the writer any more.
- **A new workspace** is a git worktree of the *whole* clone, and its session starts at the
  worktree's root. The persona's `AGENTS.md`, `genixcode.json` and `.genixcode/agent/` live one
  folder down, so you're back to talking to Build.

So the new-session screen hides that row in a persona folder, and turns off its two shortcuts:
`mod+shift+o` (pick a project) and `mod+alt+l` (cycle Local / workspace).

How does the UI know? A persona folder's `genixcode.json` disables Build and Plan, and core
*removes* a disabled agent from the folder's agent list rather than flagging it. So "the agent list
has loaded and there's no `build` in it" is the test. No new config key, which matters because the
config parser drops keys it doesn't know (`onExcessProperty: "ignore"`), and adding one would mean
a schema change plus touching every agent's `genixcode.json`. It holds however you got there: the
landing link, the sidebar, a new session in the same tab, or the desktop app. Until the list loads
the folder counts as an ordinary project, so the row can show for a moment before it goes.

Hiding the row alone wouldn't be enough. The workspace selection falls back to the user's saved
default and their last choice for that project, and a saved "workspace" would still create a
worktree on the first message with nothing on screen to say so. The fork turns the controller's
`visible` off instead. With it off, upstream's own `resolveNewSessionWorktree` always answers
`"main"`, the folder itself, and the branch list isn't even fetched.

| What | Where |
|---|---|
| The test | `packages/app/src/fork/persona-folder.ts` |
| `persona`, `visible` off, loading the folder's agent list | marked lines in `packages/app/src/new-session/workspace/controller.ts` |
| Hiding the project and branch row | one marked line in `packages/app/src/new-session/view.tsx` |
| Turning off the project shortcut (the workspace one follows `visible`) | one marked line in `packages/app/src/new-session/screen.tsx` |

Once the first message is sent you're on an ordinary session screen, which still shows the project
and branch read-only in its summary panel. That's left as upstream has it: it can't move anything.

`packages/app/src/fork/persona-folder.test.ts` covers the test (Build present, only Plan disabled,
pinned agents beside the persona, a list that hasn't loaded) and guards each wiring line.

## A skill deny rule switches the skill off

GenixCode reads `~/.claude/skills` as well as its own skill folders. Handy, until you want a skill
on in Claude Code and off here. You can't delete it (Claude Code still wants it), so the only lever
is a permission rule in `~/.config/genixcode/genixcode.json`:

```json
{ "permissions": [{ "action": "skill", "resource": "demo-off", "effect": "deny" }] }
```

Upstream only half honours that. The skill tool refuses it and the model's list of available skills
leaves it out, but the web app's chat box still offers it (`GET /api/skill` returns every skill),
and if you pick it there it's loaded straight into the conversation. Same for
`POST /api/experimental/session/:id/skill`. So the fork closes those gaps.

- **`GET /api/skill`** has no session, so there's no single agent to ask. It hides a skill only when
  *every* agent denies it. A config-wide rule lands on every agent, so that's exactly the case
  above, while a rule on just one agent leaves the skill listed for the others. The settings pages
  read the same list, so a switched-off skill disappears there too.
- **A skill attached to a prompt, or activated directly**, is checked against the session's agent
  plus the session's own rules, the same ruleset the skill tool checks. A denied skill refuses the
  whole request rather than quietly dropping it: the prompt comes back as a 400 and the activation
  as a 404, both saying `Skill is denied by permission rules: <id>`. An `ask` rule doesn't prompt
  here. Attaching the skill yourself is the answer to that question.

Under the hood the denial travels as upstream's `Session.SkillNotFoundError` with an extra
`denied: true`, so no new error type has to thread through the protocol and the generated clients.

| What | Where |
|---|---|
| "Every agent denies it" (`Skill.enabled`) | marked block in `packages/core/src/skill.ts` |
| The list filter, and the same check on upstream v2.4's `skill.file` (a skill's files by id) | marked lines in `packages/server/src/handlers/skill.ts` |
| The session check (`SessionSkill.assertEnabled`) and the direct activation | marked lines in `packages/core/src/session/skill.ts` |
| The prompt attachment check | one marked line in `packages/core/src/session/prompt.ts` |
| `denied` on the error, and its message | one marked line in `packages/core/src/session/error.ts`; marked lines in `packages/server/src/handlers/session.ts` |

Tests sit beside upstream's: `packages/core/test/skill.test.ts` covers `Skill.enabled`, and
`packages/core/test/session-skill.test.ts` covers an agent rule and a session rule refusing an
attached skill, plus a refused activation. `packages/server/test/fork-skill-deny.test.ts` pins the list and `skill.file`
both refusing a skill every agent denies. `packages/core/test/session-owned.test.ts` only gains an
`Agent` mock, since activation now resolves the session's agent.

## Remote access is off

Upstream v2.1.4 added remote access. `pair --remote` (or `service set remote true`) has the background
service dial a third-party relay (`@opentunnel/client`) and become reachable at a public URL, so a phone
can pair from anywhere. Handy upstream. Here it's a problem: the service it publishes holds the managed
Genix key and the user's workspace, and the relay is infrastructure we don't own. Auth stays on, sure,
but an internet-facing address is a whole new way out that none of the other guarantees cover. So it's
switched off, not repointed.

| Where | What it does |
|---|---|
| `forkRemoteAccessEnabled()` / `forkRemoteAccessRefusal()` in `packages/cli/src/fork/policy.ts` | the switch (a plain `false`) and the message, which points at `genixcode-cli pair` on the local network |
| `pair` handler (`packages/cli/src/commands/handlers/pair.ts`) | refuses `--remote` before upstream's consent prompt, so nothing is written |
| `ServiceConfig.set` (`packages/cli/src/services/service-config.ts`) | refuses `remote true` after upstream's own true/false check |
| `packages/cli/src/server-process.ts` | never starts the tunnel, even if a config already has remote on; it logs a warning instead |
| `forkPairingEnabled()` in `packages/gui-plugins/src/pairing/fork-policy.ts` | the desktop pairing page and its command aren't registered at all, because every desktop pairing turns the tunnel on first |

Turning remote *off* (`service set remote false`, `service unset remote`) still works, because that's
how you clean up a config that had it on. Local pairing is untouched: `genixcode-cli pair` without
`--remote` prints LAN and loopback links as before.

`packages/cli/test/fork-remote-access.test.ts` pins the refusal and the clean-up path, and upstream's
`pair --remote` test in `pair-remote-consent.test.ts` now expects the refusal instead of the consent
prompt.

The flag and the `remote` service key are still listed in `--help`. Taking them out would mean editing
upstream's command spec for no real gain, since the refusal says what to do instead.

### Upstream v2.4's other relays

v2.4 brought two more ways out through infrastructure we don't own, and they're refused for the same reason.

- **Machines** (the `machines` flag, off in releases but one `experimental.machines: true` away) link another
  computer to the server. Upstream prefers Iroh for that link and binds the server's endpoint on n0's public
  relays and address lookup, so a join string "works from any network". The fork never binds Iroh outside
  tests, and never loads its native binding. Upstream already copes with Iroh being unavailable: it logs once,
  join strings carry only the URLs the user gave, and machines connect over WebSockets to those. So machines on
  your own network, or behind a URL you run, still work.
- **Push notifications** to a paired phone go through a relay. Upstream accepts callbacks on Anomaly's own
  (`opencode-notify-relay.anomalyco.workers.dev` and `notify.dev.opencode.ai`) and posts every notification
  there. The payload is sealed for the phone, but the relay still learns when and how often the server has
  something to say. The fork accepts only relays the operator names in `OPENCODE_EXPERIMENTAL_PUSH_RELAYS`
  (upstream's own option for phone apps that run their own), and sends nothing to a phone already stored with a
  callback on Anomaly's.

| Where | What it does |
|---|---|
| `packages/util/src/fork/relays.ts` | the two switches: `publicIrohRelaysAllowed()` (a plain `false`) and `upstreamPushRelaysAllowed()` (off unless the test override is set) |
| `packages/core/src/machine/iroh.ts` | `Iroh.listen` fails before loading the binding unless it's the tests' offline loopback mode |
| `packages/core/src/push/list.ts` | the allowed relays drop upstream's defaults, and `targets()` leaves out any phone whose callback isn't on an allowed relay |
| `packages/util/src/fork/test-preload.ts` | sets `GENIXCODE_FORK_ALLOW_UPSTREAM_PUSH_RELAYS=1`, because upstream's push tests use Anomaly's relay URL as their fixture (they never reach it), the same way it turns the provider lock off |
| `packages/core/test/fork/relays.test.ts` | with the override cleared: both of Anomaly's relays refused, an operator relay accepted, a stored Anomaly callback left out of the send list, and `Iroh.listen` refusing without loading the binding |

## A session waits for MCP servers still connecting

A Location connects its MCP servers in the background, so one slow server doesn't hold up startup. That
used to mean a fresh Location's first step (the first request for a folder after the server starts, or
any `run --standalone`) went out before any remote server had connected. In the TUI you'd hardly
notice, since the tools turn up a moment later. An unattended `run --auto` did notice: the agent saw no
Atlassian tools, decided they didn't exist, and wrote a failure report instead of the one it was asked
for. Workspaces' scheduled tasks hit it after every pod restart.

The fork used to fix this itself, with an `Mcp.settled()` and a one-time wait in `McpTool.flush`.
Upstream then shipped the same idea (`awaitStartup()` on the MCP service, c811c0cb51, in v2.4): before
each step, `flush` in `packages/core/src/tool/mcp.ts` waits for every server still connecting, then
re-reads the catalog if it changed. So the fork's version went in the v2.1.4 → v2.4.4 port, and only
the bound is left. Upstream waits 2 seconds per
server, counted from when its attempt began, which a remote server on a cold pod doesn't make. The fork
waits 30, the same bound its own version had.

The window is counted from the attempt's start, so a step only ever waits out what's left of it, and a
server past its window (or one that has listed tools before) never holds anything up. A server slower
than 30 seconds still arrives the way it always did, through the debounced reload.

| What | Where |
|---|---|
| `STARTUP_GRACE_MS` | marked lines in `packages/core/src/mcp/index.ts` |
| Upstream's window test, moved to 30 seconds | marked line in `packages/core/test/mcp/config.test.ts` |

## Listing a folder's MCP tools

The workspace landing page shows, for each agent, which MCP tools it can reach. Upstream's MCP API
lists servers and their resources, but not their tools. So the fork adds
`GET /api/mcp/tool` (`mcp.tool.catalog`, `client.mcp.tool.catalog` in the SDK). It takes the usual
location query and answers with what the folder's connected servers offer, one entry per tool:
`server`, `name`, and optional `title`, `description`, `readOnly` and `destructive`. Input schemas
stay on the server. The title and the two hints come out of the tool's MCP annotations, which arrive
untyped, so each one is kept only when it has the expected type.

| What | Where |
|---|---|
| The endpoint | a marked block in `packages/protocol/src/groups/mcp.ts` |
| `Mcp.ToolInfo` | a marked block in `packages/schema/src/mcp.ts` |
| The handler, over `Mcp.Service.tools()` | marked lines in `packages/server/src/handlers/mcp.ts` |
| Client types | `packages/client` (generated; `bun run generate`) |
| Test | `packages/server/test/fork-mcp-tool-catalog.test.ts` |

It stays on its stable path on purpose, although AGENTS.md says a new endpoint starts under
`/api/experimental/`. Its caller, the landing page, lives outside this repository, so a move would break it
without warning; move it only in the same change as the landing page. `packages/server/test/fork-mcp-tool-catalog.test.ts`
pins it: a real local MCP server (core's stdio test fixture) shows up by name and title, with no input schema.

## Rebase workflow

1. Rebase against `upstream/dev`.
2. Resolve conflicts on shared files — look for `fork_change` markers to identify our changes.
3. Run `bun run script/check-fork-annotations.ts --base <upstream-ref>` to verify all fork changes are still annotated.
   On a release branch, `<upstream-ref>` is the release commit the fork sits on (e.g. `sync release
   versions for v2.0.21`), not `upstream/dev`: release commits aren't on `dev`, so the default base
   counts upstream's own release-branch changes as unannotated fork code.
4. Look for what upstream *added*, not just what conflicted. New copy, new endpoints and new outbound
   calls merge cleanly and still break the fork's guarantees; the v2.0.12 → v2.0.21 port found an
   unguarded `credential.create`, a model-level settings path around the key pins, and a `/connect`
   command that way.
5. Fork-owned files under `packages/util/src/fork/`, `packages/util/test/fork/` and
   `packages/core/src/fork/` should never conflict with upstream.

## Local builds

### The sealing pepper

Every build of the CLI and of the desktop app's embedded server needs the key-sealing pepper
(see [Mechanics](#mechanics)), which is deliberately **not** in the repository. It is read from a
file outside the working tree and baked into the binary; a build without it fails with a message
naming the path it looked in.

```bash
mkdir -p ~/.config/genix
printf %s "$GENIX_KEY_PEPPER" > ~/.config/genix/key-pepper
chmod 600 ~/.config/genix/key-pepper
```

| | |
|---|---|
| Default paths | `~/.config/genix/key-pepper` (`$XDG_CONFIG_HOME` is honoured), then `/etc/genix/key-pepper` — the same pair kilocode's build looked in |
| Path override | `GENIXCODE_FORK_KEY_PEPPER_FILE` — used by CI to point at a runner temp path; when set, it's the only file read |
| Value override | `GENIXCODE_FORK_KEY_PEPPER` — the pepper itself, no file; also the tests' override |
| Contents | the pepper and nothing else, one line; surrounding whitespace is trimmed |
| Resolution order | `packages/util/src/fork/pepper.ts`, pinned by `packages/util/test/fork/pepper.test.ts` |

The workflows materialise it from the `GENIX_KEY_PEPPER` repository secret before building. The
value is the one this fork has always shipped: it must not change, or every provisioned host needs
re-sealing.

The system-wide path is for a machine an administrator sets up to build or seal — a shared build
host, or the box that runs the Terraform plan that seals staff keys — so nobody's home directory has to
hold the pepper.

Running from source — `bun dev`, `bun test` — there is no build and so no `define`, and the same files
are read at runtime instead. A dev machine without a pepper file still runs: sealed key files simply
read as *no managed key*, and the normal interactive login flow applies. `key seal` refuses with a
one-line message and a non-zero exit, and `key status` says the run has no pepper rather than blaming
the blob. Neither prints a stack trace, because Terraform's external data source shows stderr to
whoever ran the plan.

`nix/opencode.nix` builds inside a sandbox with no access to `~/.config`, so a nix build needs
`GENIXCODE_FORK_KEY_PEPPER` (or a `GENIXCODE_FORK_KEY_PEPPER_FILE` path) threaded into the derivation. The
fork does not ship nix builds, and `check-nix.yml` only evaluates.

### Binaries

The CLI:

```bash
cd packages/cli
bun run script/build.ts --single --skip-install
```

Output goes to `packages/cli/dist/cli-<platform>-<arch>/bin/genixcode-cli`.

The desktop app, from `packages/desktop` (needs a desktop-capable machine — it runs Electron):

```bash
bun run build && bun run pack
```

`build` (`script/build.ts`) builds the bundled CLI from `packages/cli` when `packages/cli/dist` doesn't
already hold it, then compiles the renderer and main bundles; `pack` (`script/pack.ts`) runs
electron-builder. Artefacts land in `packages/desktop/dist/` (Linux ones are copied to `dist/desktop/`
at the repo root too) as `genixcode-desktop-<os>-<arch>.<ext>` — on Linux that is a `.deb` and nothing else
(see [Identity](#identity)). `<arch>` is the Debian architecture rather than
electron-builder's own name for it, so an x64 build is `genixcode-desktop-linux-amd64.deb`;
`fork-publish.yml` checks for that spelling when it verifies the release assets.
`OPENCODE_CHANNEL` selects `dev` (default), `beta` or `prod`,
which decides the application id, product name and icons. `bun dev:desktop` from the repo root runs
it unpackaged. CI builds the Linux `.deb` for every release — see [Publishing](#publishing).

## Publishing

Fork builds are published via `.github/workflows/fork-publish.yml`, which triggers on `v*` tags and
manual `workflow_dispatch`. It runs four jobs:

```mermaid
---
config:
  layout: elk
---
flowchart LR
  release["release<br/>create draft GitHub release"]
  cli["publish<br/>CLI binaries (+ npm, manual runs only)"]
  x64["desktop (x64)<br/>ubuntu-latest"]
  arm["desktop (arm64)<br/>ubuntu-24.04-arm"]
  assets["GitHub release assets"]
  finalise["finalise<br/>verify assets, undraft"]

  release --> cli
  release --> x64
  release --> arm
  cli --> assets
  x64 --> assets
  arm --> assets
  assets --> finalise
```

`release` works the version out from the tag (or the `workflow_dispatch` input) and creates the draft
release, because the two build jobs both attach their artefacts to it with `gh release upload` and
therefore need it to exist first.

`publish` builds every platform binary. Only a manual `workflow_dispatch` with "Skip npm publish"
unticked (it's ticked by default) goes on to npm: that run uses `packages/cli/script/fork-publish.ts`, which builds,
rewrites the platform package names from `@opencode/cli-*` to `genixcode-*`, assembles the `genixcode`
super-package (launcher stub + postinstall + optional dependencies, installing a `genixcode-cli`
command), and publishes the lot. A `v*` tag push runs plain `build.ts` instead and publishes nothing
to npm (the `inputs` context is empty on a push, so the workflow tests the event name, not just the
checkbox). Either way the release assets below get attached.

Neither `build.ts` nor `fork-publish.ts` puts anything on the release, which is easy to miss because
upstream's tooling looks like it does: `pack.ts` archives the same binaries, but `release.yml` uploads
them to the R2 bucket behind `opencode.ai/files` that feeds upstream's updater and install script —
infrastructure the fork does not own. So the `publish` job runs `packages/cli/script/fork-release-assets.ts` after
the build, which tars the linux targets, zips the darwin and windows ones, and attaches the lot to
the release as `genixcode-cli-<target>.tar.gz` / `.zip`, each holding a single `genixcode-cli`
executable. Those names are what the `finalise` job matches
on, so don't rename them casually.

`desktop` builds the Linux `.deb` for x64 and arm64, each on a runner of its own architecture, and
uploads it to the release. It is Linux-only: macOS needs signing and notarisation credentials and
Windows a signing certificate, neither of which the fork holds. Each architecture builds natively
because `electron.vite.config.ts` resolves the node-pty and watcher native modules for the *host*
architecture, so a cross-build would bundle the wrong ones. The job passes `OPENCODE_CHANNEL=prod`
rather than the CLI's `latest`, since `electron-builder.config.ts` falls back to `dev` for any value
it does not recognise and would otherwise produce a `genixcode-dev` package under the `.dev`
application id. The app still ships with no update feed (see [Desktop app](#desktop-app)) — the
`.deb` is installed and upgraded by hand or by whatever pushes it internally.

Requires an `NPM_TOKEN` secret with publish rights to the `genixcode` package name, and a
`GENIX_KEY_PEPPER` secret holding the key-sealing pepper — `.github/actions/fork-key-pepper` writes
it to a file outside the checkout before building, for the CLI and the desktop app alike, since
[the build fails without one](#the-sealing-pepper) and the desktop app embeds the same server.
So to cut a release with an npm publish, run the workflow by hand and untick "Skip npm publish". A tag
push, or a manual run with the box left ticked, builds and attaches release assets — `.deb` included —
without touching npm.

`finalise` is the reason the release starts as a draft: users never see a half-uploaded set of
assets. It checks both `.deb` architectures arrived by exact name and that at least one CLI archive
landed per OS family — matched on suffix rather than enumerated, so the check survives changes to
`build.ts`'s target list — then generates the release notes, prepends the install instructions, and
flips the draft off. It only runs if every upload job succeeded. When one leg fails the release stays
a draft with whatever did upload, which is the outcome you want: rerun the failed job and the release
publishes on the retry.

This workflow does not touch upstream's `release.yml`.
