import { copyFile, readdir, stat } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { Arch, type Configuration } from "electron-builder"
import { NativeArch } from "../../script/native-arch"
import { DESKTOP_NATIVE_ENGLISH } from "@opencode/app/i18n/desktop-native"
import { CLI_BINARIES, getCurrentCli, nodePtyPackage } from "./script/utils"
import { previewBinding, verifyPreviewBinding } from "./script/preview-binding"

const packageDir = path.dirname(fileURLToPath(import.meta.url))

// fork_change start - the identity below is duplicated from
// packages/util/src/fork/brand.ts as literals on purpose: electron-builder loads
// this file with its own TypeScript loader, outside bun and outside the
// workspace resolver, so a workspace import here is not safe to rely on.
// electron-builder.config.test.ts asserts the two stay in step.
//
// Upstream's legacy "opencode-desktop" launcher entry is gone: it existed only
// to keep GNOME/KDE pins working across an upstream app-id change, and this fork
// never shipped under that id.
const PRODUCT_NAME = "GenixCode"

const APP_ID_BASE = "com.genixventures.genixcode"

const PROTOCOL_SCHEME = "genixcode"

const PACKAGE_NAME = "genixcode"

// The bundled CLI sits in the app's resources as `genixcode-cli`, not upstream's
// `opencode-cli`; main/service/desktop-cli.ts and script/utils.ts name it too.
const CLI_NAME = "genixcode-cli"
// fork_change end

const metainfoFpm = (appId: string) =>
  `${path.join(packageDir, "resources", `${appId}.metainfo.xml`)}=/usr/share/metainfo/${appId}.metainfo.xml`

// Dev and beta package every commit, so they trade about 5% (deb) and 17% (rpm) larger files for xz -1, which
// compresses the payload about 3x faster than the deb default (-3) and 5x faster than the rpm default (-9).
const previewCompressionFpm = (target: "deb" | "rpm") => [`--${target}-compression-level`, "1"]

function resolveChannel() {
  const raw = process.env.OPENCODE_CHANNEL

  if (raw === "dev" || raw === "beta" || raw === "prod") return raw

  if (raw === "latest") return "prod"

  return "dev"
}

// fork_change start - Genix application ids replace ai.opencode.desktop*
const APP_IDS = {
  dev: `${APP_ID_BASE}.dev`,
  beta: `${APP_ID_BASE}.beta`,
  prod: APP_ID_BASE,
} as const
// fork_change end

// libappimage (used by AppImageLauncher) resolves the .desktop entry inside an
// AppImage by globbing `*.desktop` at the squashfs root. If the main
// executable itself ends in `.desktop` (prod appId `ai.opencode.desktop`), the
// ELF binary matches the glob and is parsed as a desktop entry, so
// integration fails with `Malformed desktop entry: Unexpected char '\x7f' at 0`
// (0x7F is the first byte of the ELF magic).
// https://github.com/anomalyco/opencode/issues/51867
// Strip a trailing `.desktop` so the executable can never collide with the
// desktop-entry glob. Beta/dev appIds end in `.beta`/`.dev` and are unaffected.
function linuxExecutableName(appId: string): string {
  return appId.replace(/\.desktop$/, "")
}

