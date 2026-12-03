// fork_change - new file
//
// `GET /api/mcp/tool` (`mcp.tool.catalog`) is the fork's own endpoint: the Genix workspace landing page lists each
// connected server's tools from it, by name and description only, with no input schemas. See FORK.md § Listing a
// folder's MCP tools.
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { serveRoutes } from "./fixture/routes"

const fixture = path.join(import.meta.dir, "../../core/test/mcp/fixture/stdio.ts")

it.live("lists connected MCP servers' tools without their input schemas", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("genixcode-mcp-catalog-")))
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "genixcode.json"),
        JSON.stringify({
          mcp: {
            servers: {
              fixture: {
                type: "local",
                command: [process.execPath, fixture],
                environment: { MCP_FIXTURE: JSON.stringify({ era: "modern" }) },
              },
            },
          },
        }),
      ),
    )
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const url = new URL("/api/mcp/tool", "http://genixcode.local")
    url.searchParams.set("location[directory]", tmp.path)
    const list = Effect.promise(async () => {
      const response = await server.fetch(url)
      expect(response.status).toBe(200)
      const body: unknown = await response.json()
      if (!isRecord(body) || !Array.isArray(body["data"])) throw new Error("Expected a tool list response")
      return body["data"].filter(isRecord)
    })

    // The server connects in the background, so a client waits for its tools, as any client of this API does.
    const deadline = Date.now() + 10_000
    let tools = yield* list
    while (!tools.some((tool) => tool["name"] === "echo") && Date.now() < deadline) {
      yield* Effect.sleep("50 millis")
      tools = yield* list
    }

    expect(tools.find((tool) => tool["name"] === "echo")).toEqual({ server: "fixture", name: "echo", title: "Echo" })
    expect(tools.every((tool) => tool["server"] === "fixture" && !("inputSchema" in tool))).toBe(true)
  }),
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
