import { expect, test } from "bun:test"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { forkTipsEnabled } from "./policy"

// Upstream v2.4's tip toasts link to upstream's own browser extension and to Anomaly's Hex, under copy the
// dictionary seam rebrands to GenixCode. See forkTipsEnabled() and FORK.md § What no longer reaches upstream.

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..")

test("tip toasts are off", () => {
  expect(forkTipsEnabled()).toBe(false)
})

// A rebase that takes upstream's shell wholesale would start them again.
test("the shell only starts them behind the fork's switch", async () => {
  const source = await Bun.file(resolve(app, "src/shell/shell.tsx")).text()
  expect(source).toContain("if (forkTipsEnabled()) createTipToasts()")
  expect(source).not.toMatch(/^\s*createTipToasts\(\)/m)
})
