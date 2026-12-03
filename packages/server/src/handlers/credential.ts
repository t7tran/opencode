import { Credential } from "@opencode/core/credential"
import { FileSystem } from "@opencode/core/filesystem"
import { Integration } from "@opencode/core/integration"
import { Location } from "@opencode/core/location"
import { LocationServiceMap } from "@opencode/core/location-services"
import { AbsolutePath } from "@opencode/core/schema"
import { ConflictError } from "@opencode/protocol/errors"
import { Global } from "@opencode/util/global"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { requireConnectable } from "./integration"
import { InvalidRequestError } from "@opencode/protocol/errors" // fork_change - provider lock
import { credentialRefusal, managedCredentialRefusal } from "@opencode/util/fork/guard" // fork_change - provider lock

export const CredentialHandler = HttpApiBuilder.group(Api, "server.credential", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    const locations = yield* LocationServiceMap.Service
    // Credentials are global, so `integration.connect` is read from the global config Location, which carries managed
    // policy, the Console document, and user config.
    const services = locations.get(Location.Ref.make({ directory: AbsolutePath.make(global.config) }))
    return handlers
      .handle(
        "credential.list",
        Effect.fnUntraced(function* () {
          const credential = yield* Credential.Service
          return { data: entries(yield* credential.all()) }
        }),
      )
      .handle(
        "credential.create",
        Effect.fnUntraced(function* (ctx) {
          yield* requireConnectable(ctx.payload.integrationID).pipe(
            Effect.provide(services),
            // The global config directory always exists.
            Effect.catchIf((error) => error instanceof FileSystem.DirectoryNotFoundError, Effect.die),
          )
          // fork_change start - credential.create is integration.connect.key without
          // the connect handler's checks, and `auth import` goes through it. A stored
          // credential for a pruned integration still activates it, so it is refused
          // on the same terms as a connect.
          const refusal = credentialRefusal(ctx.payload.integrationID)
          if (refusal) {
            yield* Effect.logWarning("fork: rejected credential.create", { integrationID: ctx.payload.integrationID })
            return yield* new InvalidRequestError({ message: refusal, kind: "integration_authorization" })
          }
          // fork_change end
          const credential = yield* Credential.Service
          if (ctx.payload.id && (yield* credential.get(ctx.payload.id)))
            return yield* new ConflictError({
              resource: ctx.payload.id,
              message: `Credential already exists: ${ctx.payload.id}`,
            })
          const created = yield* credential.create(ctx.payload)
          const entry = entries(yield* credential.list(created.integrationID)).find((item) => item.id === created.id)
          return { data: entry ?? { ...created, active: false } }
        }),
      )
      .handle(
        "credential.update",
        Effect.fnUntraced(function* (ctx) {
          const credential = yield* Credential.Service
          yield* credential.update(ctx.params.credentialID, { label: ctx.payload.label })
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "credential.activate",
        Effect.fnUntraced(function* (ctx) {
          const credential = yield* Credential.Service
          // fork_change start - switching to another Genix credential would unseat
          // the managed key; refused on the same terms as remove. MCP accounts are
          // the user's to switch.
          const refusal = managedCredentialRefusal((yield* credential.get(ctx.params.credentialID))?.integrationID)
          if (refusal) {
            yield* Effect.logWarning("fork: rejected credential.activate: API key is embedded")
            return yield* new InvalidRequestError({ message: refusal, kind: "integration_authorization" })
          }
          // fork_change end
          yield* credential.activate(ctx.params.credentialID)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "credential.remove",
        Effect.fnUntraced(function* (ctx) {
          // fork_change start - the managed key file owns the Genix credential, so the
          // provider cannot be disconnected. Refused here rather than only in the
          // UI, so a direct API or CLI call cannot bypass it. Logging out of an MCP
          // server is still the user's call.
          const credential = yield* Credential.Service
          const refusal = managedCredentialRefusal((yield* credential.get(ctx.params.credentialID))?.integrationID)
          if (refusal) {
            yield* Effect.logWarning("fork: rejected credential.remove: API key is embedded")
            return yield* new InvalidRequestError({ message: refusal, kind: "integration_authorization" })
          }
          // fork_change end
          // Removal goes through Integration so a sign-in method can revoke the credential remotely first.
          // The global config directory always exists.
          const integrations = yield* Integration.Service.pipe(Effect.provide(services), Effect.orDie)
          yield* integrations.connection.remove(ctx.params.credentialID)
          return HttpApiSchema.NoContent.make()
        }),
      )
  }),
)

// Credential listings order each integration's selected credential last.
function entries(credentials: Credential.Info[]) {
  const selected = new Map(credentials.map((item) => [item.integrationID, item.id]))
  return credentials.map((item) => ({
    id: item.id,
    integrationID: item.integrationID,
    label: item.label,
    active: selected.get(item.integrationID) === item.id,
    value: item.value,
  }))
}
