import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CLI_NAME, CLI_PACKAGE_NAME, HOME_CONFIG_DIRNAME } from "@opencode/util/fork/brand"
import { discoverScript } from "./remote-cli"
import { wslCliInstallCommand } from "./runtime"

// Upstream installs WSL's CLI with its own `install` script piped into bash, which puts the public OpenCode CLI in
// the distro: a build with neither the provider lock nor the managed key file. This fork installs its own npm package
// instead (see ./remote-cli.ts), so what is worth pinning is that the generated command installs the fork's package
// and verifies the fork's binary, so a rebase cannot quietly restore upstream's installer.
test("installs through the fork's npm package, never upstream's install script", () => {
  const command = wslCliInstallCommand({ version: "0.0.0-dev-16365", binary: `C:\\local build's\\${CLI_NAME}` })

  expect(command).toContain(`install -g --prefix "$HOME/${HOME_CONFIG_DIRNAME}"`)
  expect(command).toContain(`${CLI_PACKAGE_NAME}@0.0.0-dev-16365`)
  expect(command).not.toContain("opencode.ai")
  expect(command).not.toContain("githubusercontent.com")
  expect(command).not.toContain("anomalyco")
})

test("looks for the fork's binary in the fork's install directory", () => {
  const script = discoverScript()

  expect(script).toContain(`$HOME/${HOME_CONFIG_DIRNAME}/bin/${CLI_NAME}`)
  expect(script).not.toContain(".opencode/bin/opencode")
})

// npm's global prefix puts executables in <prefix>/bin, so the install and the lookup meet only if the prefix is the
// directory discoverScript() searches. They used to differ (a plain global install, a ~/.genixcode lookup), and every
// install from the desktop then failed its own version check.
test("installs the CLI where discovery looks for it", () => {
  const command = wslCliInstallCommand({ version: "1.2.3" })
  const installed = `$HOME/${HOME_CONFIG_DIRNAME}/bin/${CLI_NAME}`

  expect(command).toContain(`--prefix "$HOME/${HOME_CONFIG_DIRNAME}"`)
  expect(command).toContain(`"${installed}" --version`)
  expect(discoverScript()).toContain(`[ -x "${installed}" ]`)
})

// Only installing needs npm, so the probe keeps upstream's curl check and the script refuses instead.
// The script runs inside a Linux distro, so it is exercised with a POSIX shell, which Windows runners lack.
test.skipIf(process.platform === "win32")("refuses to install without a Linux npm in the distro", async () => {
  const run = (path: string) =>
    Bun.spawnSync(["/bin/sh", "-c", wslCliInstallCommand({ version: "1.2.3" })], { env: { PATH: path, HOME: "/nonexistent" } })

  const dir = await mkdtemp(join(tmpdir(), "wsl-npm-"))

  try {
    const missing = run(dir)
    expect(missing.exitCode).toBe(1)
    expect(missing.stderr.toString()).toContain(`Installing ${CLI_NAME} needs npm`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
