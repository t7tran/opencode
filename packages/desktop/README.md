# GenixCode Desktop

<!-- fork_change - Genix branding and build notes; see ../../FORK.md § Desktop app -->

The GenixCode desktop app, built with Electron. It bundles a CLI built from
`packages/cli` and runs it as its server, so the provider lock and the managed key
file apply here exactly as they do to the CLI.

## Development

```bash
bun install
bun dev
```

## Build

`bun run build` prepares `resources/` (icons, metainfo and the bundled CLI) and builds the app into `out/`.
`bun run pack` then packages it, unsigned, into `dist/desktop/` at the repository root: a `.app` tarball on macOS,
the unpacked app on Windows, and a `.deb` on Linux (this fork drops upstream's AppImage and rpm). The release workflow signs and notarizes afterwards.

```bash
bun run build && bun run pack
```

Both read the same environment as every other release package:

| Variable           | Meaning                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `OPENCODE_CHANNEL` | `dev` (default), `beta`, or `latest`/`prod`. Picks the app identity, icons and bundled CLI.                     |
| `OPENCODE_VERSION` | Version stamped into the app and its packages.                                                                  |
| `OPENCODE_TARGET`  | `darwin-arm64`, `darwin-x64`, `windows-arm64`, `windows-x64`, `linux-x64`, `linux-arm64`. Defaults to the host. |

The CLI is placed outside `app.asar` in the application's resources directory, and packaging fails if it is missing.

<!-- fork_change start - upstream downloads a published CLI when packages/cli/dist has none for the target -->

`bun run build` uses `packages/cli/dist` when that holds the target's CLI, and otherwise builds one there from
`packages/cli` for the target. That's the same on every channel: nothing is ever downloaded.

<!-- fork_change end -->

`bun dev` is separate from packaging: it uses local renderer/server mode, the dev app identity, and the CLI source.
Upstream's `bun dev --download-server <version>` is rejected here, since this fork never runs a published CLI.

## Beta channel

This fork doesn't publish a beta. `OPENCODE_CHANNEL=beta` still builds a GenixCode Beta locally
(`com.genixventures.genixcode.beta`), but the only published desktop build is the `prod` Linux `.deb` that
`.github/workflows/fork-publish.yml` attaches to each `v*` release. There's no update feed, so installed builds don't
update themselves. See FORK.md § Publishing.

## Startup benchmark

`perf/startup.bench.ts` times a launch with [strobe](https://github.com/anomalyco/strobe), from process spawn to what a
person waits for, in pairs of launches of two builds with an interval per case. Every launch runs in a private home
(its own `%APPDATA%`, XDG folders, database, config and service registration, the developer's `OPENCODE_*`, `OTEL_*`
and `SENTRY_*` environment removed), so it never touches the developer's app, profile or live service.

| Case                            | Launch                                                                              | Ends on      |
| ------------------------------- | ----------------------------------------------------------------------------------- | ------------ |
| launch to Home                  | Profile kept from earlier launches; the service already runs, from the bundled CLI. | Home         |
| launch to a restored tab        | Profile kept; the first launch's onboarding draft is restored.                      | The composer |
| launch to Home, service stopped | Profile kept; the desktop spawns its service.                                       | Home         |
| first launch                    | No profile or GPU shader caches: right after an install, onboarding opens a draft.  | The composer |
| dev start to Home               | `bun dev:desktop` with Vite's caches and `out` deleted.                             | Home         |

```bash
# A returning user's launches of two packaged builds (pack each with OPENCODE_CHANNEL=beta or prod), or two installed
# channels.
strobe bench perf/startup.bench.ts --target desktop --base exe:<old>/OpenCode.exe --head exe:<new>/OpenCode.exe
strobe bench perf/startup.bench.ts --target desktop --base app:opencode --head app:opencode-beta

# The first launch after an install.
strobe bench perf/startup.bench.ts --target install --base app:opencode --head app:opencode-beta

# The dev loop's cold start, dev against this checkout.
strobe bench perf/startup.bench.ts --target dev --base origin/dev --head .
```

strobe runs on Windows, macOS and Linux. Windows measures the most; on macOS a packaged launch needs a build whose bundle
id this account has never run (`packages/app/perf/README.md` lists what each OS gives).

Besides `launch.ready`, each launch reports its milestones as `launch.<name>` in ms since spawn: the main process's own
marks from its log (`entry`, `electron`, `window`, `served`, `bundle`, `logging`, `storage`, `init`, `layers`,
`visible`, `service.starting`, `service.ready`; `src/main/lifecycle/marks.ts`), or each step of the dev command's
output. `launch.painted` and `launch.settled` are when the window's pixels first and last changed, `cpu.work` is the CPU
every process used until ready, and `launch.node.*` is Node's bootstrap timing in builds that accept `--inspect`. The
first launch of each build is discarded, because a new binary pays the antivirus scan. The packaged
returning-user cases keep the GPU shader caches their build compiled in earlier launches, as a person's machine has
them; `first launch` starts each launch without them. `--why always` adds a profiled
launch per build: the main process and the renderer, both from their first statement.

A packaged beta or prod build registers itself as the `opencode://` handler when it starts, even from the bench; the
installed app takes the registration back on its next launch. Those channels run with `HTTPS_PROXY` pointed at a
closed port (`--offline` forces it for dev) so the updater's first check fails fast instead of reaching GitHub.
<!-- fork_change start -->

`OPENCODE_CHANNEL` selects `dev` (default), `beta` or `prod`, which decides the application id, product name and
icons. There is no auto-update feed: builds are distributed internally, and Linux builds emit a `.deb` only.

This fork never bundles a *published* CLI. `script/build.ts` builds one from `packages/cli` in this tree (or
copies the one already in `packages/cli/dist`), because the published `@opencode/cli-<platform>` packages carry
neither the provider lock nor the managed key file. `downloadCliToResources()` is gone; see `script/utils.ts` and
FORK.md § Desktop app. The build also needs the key-sealing pepper — see FORK.md § The sealing pepper.

<!-- fork_change end -->