const getBase = (appId: string): Configuration => {
  const target = getCurrentCli()
  const binding = previewBinding(target.os, target.cpu)
  const desktopName = `${appId}.desktop`

  return {
    artifactName: "genixcode-desktop-${os}-${arch}.${ext}", // fork_change - renamed artefacts
    directories: {
      output: "dist",
      buildResources: "resources",
    },
    // Linux launchers are .desktop files, so this is the desktop file name,
    // not just the app id. For prod, app id "com.genixventures.genixcode" becomes // fork_change
    // "com.genixventures.genixcode.desktop". // fork_change - renamed app id
    // https://developer.gnome.org/documentation/guidelines/maintainer/integrating.html
    // https://www.electron.build/docs/linux/
    // Release builds take their version from OPENCODE_VERSION instead of rewriting package.json.
    extraMetadata: process.env.OPENCODE_VERSION
      ? { desktopName, version: process.env.OPENCODE_VERSION }
      : { desktopName },
    files: [
      "out/**/*",
      "resources/**/*",
      `!resources/${CLI_NAME}*`, // fork_change - renamed bundled CLI
      `!**/node_modules/@yuuang/ffi-rs-!(${binding}){,/**/*}`,
      // Keep only the target platform's node-pty prebuild when cross-packaging with --cpu=*.
      ...CLI_BINARIES.filter((item) => item.os !== target.os || item.cpu !== target.cpu).map(
        (item) => `!**/node_modules/@lydell/node-pty-${item.os}-${item.cpu}{,/**/*}`,
      ),
      // Log export imports Zip.js as ESM. Keep index.js and lib, including its inline worker.
      "!**/node_modules/@zip.js/zip.js/dist{,/**/*}",
      "!**/node_modules/@zip.js/zip.js/{index.cjs,index.min.js,index-fflate.js,deno.json,eslint.config.mjs}",
      // Nothing executes type declarations or source maps, and every entry costs startup time: the
      // main process parses the whole asar header before it runs any JavaScript.
      "!**/node_modules/**/*.d.{ts,cts,mts}",
      "!**/node_modules/**/*.d.{ts,cts,mts}.map",
      "!**/node_modules/**/*.{js,cjs,mjs}.map",
      // These packages execute compiled JavaScript, not their sources.
      "!**/node_modules/ajv/lib{,/**/*}",
      "!**/node_modules/ajv-formats/src{,/**/*}",
      // Keep js-yaml's CommonJS sources and dist/js-yaml.mjs ESM entry, not browser bundles or its CLI.
      "!**/node_modules/js-yaml/dist/{js-yaml.js,js-yaml.min.js,*.map}",
      "!**/node_modules/js-yaml/bin{,/**/*}",
    ],
    asarUnpack: ["**/node_modules/ffi-rs/**/*", `**/node_modules/@yuuang/ffi-rs-${binding}/**/*`],
    extraResources: [
      {
        from: "resources/",
        to: "",
        // fork_change start - <cli>.channel rides along with the version; see
        // script/utils.ts copyCliToResources and main/service/desktop-cli.ts.
        filter: [CLI_NAME, `${CLI_NAME}.exe`, `${CLI_NAME}.version`, `${CLI_NAME}.channel`],
        // fork_change end
      },
    ],
    // Electron stores cookies in plain text by default. The browser pane keeps sign-ins, so encrypt them with the OS
    // key store (Keychain, DPAPI, libsecret or kwallet). This is one-way: turning it off again loses every cookie.
    // https://www.electronjs.org/docs/latest/tutorial/fuses#cookieencryption
    // Flipping a fuse breaks the macOS signature. A build without a signing identity is not signed again, so re-sign it
    // ad hoc or Apple Silicon refuses to launch it. A signed build is signed again after the fuses anyway.
    electronFuses: {
      enableCookieEncryption: true,
      // Started as plain Node (ELECTRON_RUN_AS_NODE) or with an inspector, the signed binary would run any code under
      // the app's identity, which macOS lets read the app's Keychain key and so every cookie. Nothing runs the app as
      // Node: the CLI is its own executable. Beta keeps --inspect, as it keeps its on-request debugging port, for the
      // startup benchmark's Node timings (perf/startup.bench.ts).
      runAsNode: false,
      enableNodeCliInspectArguments: resolveChannel() === "beta",
      // NODE_OPTIONS stays: a packaged app already ignores every option but --http-parser and --max-http-header-size,
      // and turning the fuse off would also strip NODE_EXTRA_CA_CERTS from the environment the CLI and its terminals get.
      resetAdHocDarwinSignature: true,
    },
    afterPack: async (context) => {
      const arch = Arch[context.arch]

      // The --arm64 flag picks Electron while OPENCODE_TARGET picks the CLI and node-pty, so they can disagree.
      if (arch !== "x64" && arch !== "arm64") throw new Error(`Unsupported desktop architecture: ${arch}`)

      if (arch !== target.cpu) throw new Error(`Packaging ${arch} Electron with the ${target.target} CLI`)
      const resources = context.packager.getResourcesDir(context.appOutDir)
      await verifyPreviewBinding(resources, context.electronPlatformName, arch)
      const cli = path.join(resources, context.electronPlatformName === "win32" ? `${CLI_NAME}.exe` : CLI_NAME) // fork_change - renamed bundled CLI

      const file = await stat(cli)

      if (!file.isFile() || file.size === 0) throw new Error(`Bundled CLI must be a non-empty file: ${cli}`)
      await NativeArch.verify(cli, arch)
      const version = path.join(path.dirname(cli), `${CLI_NAME}.version`) // fork_change - renamed bundled CLI

      if ((await stat(version)).size === 0) throw new Error(`Bundled CLI version must be a non-empty file: ${version}`)
      // fork_change start - an empty or missing channel sends the desktop to the wrong
      // registration file, which fails as a 120 s splash-screen hang rather than an
      // error, so fail the pack instead.
      const channel = path.join(path.dirname(cli), `${CLI_NAME}.channel`)

      if ((await stat(channel)).size === 0) throw new Error(`Bundled CLI channel must be a non-empty file: ${channel}`)
      // fork_change end

      // With an Icon Composer mac.icon, electron-builder bundles the ICNS that actool generates as the pre-macOS 26
      // fallback. That one tops out at 256px and draws a light ring around the squircle, so ship ours instead.
      if (context.electronPlatformName === "darwin")
        await copyFile(path.join(packageDir, "resources/icons/icon.icns"), path.join(resources, "icon.icns"))

      if (context.electronPlatformName !== "win32") return

      const prebuilds = path.join(
        resources,
        "app.asar.unpacked/node_modules",
        nodePtyPackage(target.target),
        "prebuilds",
        `${target.os}-${target.cpu}`,
      )

      const addon = path.join(prebuilds, "conpty.node")

      if ((await stat(addon)).size === 0) throw new Error(`Bundled node-pty must be a non-empty file: ${addon}`)
      const entries = await readdir(prebuilds, { recursive: true, withFileTypes: true })

      await Promise.all(
        entries
          .filter((entry) => entry.isFile())
          .map(async (entry) => {
            const file = path.join(entry.parentPath, entry.name)

            if (await NativeArch.isNative(file)) await NativeArch.verify(file, arch)
          }),
      )
    },
    mac: {
      category: "public.app-category.developer-tools",
      icon: `resources/icons/icon.icns`,
      extendInfo: {
        NSMicrophoneUsageDescription: DESKTOP_NATIVE_ENGLISH["desktop.microphoneUsage"],
        // Sites in the browser pane may ask for the camera; without this key macOS ends the app when it asks.
        NSCameraUsageDescription: DESKTOP_NATIVE_ENGLISH["desktop.cameraUsage"],
        // The CLI server and its terminals run as children of the app, so macOS asks for their access to
        // these protected locations in the app's name. The prompt shows the description (#56479).
        NSDocumentsFolderUsageDescription: DESKTOP_NATIVE_ENGLISH["desktop.documentsFolderUsage"],
        NSDesktopFolderUsageDescription: DESKTOP_NATIVE_ENGLISH["desktop.desktopFolderUsage"],
        NSDownloadsFolderUsageDescription: DESKTOP_NATIVE_ENGLISH["desktop.downloadsFolderUsage"],
        NSNetworkVolumesUsageDescription: DESKTOP_NATIVE_ENGLISH["desktop.networkVolumesUsage"],
        NSRemovableVolumesUsageDescription: DESKTOP_NATIVE_ENGLISH["desktop.removableVolumesUsage"],
        NSAutoFillRequiresTextContentTypeForOneTimeCodeOnMac: true,
      },
      target: ["dmg", "zip"],
    },
    protocols: {
      name: PRODUCT_NAME, // fork_change
      schemes: [PROTOCOL_SCHEME], // fork_change - genixcode:// replaces opencode://
    },
    win: {
      icon: `resources/icons/icon.ico`,
      target: ["nsis"],
      verifyUpdateCodeSignature: false,
    },
    nsis: {
      include: path.join(packageDir, "resources", "windows", "installer.nsh"),
      oneClick: true,
      perMachine: false,
      installerIcon: `resources/icons/icon.ico`,
      installerHeaderIcon: `resources/icons/icon.ico`,
    },
    linux: {
      icon: `resources/icons`,
      category: "Development",
      executableName: linuxExecutableName(appId),
      // Derive the installed `.desktop` filename from `desktopName`
      // (`ai.opencode.desktop.desktop` for prod) instead of `executableName`,
      // so window association is unaffected by the executable rename above.
      syncDesktopName: true,
      desktop: {
        entry: {
          // Match the installed .desktop file and hicolor icon basename so
          // Linux shells can associate the running Electron window with its launcher.
          StartupWMClass: appId,
        },
      },
      // fork_change start - .deb only. Upstream also emits AppImage and rpm; the
      // fork distributes desktop builds internally to Debian/Ubuntu machines, so
      // the other two were build time and release weight nobody installed. Adding
      // one back means listing it here and giving it a `packageName` in
      // getConfig(): without one, electron-builder falls back to the sanitised
      // product name, which is not a valid Debian package name.
      target: ["deb"],
      // fork_change end
    },
  }
}

