// fork_change - new file
//
// The name an MCP client gives in `initialize`. Atlassian's Rovo MCP shows it
// as the actor on comments and edits ("OpenCode with <user>" in its digests),
// so it has to be the fork's. The server passes the name in through
// `Mcp.configured` (packages/server/src/routes.ts); this pins the fallback in
// packages/core/src/mcp/client.ts, so a rebase that takes upstream's
// client.ts wholesale shows up here.

import { expect, test } from "bun:test"
import { Effect, Result } from "effect"
import { FetchHttpClient } from "effect/http"
import { ConfigMCP } from "@opencode/schema/config/mcp"
import { McpClient } from "@opencode/core/mcp/client"
import { McpTarget } from "@opencode/core/mcp/target"
import { PRODUCT_NAME } from "@opencode/util/fork/brand"
import { hostEnvironmentLayer } from "../fixture/environment"

test("a remote MCP server is told the client is GenixCode", async () => {
  const bodies: unknown[] = []
  // Nothing is reached: every request is recorded and refused, so connect fails
  // after the handshake starts and the test reads what it carried.
  const recording = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (typeof init?.body === "string") bodies.push(JSON.parse(init.body))
    return new Response("refused in test", { status: 500 })
  }) as typeof fetch
  await Effect.runPromiseExit(
    Effect.scoped(
      McpClient.connect({
        server: "server",
        target: Result.getOrThrow(
          McpTarget.remote(
            "server",
            new ConfigMCP.Remote({ type: "remote", url: "https://mcp.example.com/mcp", oauth: false }),
          ),
        ),
        directory: process.cwd(),
      }).pipe(Effect.provide(hostEnvironmentLayer), Effect.provideService(FetchHttpClient.Fetch, recording)),
    ),
  )
  expect(bodies).toContainEqual(
    expect.objectContaining({
      method: "initialize",
      params: expect.objectContaining({ clientInfo: expect.objectContaining({ name: PRODUCT_NAME }) }),
    }),
  )
  expect(PRODUCT_NAME).toBe("GenixCode")
})
