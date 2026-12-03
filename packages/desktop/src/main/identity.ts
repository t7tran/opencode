import path from "node:path"
import { APP_ID_BASE, appId, productName } from "@opencode/util/fork/brand" // fork_change - Genix identity

export type Channel = "local" | "dev" | "beta" | "prod"

// fork_change start - the product name and application id come from brand.ts
// rather than upstream's literal tables, so a GenixCode install never shares an
// identity — or a user-data directory — with an OpenCode one.
const appNames: Record<Channel, string> = {
  local: productName("dev"),
  dev: productName("dev"),
  beta: productName("beta"),
  prod: productName("prod"),
}

const appIDs: Record<Channel, string> = {
  local: appId("dev"),
  dev: appId("dev"),
  beta: appId("beta"),
  prod: appId("prod"),
}
// fork_change end

// Unpackaged dev runs keep the dev profile directory (`appID`), but use a separate Windows
// AppUserModelID: Electron writes a Start Menu `Electron.lnk` with the active AUMID on the first
// toast, which would otherwise shadow the installed OpenCode Dev shortcut and route its toast
// clicks to bare `electron.exe`.
const LOCAL_APP_USER_MODEL_ID = `${APP_ID_BASE}.local` // fork_change - Genix identity

export function resolveIdentity(channel: Channel, packaged: boolean) {
  return {
    appName: packaged ? appNames[channel] : appNames.dev, // fork_change - Genix identity
    appID: packaged ? appIDs[channel] : appIDs.dev, // fork_change - Genix identity
    appUserModelID: packaged ? appIDs[channel] : LOCAL_APP_USER_MODEL_ID,
  }
}

export function isCollidingDevShortcut(
  shortcut: { readonly appUserModelId?: string; readonly target: string },
  appUserModelID: string,
  execPath: string,
) {
  if (!shortcut.appUserModelId) return false

  if (shortcut.appUserModelId.toLowerCase() !== appUserModelID.toLowerCase()) return false

  return path.win32.normalize(shortcut.target).toLowerCase() !== path.win32.normalize(execPath).toLowerCase()
}
