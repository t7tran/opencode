#!/usr/bin/env bun
import { $ } from "bun"
import { exists } from "node:fs/promises"
import path from "node:path"
import { copyBuiltCliToResources, getCurrentCli, resolveChannel } from "./utils" // fork_change - the download helper is gone
import { verifyBundles } from "./verify-bundles"

// Prepares resources/ (icons, metainfo, the bundled CLI) for OPENCODE_CHANNEL and builds the app into out/.
// The CLI comes from ../cli/dist when it holds the target; otherwise it is built there first. // fork_change
// Every channel does the same and nothing is downloaded; see the block below. // fork_change
const dir = path.resolve(import.meta.dir, "..")

const cli = path.resolve(dir, "../cli/dist")

const channel = resolveChannel()

process.chdir(dir)

await $`bun ./script/copy-icons.ts ${channel}`

await $`bun ./script/copy-metainfo.ts ${channel}`

const built = await exists(path.join(cli, getCurrentCli().package.replace("@opencode/", "")))

// fork_change start - upstream downloads the published dev or beta CLI when ../cli/dist has no build for
// the target, and only prod insists on a local one. This fork never downloads: the published binary carries
// neither the provider lock nor the managed key file, so bundling it would put an unlocked agent inside a
// locked build. Every channel bundles a CLI built from packages/cli in this tree instead, built here for the
// target when there is none yet. The CLI build needs the key-sealing pepper and fails loudly without it.
// See ./utils.ts and FORK.md § Desktop app.
if (!built) {
  // getCurrentCli() names the package ("@opencode/cli-linux-x64-baseline"); the CLI build takes the target
  // without the prefix ("linux-x64-baseline") through OPENCODE_TARGET.
  const target = getCurrentCli().package.replace("@opencode/cli-", "")
  console.log(`building the ${target} CLI for the desktop bundle`)
  await $`bun run script/build.ts --skip-install`.cwd(path.resolve(dir, "../cli")).env({ ...process.env, OPENCODE_TARGET: target })
}

await copyBuiltCliToResources(cli)
// fork_change end

await $`bunx electron-vite build`

await verifyBundles(path.join(dir, "out"))
