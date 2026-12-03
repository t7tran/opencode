// fork_change - new file
//
// Upstream v2.4's two third-party relay paths, both refused here (packages/util/src/fork/relays.ts, FORK.md § Remote
// access is off): a phone can't register a push callback on Anomaly's relays, and a server never binds the machines
// feature's Iroh endpoint on n0's public relays. The test preload allows Anomaly's relays for upstream's push tests, so
// these tests switch that off again.
import { afterEach, beforeEach, describe, expect } from "bun:test"
import { createECDH } from "node:crypto"
import { Effect, Exit } from "effect"
import { Bus } from "@opencode/core/bus"
import { KV } from "@opencode/core/kv"
import { Database } from "@opencode/core/database/database"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Identity } from "@opencode/core/machine/identity"
import { Iroh } from "@opencode/core/machine/iroh"
import { Machines } from "@opencode/core/machine/machines"
import { PushList } from "@opencode/core/push/list"
import { Push } from "@opencode/schema/push"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { testEffect } from "../lib/effect"

const OVERRIDE = "GENIXCODE_FORK_ALLOW_UPSTREAM_PUSH_RELAYS"
const original = process.env[OVERRIDE]

beforeEach(() => {
  delete process.env[OVERRIDE]
})

afterEach(() => {
  if (original === undefined) delete process.env[OVERRIDE]
  else process.env[OVERRIDE] = original
})

const operator = "https://relay.example.com"
const it = testEffect(
  LayerNode.compile(LayerNode.group([PushList.configured({ relays: [operator] }), KV.node, Bus.node])),
)

const id = Push.DeviceID.make("12345678-1234-1234-1234-123456789abc")

const register = (callbackURL: string): Push.Register => {
  const phone = createECDH("prime256v1")
  phone.generateKeys()
  return { callbackURL, expiresAt: 10_000, publicKey: phone.getPublicKey("base64"), platform: "android", name: "Pixel" }
}

describe("push relays", () => {
  it.effect("refuses Anomaly's relays and accepts the operator's own", () =>
    Effect.gen(function* () {
      const list = yield* PushList.Service

      expect(PushList.relays.length).toBeGreaterThan(0)
      for (const relay of PushList.relays) {
        const exit = yield* list.register(id, register(`${relay}/v2/notify/x`)).pipe(Effect.exit)
        expect(Exit.isFailure(exit)).toBe(true)
      }
      expect(yield* list.hasDevices()).toBe(false)

      yield* list.register(id, register(`${operator}/v2/notify/x`))
      expect((yield* list.targets()).devices.map((device) => device.id)).toEqual([id])
    }),
  )

  // A phone registered while the relay was allowed (an upstream build, or an older one sharing the store) gets nothing.
  it.effect("sends nothing to a phone stored with a callback on Anomaly's relay", () =>
    Effect.gen(function* () {
      const list = yield* PushList.Service
      const kv = yield* KV.Service
      yield* list.register(id, register(`${operator}/v2/notify/x`))
      const key = `push:device:${id}`
      const stored = yield* kv.get(key)
      if (typeof stored !== "object" || stored === null || Array.isArray(stored)) throw new Error("Expected a stored phone")
      yield* kv.set(key, { ...stored, callbackURL: `${PushList.relays[0]}/v2/notify/x` })

      expect((yield* list.targets()).devices).toEqual([])
    }),
  )
})

const machines = testEffect(
  AppNodeBuilder.build(LayerNode.group([Database.node, KV.node, Machines.node, Identity.node])),
)

describe("machines over Iroh", () => {
  machines.effect("never binds on n0's public relays, nor loads the binding", () =>
    Effect.gen(function* () {
      let loaded = false
      const exit = yield* Iroh.listen(Effect.succeed(true)).pipe(
        Effect.scoped,
        Effect.provideService(Iroh.Testing, {
          offline: false,
          load: async () => {
            loaded = true
            return undefined
          },
          watch: () => {},
        }),
        Effect.exit,
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(String(exit)).toContain("public relays are off")
      expect(loaded).toBe(false)
    }),
  )
})
