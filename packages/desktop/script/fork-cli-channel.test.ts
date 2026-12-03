// fork_change - new file
//
// Pins the build half of the bundled CLI's channel story: copyBuiltCliToResources writes
// `genixcode-cli.channel` beside the binary, where desktop-cli.ts and sidecar-probe.ts read it, so a
// `prod` bundle names `service-prod.json` (its plain-semver version alone names `service.json`: the
// 120-second splash hang), and a manifest with a missing or empty channel fails the build.
// See FORK.md § The background service registration and § Desktop app (bundled CLI row).
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { CLI_NAME } from "@opencode/util/fork/brand"
import { registrationFilename } from "@opencode/util/fork/service-registration"
import { copyBuiltCliToResources, getCurrentCli } from "./utils"

const originalTarget = process.env.OPENCODE_TARGET

let root: string

let dest: string

beforeEach(async () => {
  // A fixed target keeps the package directory and binary name the same on every host.
  process.env.OPENCODE_TARGET = "linux-x64"
  root = await mkdtemp(path.join(os.tmpdir(), "fork-cli-channel-"))
  await mkdir(path.join(root, "resources"))
  dest = path.join(root, "resources", CLI_NAME)
})

afterEach(async () => {
  if (originalTarget === undefined) delete process.env.OPENCODE_TARGET
  else process.env.OPENCODE_TARGET = originalTarget
  await rm(root, { recursive: true, force: true })
})

// The runtime readers look for exactly this name beside the bundled binary, so the writer is held to
// the literal rather than to its own channelFile() helper.
function shippedChannelFile() {
  return path.join(path.dirname(dest), `${CLI_NAME}.channel`)
}

// Lays out what packages/cli/script/build.ts leaves in its dist folder: <package>/bin/<binary> and a
// package.json carrying the version and `opencodeChannel`.
async function builtCli(manifest: { version: string; opencodeChannel?: string }) {
  const pkg = path.join(root, "dist", getCurrentCli().package.replace("@opencode/", ""))

  await mkdir(path.join(pkg, "bin"), { recursive: true })
  await writeFile(path.join(pkg, "bin", CLI_NAME), "#!/bin/sh\n")
  await writeFile(path.join(pkg, "package.json"), JSON.stringify(manifest))

  return path.join(root, "dist")
}

// prepareCli runs `codesign` on macOS, which a placeholder binary cannot satisfy. CI runs this
// suite on Linux and Windows, where only the copy and the two sidecar files happen.
describe.skipIf(process.platform === "darwin")("copyBuiltCliToResources", () => {
  test.each([
    { version: "2.4.4", channel: "prod", registration: "service-prod.json" },
    { version: "0.0.0-beta-412", channel: "beta", registration: "service.json" },
    {
      version: "0.0.0-upgrade-v2.4.4-202612030000",
      channel: "upgrade-v2.4.4",
      registration: "service-upgrade-v2.4.4.json",
    },
  ])("a $channel build ships its channel, naming $registration", async ({ version, channel, registration }) => {
    await copyBuiltCliToResources(await builtCli({ version, opencodeChannel: channel }), dest)

    const shipped = await readFile(shippedChannelFile(), "utf8")
    expect(shipped).toBe(channel)
    expect(registrationFilename(shipped)).toBe(registration)
  })

  test.each([
    { name: "a missing channel", manifest: { version: "2.4.4" } },
    { name: "an empty channel", manifest: { version: "2.4.4", opencodeChannel: "" } },
  ])("$name fails the build instead of shipping no channel file", async ({ manifest }) => {
    const dist = await builtCli(manifest)

    await expect(copyBuiltCliToResources(dist, dest)).rejects.toThrow("has no channel")
    expect(existsSync(shippedChannelFile())).toBe(false)
  })
})