export function getConfig() {
  const channel = resolveChannel()
  const appId = APP_IDS[channel]
  const base = getBase(appId)

  switch (channel) {
    // fork_change start - no `publish` block on any channel. Upstream points beta
    // and prod at its own update feed; leaving that in place would let a Genix
    // build auto-update itself into upstream OpenCode. Fork desktop builds are
    // distributed internally, so electron-updater has no feed (see
    // packages/gui-plugins/src/updater/fork-policy.ts). The branded package name rides on `deb` now, which
    // is the only Linux target the fork emits.
    case "dev": {
      return {
        ...base,
        appId,
        productName: `${PRODUCT_NAME} Dev`,
        deb: { packageName: `${PACKAGE_NAME}-dev`, fpm: [...previewCompressionFpm("deb"), metainfoFpm(appId)] },
      }
    }

    case "beta": {
      return {
        ...base,
        appId,
        productName: `${PRODUCT_NAME} Beta`,
        protocols: { name: `${PRODUCT_NAME} Beta`, schemes: [PROTOCOL_SCHEME] },
        deb: { packageName: `${PACKAGE_NAME}-beta`, fpm: [...previewCompressionFpm("deb"), metainfoFpm(appId)] },
      }
    }

    case "prod": {
      return {
        ...base,
        appId,
        productName: PRODUCT_NAME,
        protocols: { name: PRODUCT_NAME, schemes: [PROTOCOL_SCHEME] },
        // An Icon Composer package compiles to Assets.car, which macOS 26 and later draw the app icon from
        // (Dock, Finder, system dialogs and the system icon styles). Older macOS keeps using the ICNS.
        mac: { ...base.mac, icon: "resources/icons/icon.icon" },
        // The DMG volume icon would otherwise use the same actool-generated ICNS.
        dmg: { icon: "resources/icons/icon.icns" },
        deb: { packageName: PACKAGE_NAME, fpm: [metainfoFpm(appId)] },
      }
    }
    // fork_change end
  }
}

export default getConfig()
