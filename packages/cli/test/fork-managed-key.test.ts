// fork_change - new file
//
// Pins the CLI half of the managed API key file (FORK.md § Managed API key file, § Sealed key files): `auth login`
// and `auth logout` refuse Genix while a key is managed but leave MCP servers' accounts alone, and `key seal` /
// `key status` round-trip a key under a test pepper without printing it. The CLI runs as a child with the lock on
// and a temp key file; the pepper comes from GENIXCODE_FORK_KEY_PEPPER, so no real pepper file is ever read.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { OPENCODE_VERSION } from "../src/version"
import { isolatedEnv } from "./fixture/environment"

const MCP = "mcp_0123456789abcdef"
const KEY = "sk-genix-test-managed-key"

let root: string

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "genixcode-fork-managed-key-"))
  await fs.writeFile(path.join(root, "plain.key"), KEY + "\n")
})

afterAll(() => fs.rm(root, { recursive: true, force: true }))

describe("auth while a key is managed", () => {
  test("login and logout refuse Genix and still serve an MCP server's account", async () => {
    const requests: string[] = []
    using server = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        requests.push(`${request.method} ${url.pathname}`)
        if (url.pathname === "/api/info")
          return Response.json({ version: OPENCODE_VERSION, pid: process.pid, urls: [], paths: { tmp: root } })
        if (url.pathname === "/api/model/default") return Response.json(located(null))
        if (url.pathname === "/api/integration")
          return Response.json(
            located([
              integration("genix", "Genix", "cred_genix"),
              { ...integration(MCP, "Wiki", "cred_mcp"), metadata: { source: "mcp" } },
            ]),
          )
        if (url.pathname === `/api/integration/${MCP}/connect/command` && request.method === "POST")
          return Response.json(located({ attemptID: "con_test", time: { created: 1, expires: 2 } }))
        if (url.pathname === `/api/integration/${MCP}/connect/command/con_test` && request.method === "GET")
          return Response.json(located({ status: "complete", time: { created: 1, expires: 2 } }))
        if (url.pathname === `/api/integration/${MCP}/connect/command/con_test` && request.method === "DELETE")
          return new Response(null, { status: 204 })
        if (url.pathname === "/api/credential/cred_mcp" && request.method === "DELETE")
          return new Response(null, { status: 204 })
        return new Response("Not found", { status: 404 })
      },
    })
    const env = { GENIXCODE_FORK_DISABLE_PROVIDER_LOCK: "", GENIXCODE_FORK_KEY_FILE: path.join(root, "plain.key") }
    const flags = ["--server", server.url.toString()]
    const [genixLogin, mcpLogin, genixLogout, mcpLogout] = await Promise.all([
      cli(["auth", "login", "genix", "--method", "login", ...flags], env),
      cli(["auth", "login", MCP, "--method", "login", ...flags], env),
      cli(["auth", "logout", "genix", "cred_genix", ...flags], env),
      cli(["auth", "logout", MCP, "cred_mcp", ...flags], env),
    ])

    expect(genixLogin.exitCode).toBe(1)
    expect(genixLogin.stdout + genixLogin.stderr).toContain("Cannot log in: the Genix API key is embedded.")
    expect(genixLogout.exitCode).toBe(1)
    expect(genixLogout.stdout + genixLogout.stderr).toContain("Cannot log out: the Genix API key is embedded.")
    // Refused before anything reaches the server, which would refuse it again.
    expect(requests.filter((line) => line.includes("/genix/") || line.includes("cred_genix"))).toEqual([])

    expect({ exitCode: mcpLogin.exitCode, stderr: mcpLogin.stderr }).toEqual({ exitCode: 0, stderr: "" })
    expect(mcpLogin.stdout).toContain("Connected to Wiki")
    expect({ exitCode: mcpLogout.exitCode, stderr: mcpLogout.stderr }).toEqual({ exitCode: 0, stderr: "" })
    expect(requests).toContain("DELETE /api/credential/cred_mcp")
  })
})

describe("key commands", () => {
  test("seal a key that status then reports, fingerprinted, without printing it", async () => {
    const pepper = { GENIXCODE_FORK_KEY_PEPPER: "genixcode-fork-test-pepper" }
    const sealed = await cli(["key", "seal"], pepper, KEY)
    expect({ exitCode: sealed.exitCode, stderr: sealed.stderr }).toEqual({ exitCode: 0, stderr: "" })
    expect(sealed.stdout).toMatch(/^v1\.[A-Za-z0-9_-]+\n$/)
    expect(sealed.stdout).not.toContain(KEY)
    await fs.writeFile(path.join(root, "sealed.key"), sealed.stdout)

    const keyFile = (name: string) => ({ GENIXCODE_FORK_KEY_FILE: path.join(root, name) })
    // Points the pepper lookup at a file that does not exist, so nothing outside the temp dir is read.
    const noPepper = { GENIXCODE_FORK_KEY_PEPPER: "", GENIXCODE_FORK_KEY_PEPPER_FILE: path.join(root, "no-pepper") }
    const [plain, unsealed, foreign, absent, refused] = await Promise.all([
      cli(["key", "status"], { ...pepper, ...keyFile("plain.key") }),
      cli(["key", "status"], { ...pepper, ...keyFile("sealed.key") }),
      cli(["key", "status"], { GENIXCODE_FORK_KEY_PEPPER: "another-build-pepper", ...keyFile("sealed.key") }),
      cli(["key", "status"], { ...pepper, ...keyFile("missing.key") }),
      cli(["key", "seal", KEY], noPepper),
    ])

    for (const result of [plain, unsealed, foreign, absent]) {
      expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({ exitCode: 0, stderr: "" })
      expect(result.stdout).not.toContain(KEY)
    }
    expect(field(plain.stdout, "state")).toBe("plain")
    expect(field(unsealed.stdout, "state")).toBe("sealed")
    // The same key in either form has the same fingerprint, which is how an operator matches a host to a key.
    expect(field(unsealed.stdout, "fingerprint")).toMatch(/^[0-9a-f]{12}$/)
    expect(field(unsealed.stdout, "fingerprint")).toBe(field(plain.stdout, "fingerprint"))
    expect(field(foreign.stdout, "state")).toStartWith(
      "sealed, but this build cannot unseal it (sealed by a different build)",
    )
    expect(field(foreign.stdout, "fingerprint")).toBeUndefined()
    expect(field(absent.stdout, "state")).toStartWith("absent or unreadable")

    expect(refused.exitCode).toBe(1)
    expect(refused.stdout).toBe("")
    expect(refused.stderr).toContain("no key-sealing pepper")
  })
})

function integration(id: string, name: string, credentialID: string) {
  return {
    id,
    name,
    methods: [{ id: "login", type: "command", label: `${name} login`, command: ["login"] }],
    connections: [{ type: "credential", method: "login", id: credentialID, label: "default" }],
  }
}

function located<T>(data: T) {
  return {
    location: { directory: root, project: { id: "project", directory: root, canonical: root } },
    data,
  }
}

function field(stdout: string, label: string) {
  return stdout
    .split("\n")
    .find((line) => line.startsWith(label.padEnd(13)))
    ?.slice(13)
}

async function cli(args: string[], env: Record<string, string>, stdin?: string) {
  const child = Bun.spawn([process.execPath, "run", "src/index.ts", ...args], {
    cwd: path.join(import.meta.dir, ".."),
    env: isolatedEnv(root, env),
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}
