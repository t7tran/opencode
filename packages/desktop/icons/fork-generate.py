#!/usr/bin/env python3
"""Generate the Genix desktop icon sets.

fork_change - new file.

Upstream's icons were produced by hand (see README.md: an exported app-icon.png
run through `tauri icon`, then Image2Icon for the macOS inset). This fork has no
design assets, so the channel icons are generated from the mark in
packages/ui/src/components/logo.tsx instead: the same portrait ring, on a
rounded square, in Genix blue.

Treat the output as a placeholder. When real artwork arrives, drop it in and
delete this script rather than tweaking the numbers below.

Requires pillow and png2icns (icnsutils). Run from packages/desktop:

    python3 icons/fork-generate.py

Pass --missing-only to write just the files that do not exist yet. Use it when a
new upstream consumer needs a size the fork does not generate: it adds that file
without re-encoding the rest, which would otherwise churn every icon in the diff
on a different Pillow version. It also skips the icns step when icon.icns is
already present, so the flag works on a machine without png2icns.
"""

import os
import shutil
import subprocess
import sys

from PIL import Image, ImageDraw

BRAND = (1, 134, 205, 255)  # #0186CD
WHITE = (255, 255, 255, 255)

CHANNELS = {
    # background, mark, and the tint filling the lower part of the counter
    "prod": {"bg": BRAND, "mark": WHITE, "shade": (1, 106, 162, 255)},
    "beta": {"bg": (242, 244, 247, 255), "mark": BRAND, "shade": (183, 208, 226, 255)},
    "dev": {"bg": (18, 22, 28, 255), "mark": BRAND, "shade": (14, 62, 92, 255)},
}

CANVAS = 1024
# macOS Big Sur app-icon grid: the rounded square sits inset in the canvas.
SHAPE_INSET = 100
SHAPE_RADIUS = 185

# The mark, in the proportions of the Splash logo: an 80x100 outer rectangle with
# a 20-unit border, so the counter is 40x60.
MARK_UNIT = 5.0
MARK_W, MARK_H, MARK_BORDER = 80, 100, 20

# name -> pixel size
SIZES = {
    "icon.png": 1024,
    "dock.png": 256,
    "128x128@2x.png": 256,
    "128x128.png": 128,
    "64x64.png": 64,
    "32x32.png": 32,
    "StoreLogo.png": 50,
    "Square30x30Logo.png": 30,
    "Square44x44Logo.png": 44,
    "Square71x71Logo.png": 71,
    "Square89x89Logo.png": 89,
    "Square107x107Logo.png": 107,
    "Square142x142Logo.png": 142,
    "Square150x150Logo.png": 150,
    "Square284x284Logo.png": 284,
    "Square310x310Logo.png": 310,
}

# Upstream ships full iOS and Android icon sets per channel, which this fork does
# not reproduce — nothing here builds a mobile app. These two are the exception:
# packages/app/vite.icons.ts reads them at Vite config load to emit the web UI's
# apple-touch-icon (180px) and its 192px PWA manifest icon, so the web build —
# and therefore the CLI build that bundles it — fails without them.
NESTED_SIZES = {
    os.path.join("ios", "AppIcon-60x60@3x.png"): 180,
    os.path.join("android", "mipmap-xxxhdpi", "ic_launcher.png"): 192,
}

ICNS_SIZES = [1024, 512, 256, 128, 32, 16]
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]


def render(channel: str, full_bleed: bool = False) -> Image.Image:
    """Draw the channel icon.

    full_bleed fills the whole canvas with the ground and scales the mark up to
    match: Icon Composer packages (icon.icon) are handed unmasked square
    artwork, and macOS cuts the squircle and adds the inset itself.
    """
    colors = CHANNELS[channel]
    image = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    if full_bleed:
        draw.rectangle((0, 0, CANVAS, CANVAS), fill=colors["bg"])
    else:
        draw.rounded_rectangle(
            (SHAPE_INSET, SHAPE_INSET, CANVAS - SHAPE_INSET, CANVAS - SHAPE_INSET),
            radius=SHAPE_RADIUS,
            fill=colors["bg"],
        )

    unit = MARK_UNIT * (CANVAS / (CANVAS - 2 * SHAPE_INSET) if full_bleed else 1)
    width, height = MARK_W * unit, MARK_H * unit
    border = MARK_BORDER * unit
    left, top = (CANVAS - width) / 2, (CANVAS - height) / 2

    draw.rectangle((left, top, left + width, top + height), fill=colors["mark"])
    # Knock the counter back out to the background, then shade its lower part —
    # the same weak fill the SVG mark carries.
    draw.rectangle(
        (left + border, top + border, left + width - border, top + height - border),
        fill=colors["bg"],
    )
    draw.rectangle(
        (left + border, top + height / 2, left + width - border, top + height - border),
        fill=colors["shade"],
    )
    return image


def write(channel: str, source: Image.Image, missing_only: bool = False) -> None:
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), channel)
    os.makedirs(out, exist_ok=True)

    def wanted(path: str) -> bool:
        return not (missing_only and os.path.exists(path))

    for name, size in {**SIZES, **NESTED_SIZES}.items():
        path = os.path.join(out, name)
        if not wanted(path):
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        source.resize((size, size), Image.LANCZOS).save(path)

    ico = os.path.join(out, "icon.ico")
    if wanted(ico):
        source.save(ico, sizes=[(s, s) for s in ICO_SIZES])

    # Upstream v2.4 ships an Icon Composer package for prod (icon.icon, the macOS
    # 26 app icon). Only its artwork is replaced: icon.json is upstream's and only
    # names the layer. Written whenever the package exists, so --missing-only
    # still swaps upstream's artwork out after a rebase brings a new one in.
    composer = os.path.join(out, "icon.icon", "Assets", "icon.png")
    if os.path.isdir(os.path.dirname(composer)):
        render(channel, full_bleed=True).save(composer)

    if not wanted(os.path.join(out, "icon.icns")):
        print(f"wrote {channel} icons to {out}")
        return

    staged = [os.path.join(out, f".icns-{size}.png") for size in ICNS_SIZES]
    for path, size in zip(staged, ICNS_SIZES):
        source.resize((size, size), Image.LANCZOS).save(path)
    try:
        subprocess.run(["png2icns", os.path.join(out, "icon.icns"), *staged], check=True)
    finally:
        for path in staged:
            os.remove(path)

    print(f"wrote {channel} icons to {out}")


def main() -> int:
    missing_only = "--missing-only" in sys.argv[1:]
    needs_icns = any(
        not os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), channel, "icon.icns"))
        for channel in CHANNELS
    )
    if (not missing_only or needs_icns) and shutil.which("png2icns") is None:
        print("png2icns not found: install icnsutils", file=sys.stderr)
        return 1
    for channel in CHANNELS:
        write(channel, render(channel), missing_only=missing_only)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
