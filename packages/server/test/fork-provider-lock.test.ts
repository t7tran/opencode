// fork_change - new file
//
// Pins the server-side half of the provider lock (FORK.md § Provider lock, § Managed API key file): the connect
// handlers and `credential.create` refuse any integration but Genix, Genix's own refuses connect, create, remove and
// activate while a key is managed, and MCP servers' `mcp_<16 hex>` integrations are never refused.
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { withEnv } from "../../core/test/fixture/env"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { serveRoutes } from "./fixture/routes"

const LOCKED = 'Provider "anthropic" is not allowed. This build is locked to the Genix provider; see FORK.md.'
const MANAGED = "This build's API key is embedded and cannot be changed."
const MCP = "mcp_0123456789abcdef"

// Every connect route the lock guards, with a payload that passes schema validation.
const connects = [
  ["connect/key", { key: "sk-test" }],
  ["connect/external", { methodID: "external" }],
  ["connect/oauth", { methodID: "oauth" }],
  ["connect/command", { methodID: "command" }],
] as const

it.live("refuses connects and credential changes the provider lock forbids", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("genixcode-provider-lock-")
    const keyFile = path.join(tmp.path, "kilo.key")
    // The preload switches the lock off and hides any real key file; this test needs the lock on and a key file of
    // its own. Both are read per call, so the env only has to hold while the server runs.
    yield* withEnv({ GENIXCODE_FORK_DISABLE_PROVIDER_LOCK: undefined, GENIXCODE_FORK_KEY_FILE: keyFile }, () =>
      Effect.scoped(
        Effect.gen(function* () {
          // `config.directory` is also the global config Location the credential handler resolves, so the request
          // Location and the credential handler share one set of plugins.
          const server = yield* serveRoutes({
            database: { path: ":memory:" },
            config: { directory: tmp.path, project: false },
            fs: { filewatcher: false },
            models: { fetch: false },
          })
          // Load plugins before a key exists: with a managed key the lock plugin asks the real gateway for its models.
          yield* server.pluginsLoaded(tmp.path)
          const request = (method: "GET" | "POST" | "DELETE", route: string, body?: unknown) =>
            Effect.promise(async () => {
              const url = new URL(route, "http://genixcode.local")
              url.searchParams.set("location[directory]", tmp.path)
              const response = await server.fetch(url, {
                method,
                headers: body === undefined ? undefined : { "content-type": "application/json" },
                body: body === undefined ? undefined : JSON.stringify(body),
              })
              const text = await response.text()
              const parsed: unknown = text ? JSON.parse(text) : undefined
              return { status: response.status, body: isRecord(parsed) ? parsed : {} }
            })
          const createCredential = (integrationID: string) =>
            request("POST", "/api/credential", { integrationID, value: { type: "key", key: "sk-test" } })
          const refused = (message: string) => ({
            _tag: "InvalidRequestError",
            kind: "integration_authorization",
            message,
          })

          // No managed key: only non-locked providers are refused.
          for (const [route, payload] of connects) {
            const response = yield* request("POST", `/api/integration/anthropic/${route}`, payload)
            expect({ route, status: response.status }).toEqual({ route, status: 400 })
            expect(response.body).toMatchObject(refused(LOCKED))
            // MCP servers are not providers; whatever else fails, the lock does not.
            expect((yield* request("POST", `/api/integration/${MCP}/${route}`, payload)).body["message"]).not.toBe(
              lockedMessage(MCP),
            )
            const genix = yield* request("POST", `/api/integration/genix/${route}`, payload)
            expect(genix.body["message"]).not.toBe(lockedMessage("genix"))
            expect(genix.body["message"]).not.toBe(MANAGED)
          }
          const anthropic = yield* createCredential("anthropic")
          expect(anthropic.status).toBe(400)
          expect(anthropic.body).toMatchObject(refused(LOCKED))
          const genixCredential = yield* createCredential("genix")
          expect(genixCredential.status).toBe(200)
          const mcpCredential = yield* createCredential(MCP)
          expect(mcpCredential.status).toBe(200)
          const genixID = credentialID(genixCredential.body)
          const mcpID = credentialID(mcpCredential.body)

          // A managed key: Genix's own credential is the key file's, so every change to it is refused.
          yield* Effect.promise(() => fs.writeFile(keyFile, "sk-genix-test-managed-key\n"))
          for (const [route, payload] of connects) {
            const response = yield* request("POST", `/api/integration/genix/${route}`, payload)
            expect({ route, status: response.status }).toEqual({ route, status: 400 })
            expect(response.body).toMatchObject(refused(MANAGED))
            expect((yield* request("POST", `/api/integration/${MCP}/${route}`, payload)).body["message"]).not.toBe(
              MANAGED,
            )
          }
          const genixAgain = yield* createCredential("genix")
          expect(genixAgain.status).toBe(400)
          expect(genixAgain.body).toMatchObject(refused(MANAGED))
          const activate = yield* request("POST", `/api/credential/${genixID}/activate`)
          expect(activate.status).toBe(400)
          expect(activate.body).toMatchObject(refused(MANAGED))
          const remove = yield* request("DELETE", `/api/credential/${genixID}`)
          expect(remove.status).toBe(400)
          expect(remove.body).toMatchObject(refused(MANAGED))
          // An unknown credential is refused rather than guessed at.
          expect((yield* request("DELETE", "/api/credential/missing")).body).toMatchObject(refused(MANAGED))
          // Switching accounts on, or logging out of, an MCP server stays the user's call.
          expect((yield* request("POST", `/api/credential/${mcpID}/activate`)).status).toBe(204)
          expect((yield* request("DELETE", `/api/credential/${mcpID}`)).status).toBe(204)
          expect(credentialIDs((yield* request("GET", "/api/credential")).body)).toEqual([genixID])

          // Deleting the key file hands the credential back to the user.
          yield* Effect.promise(() => fs.rm(keyFile))
          expect((yield* request("DELETE", `/api/credential/${genixID}`)).status).toBe(204)
          expect(credentialIDs((yield* request("GET", "/api/credential")).body)).toEqual([])
        }),
      ),
    )
  }),
)

function lockedMessage(integrationID: string) {
  return LOCKED.replace("anthropic", integrationID)
}

function credentialID(body: Record<string, unknown>) {
  const data = body["data"]
  if (!isRecord(data) || typeof data["id"] !== "string") throw new Error("Expected a credential response")
  return data["id"]
}

function credentialIDs(body: Record<string, unknown>) {
  const data = body["data"]
  if (!Array.isArray(data)) throw new Error("Expected a credential list response")
  return data.flatMap((item) => (isRecord(item) && typeof item["id"] === "string" ? [item["id"]] : []))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
