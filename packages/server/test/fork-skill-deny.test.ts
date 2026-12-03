// fork_change - new file
//
// A skill every agent denies is off the skill list (FORK.md § A skill deny rule switches the skill off). Upstream
// v2.4 added `skill.file`, which serves a skill's files by id, so the same rule has to cover it or a client can still
// read a skill the list hides.
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { serveRoutes } from "./fixture/routes"

it.live("hides a skill every agent denies from the list and its files", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("genixcode-skill-deny-")))
    const skill = (name: string) =>
      Effect.promise(async () => {
        await fs.mkdir(path.join(tmp.path, "skills", name), { recursive: true })
        await fs.writeFile(
          path.join(tmp.path, "skills", name, "SKILL.md"),
          `---\nname: ${name}\ndescription: ${name} skill\n---\nbody\n`,
        )
      })
    yield* skill("open")
    yield* skill("denied")
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "genixcode.json"),
        JSON.stringify({ skills: [path.join(tmp.path, "skills")], permission: { skill: { denied: "deny" } } }),
      ),
    )
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const request = (route: string) => {
      const url = new URL(route, "http://genixcode.local")
      url.searchParams.set("location[directory]", tmp.path)
      return Effect.promise(() => server.fetch(url))
    }

    const list = yield* request("/api/skill")
    expect(list.status).toBe(200)
    const body: unknown = yield* Effect.promise(() => list.json())
    if (!isRecord(body) || !Array.isArray(body["data"])) throw new Error("Expected a skill list response")
    const names = body["data"].flatMap((item) => (isRecord(item) && typeof item["name"] === "string" ? [item["name"]] : []))
    expect(names).toContain("open")
    expect(names).not.toContain("denied")

    expect((yield* request("/api/experimental/skill/open/file/SKILL.md")).status).toBe(200)
    const denied = yield* request("/api/experimental/skill/denied/file/SKILL.md")
    expect(denied.status).toBe(404)
    expect(yield* Effect.promise(() => denied.json())).toMatchObject({ _tag: "SkillNotFoundError" })
  }),
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
