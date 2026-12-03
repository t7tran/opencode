/** @jsxImportSource @opentui/solid */
// fork_change - new file
//
// Pins the sidebar "Getting started" card staying hidden while the managed key file supplies the
// Genix key: the provider is already connected and /connect is refused, so the card would point at
// a dead end. sidebar-footer.test.tsx covers the unmanaged copy.
// See FORK.md § TUI (the "Sidebar 'Getting started'" row) and § Managed API key file.
import { afterEach, beforeEach, expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import { testRender } from "@opentui/solid"
import type { Context } from "@opencode/plugin/tui/context"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { SidebarOnboarding } from "../../src/feature-plugins/sidebar/footer"

const ORIGINAL = {
  keyFile: process.env.GENIXCODE_FORK_KEY_FILE,
  lock: process.env.GENIXCODE_FORK_DISABLE_PROVIDER_LOCK,
}
let dir: string
let file: string

beforeEach(() => {
  // The shared test preload turns the lock off and hides any real key; both are read per call.
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fork-tui-sidebar-"))
  file = path.join(dir, "kilo.key")
  process.env.GENIXCODE_FORK_KEY_FILE = file
  process.env.GENIXCODE_FORK_DISABLE_PROVIDER_LOCK = ""
})

afterEach(() => {
  if (ORIGINAL.lock === undefined) delete process.env.GENIXCODE_FORK_DISABLE_PROVIDER_LOCK
  else process.env.GENIXCODE_FORK_DISABLE_PROVIDER_LOCK = ORIGINAL.lock
  if (ORIGINAL.keyFile === undefined) delete process.env.GENIXCODE_FORK_KEY_FILE
  else process.env.GENIXCODE_FORK_KEY_FILE = ORIGINAL.keyFile
  fs.rmSync(dir, { recursive: true, force: true })
})

// Same minimal plugin context as sidebar-footer.test.tsx: nothing connected and the card not
// dismissed, which is exactly the state that shows onboarding when the key is not managed.
function context() {
  const color = RGBA.fromInts(200, 200, 200)
  const location = { directory: "/workspace" }
  return {
    location,
    theme: { background: { raised: { high: color } }, text: { base: color, muted: color } },
    storage: { store: () => [{ dismissed: false }, () => Promise.resolve()] },
    keymap: { dispatch: () => {} },
    ui: { format: { path: (value: string) => value } },
    data: {
      session: { get: () => ({ location }) },
      location: {
        integration: { list: () => [] },
        provider: { list: () => [] },
        model: { list: () => [] },
        vcs: { info: () => undefined },
      },
    },
  } as unknown as Context
}

async function render() {
  const app = await testRender(
    () => (
      <box width={38}>
        <SidebarOnboarding context={context()} sessionID="session" />
      </box>
    ),
    { width: 38, height: 24 },
  )
  await app.renderOnce()
  return app
}

test("sidebar hides onboarding while the key is managed", async () => {
  fs.writeFileSync(file, "sk-fork-test-not-a-real-key\n")
  const app = await render()

  try {
    const frame = app.captureCharFrame()
    expect(frame).not.toContain("Getting started")
    expect(frame).not.toContain("/connect")
  } finally {
    app.renderer.destroy()
  }
})

// Control for the test above: the same context does show the card once the key file is gone, so the
// hidden card is the managed-key guard and not an empty fixture.
test("sidebar shows onboarding for the same state when no key is managed", async () => {
  const app = await render()

  try {
    expect(app.captureCharFrame()).toContain("Getting started")
  } finally {
    app.renderer.destroy()
  }
})

// A blank key file is not a managed key, so it must not hide the way to connect.
test("sidebar shows onboarding when the key file is blank", async () => {
  fs.writeFileSync(file, "  \n")
  const app = await render()

  try {
    expect(app.captureCharFrame()).toContain("Getting started")
  } finally {
    app.renderer.destroy()
  }
})
