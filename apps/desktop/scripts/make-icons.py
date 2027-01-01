#!/usr/bin/env python3
"""Build every desktop app icon from icon-source/papilio-logo.png.

The source is the Papilio butterfly used on papilioworks.com (512 px). Run
after changing it, then commit the results:

    python3 apps/desktop/scripts/make-icons.py

Needs Pillow, which pyproject.toml already lists.

Writes to apps/desktop/build/:
  icon.ico          Windows app, installer and taskbar
  icon.icns         macOS app and Dock
  icons/NxN.png     Linux launcher (AppImage and .deb)
  tray/             tray icons, read at runtime by src/main/index.ts
"""
import io
import struct
from pathlib import Path

from PIL import Image

APP = Path(__file__).resolve().parent.parent
BUILD = APP / "build"

WINDOWS_SIZES = (16, 20, 24, 32, 40, 48, 64, 128, 256)
LINUX_SIZES = (16, 24, 32, 48, 64, 128, 256, 512)
# macOS icons leave a margin so they match their neighbours in the Dock.
MAC_SCALE = 0.88


def load_logo() -> Image.Image:
    logo = Image.open(APP / "icon-source/papilio-logo.png").convert("RGBA")
    return logo.crop(logo.getchannel("A").getbbox())


def render(logo: Image.Image, size: int, scale: float = 1.0) -> Image.Image:
    """Fit the logo, centered, in a transparent size x size square."""
    box = size * scale
    ratio = box / max(logo.size)
    w, h = (max(1, round(side * ratio)) for side in logo.size)
    # Resize with premultiplied alpha so the edges don't pick up a dark fringe.
    small = logo.convert("RGBa").resize((w, h), Image.LANCZOS).convert("RGBA")
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(small, ((size - w) // 2, (size - h) // 2))
    return out


def png(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def ico(images: list[Image.Image]) -> bytes:
    blobs = [png(image) for image in images]
    out = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    for image, blob in zip(images, blobs):
        side = image.width % 256  # 0 means 256
        out += struct.pack("<BBBBHHII", side, side, 0, 0, 1, 32, len(blob), offset)
        offset += len(blob)
    return out + b"".join(blobs)


def packbits(channel: bytes) -> bytes:
    """Run-length encoding used by the 16 and 32 px icns entries."""
    out, i = bytearray(), 0
    while i < len(channel):
        run = 1
        while run < 130 and i + run < len(channel) and channel[i + run] == channel[i]:
            run += 1
        if run >= 3:
            out += bytes((run + 125, channel[i]))
            i += run
            continue
        start = i
        while i < len(channel) and i - start < 128 and not (
            i + 2 < len(channel) and channel[i] == channel[i + 1] == channel[i + 2]
        ):
            i += 1
        out += bytes((i - start - 1,)) + channel[start:i]
    return bytes(out)


def icns(logo: Image.Image) -> bytes:
    entries = []
    # PNG data in the 16 and 32 px entries can draw wrong inside an app bundle,
    # so those two use the older run-length format plus a separate mask.
    for size, rgb_tag, mask_tag in ((16, b"is32", b"s8mk"), (32, b"il32", b"l8mk")):
        r, g, b, a = (c.tobytes() for c in render(logo, size, MAC_SCALE).split())
        entries.append((rgb_tag, packbits(r) + packbits(g) + packbits(b)))
        entries.append((mask_tag, a))
    for tag, size in (
        (b"ic11", 32), (b"ic12", 64), (b"ic07", 128), (b"ic13", 256), (b"ic08", 256),
        (b"ic14", 512), (b"ic09", 512), (b"ic10", 1024),
    ):
        entries.append((tag, png(render(logo, size, MAC_SCALE))))
    body = b"".join(tag + struct.pack(">I", 8 + len(data)) + data for tag, data in entries)
    return b"icns" + struct.pack(">I", 8 + len(body)) + body


def template(logo: Image.Image, size: int) -> Image.Image:
    """Black silhouette; macOS recolors it for light and dark menu bars."""
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.putalpha(render(logo, size).getchannel("A"))
    return out


def main() -> None:
    logo = load_logo()
    (BUILD / "icons").mkdir(parents=True, exist_ok=True)
    (BUILD / "tray").mkdir(parents=True, exist_ok=True)

    (BUILD / "icon.ico").write_bytes(ico([render(logo, s) for s in WINDOWS_SIZES]))
    (BUILD / "icon.icns").write_bytes(icns(logo))
    for size in LINUX_SIZES:
        (BUILD / f"icons/{size}x{size}.png").write_bytes(png(render(logo, size)))

    # Electron picks the @Nx file that matches the display scale by itself.
    for suffix, size in (("", 16), ("@1.25x", 20), ("@1.5x", 24), ("@2x", 32)):
        (BUILD / f"tray/tray{suffix}.png").write_bytes(png(render(logo, size)))
    for suffix, size in (("", 18), ("@2x", 36)):
        (BUILD / f"tray/trayTemplate{suffix}.png").write_bytes(png(template(logo, size)))
    (BUILD / "tray/tray-linux.png").write_bytes(png(render(logo, 32)))
    print("Wrote icons to", BUILD)


if __name__ == "__main__":
    main()
