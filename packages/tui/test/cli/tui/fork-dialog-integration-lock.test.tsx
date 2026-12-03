/** @jsxImportSource @opentui/solid */
// fork_change - new file
//
// Pins the TUI connect-dialog refusal while the managed key file supplies the Genix key: picking or
// auto-connecting a provider integration shows "API key is embedded." and closes the dialog without a
// connect request, while an MCP server's `mcp_<16 hex>` integration still goes on to sign in.
// See FORK.md § Managed API key file (the "TUI connect-dialog refusal" row).
import { InputRenderable, TextareaRenderable } from "@opentui/core"
import { testRender } from "@opentui/solid"
import { afterEach, beforeEach, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { onMount } from "solid-js"
import { DialogIntegration } from "../../../src/component/dialog-integration"
import { ConfigProvider } from "../../../src/config"
import { ClientProvider } from "../../../src/context/client"
import { DataProvider, useData } from "../../../src/context/data"
import { Keymap } from "../../../src/context/keymap"
import { LocationProvider } from "../../../src/context/location"
import { ThemeProvider } from "../../../src/context/theme"
import { DialogProvider, useDialog } from "../../../src/ui/dialog"
import { Toast, ToastProvider, useToast } from "../../../src/ui/toast"
import { emptyThemeSource } from "../../fixture/fixture"
import { createApi, createFetch, json } from "../../fixture/tui-client"
import { TestTuiContexts } from "../../fixture/tui-environment"
import { createTuiResolvedConfig } from "../../fixture/tui-runtime"

const REFUSAL = "API key is embedded."
const MCP_ID = "mcp_0123456789abcdef"

const genix = { id: "genix", name: "Genix", methods: [{ type: "key", label: "API key" }], connections: [] }
const openai = { id: "openai", name: "OpenAI", methods: [{ type: "key", label: "API key" }], connections: [] }
const mcp = {
  id: MCP_ID,
  name: "Linear",
  methods: [{ type: "oauth", id: "mcp", label: "Linear" }],
  connections: [],
  metadata: { source: "mcp" },
}

const ORIGINAL = {
  keyFile: process.env.GENIXCODE_FORK_KEY_FILE,
  lock: process.env.GENIXCODE_FORK_DISABLE_PROVIDER_LOCK,
}
let dir: string

beforeEach(() => {
  // The shared test preload turns the lock off and hides any real key; these tests need both on,
  // with a throwaway key in a temp file. Both are read on every call, so toggling here is enough.
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fork-tui-connect-"))
  const file = path.join(dir, "kilo.key")
  fs.writeFileSync(file, "sk-fork-test-not-a-real-key\n")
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

test("auto-connecting the locked provider is refused while its key is managed", async () => {
  await using fixture = await renderDialog({ integrations: [genix], integrationID: "genix", autoConnect: true })
  await fixture.app.waitForFrame((frame) => frame.includes(REFUSAL))

  expect(fixture.toast()?.message).toBe(REFUSAL)
  expect(fixture.dialogs()).toBe(0)
  expect(fixture.requests).toEqual([])
})

test("selecting a provider from the connect menu is refused while the key is managed", async () => {
  await using fixture = await renderDialog({ integrations: [genix, openai] })
  await fixture.app.waitForFrame(
    (frame) =>
      frame.includes("Connect an integration") &&
      fixture.app.renderer.currentFocusedRenderable instanceof InputRenderable,
  )

  fixture.app.mockInput.pressEnter()
  await fixture.app.waitForFrame((frame) => frame.includes(REFUSAL) && !frame.includes("Connect an integration"))

  expect(fixture.toast()?.message).toBe(REFUSAL)
  expect(fixture.dialogs()).toBe(0)
  expect(fixture.requests).toEqual([])
})

test("an MCP server still signs in while the key is managed", async () => {
  await using fixture = await renderDialog({ integrations: [mcp], integrationID: MCP_ID, autoConnect: true })
  await fixture.app.waitForFrame((frame) => frame.includes("Authorize Linear in your browser."))

  expect(fixture.requests).toContainEqual({ method: "POST", path: `/api/integration/${MCP_ID}/connect/oauth` })
  expect(fixture.toast()).toBeNull()
  expect(fixture.dialogs()).toBe(1)
})

// The refusal is conditional on the key file, not a blanket block: with no key the dialog goes on to
// the key prompt as upstream's does.
test("without a managed key the locked provider goes on to its key prompt", async () => {
  fs.rmSync(path.join(dir, "kilo.key"))
  await using fixture = await renderDialog({ integrations: [genix], integrationID: "genix", autoConnect: true })
  await fixture.app.waitFor(() => fixture.dialogs() === 1 && fixture.app.renderer.currentFocusedEditor instanceof TextareaRenderable)

  expect(fixture.toast()).toBeNull()
  expect(fixture.app.captureCharFrame()).not.toContain(REFUSAL)
})

async function renderDialog(input: { integrations: unknown[]; integrationID?: string; autoConnect?: boolean }) {
  const requests: Array<{ method: string; path: string }> = []
  const calls = createFetch(async (url, request) => {
    const directory = decodeURIComponent(request.headers.get("x-opencode-directory") ?? process.cwd())
    const location = { directory, project: { id: "proj_test", directory, canonical: directory } }
    if (url.pathname === "/api/integration") return json({ location, data: input.integrations })
    if (!url.pathname.startsWith("/api/integration/")) return undefined
    if (request.method !== "GET") requests.push({ method: request.method, path: url.pathname })
    if (request.method === "POST" && url.pathname === `/api/integration/${MCP_ID}/connect/oauth`)
      return json({
        location,
        data: {
          attemptID: "att_test",
          url: "https://linear.example.com/oauth/authorize?response_type=code",
          instructions: "Authorize Linear in your browser. This window will close automatically.",
          mode: "auto",
          time: { created: Date.now(), expires: Date.now() + 60_000 },
        },
      })
    if (request.method === "DELETE") return new Response(null, { status: 204 })
    return json({ location, data: { status: "pending" } })
  })

  const handles: { toast?: ReturnType<typeof useToast>; dialog?: ReturnType<typeof useDialog> } = {}

  function Probe() {
    const data = useData()
    const dialog = useDialog()
    handles.toast = useToast()
    handles.dialog = dialog
    onMount(() => {
      void data.location.integration
        .sync()
        .then(() =>
          dialog.replace(() => (
            <DialogIntegration integrationID={input.integrationID} autoConnect={input.autoConnect} />
          )),
        )
    })
    return null
  }

  const app = await testRender(
    () => (
      <TestTuiContexts>
        <ConfigProvider config={createTuiResolvedConfig()}>
          <Keymap.Provider>
            <ToastProvider>
              <ClientProvider api={createApi(calls.fetch)}>
                <DataProvider directory={process.cwd()}>
                  <LocationProvider>
                    <ThemeProvider mode="dark" source={emptyThemeSource}>
                      <DialogProvider>
                        <Probe />
                      </DialogProvider>
                      <Toast />
                    </ThemeProvider>
                  </LocationProvider>
                </DataProvider>
              </ClientProvider>
            </ToastProvider>
          </Keymap.Provider>
        </ConfigProvider>
      </TestTuiContexts>
    ),
    { width: 100, height: 30, kittyKeyboard: true },
  )
  app.renderer.start()

  return {
    app,
    requests,
    toast: () => handles.toast?.currentToast ?? null,
    dialogs: () => handles.dialog?.stack.length ?? 0,
    [Symbol.asyncDispose]: async () => app.renderer.destroy(),
  }
}
