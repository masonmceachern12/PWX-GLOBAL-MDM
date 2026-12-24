#!/usr/bin/env python3
"""
Generates Android launcher mipmaps + adaptive icons from a custom PNG/JPEG/WebP image
and wires android:icon / android:roundIcon into AndroidManifest.xml at APK build time.

Usage:
  python3 android-dpc/scripts/bake_app_icon.py <image_path>
"""
import os
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES_DIR = ROOT / "app" / "src" / "main" / "res"
MANIFEST = ROOT / "app" / "src" / "main" / "AndroidManifest.xml"

DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}


def fit_square(img: Image.Image, size: int, pad_ratio: float = 0.0) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = max(1, int(round(size * (1.0 - 2.0 * pad_ratio))))
    copy = img.copy()
    copy.thumbnail((inner, inner), Image.Resampling.LANCZOS)
    x = (size - copy.width) // 2
    y = (size - copy.height) // 2
    canvas.paste(copy, (x, y), copy)
    return canvas


def sample_edge_color(img: Image.Image) -> tuple[int, int, int, int]:
    """Samples the average color of the image's four corners so the icon blends seamlessly."""
    w, h = img.size
    pts = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    r = sum(img.getpixel(p)[0] for p in pts) // 4
    g = sum(img.getpixel(p)[1] for p in pts) // 4
    b = sum(img.getpixel(p)[2] for p in pts) // 4
    a = sum(img.getpixel(p)[3] for p in pts) // 4
    if a < 128:
        return (255, 255, 255, 255)
    return (r, g, b, 255)


def make_round_icon(img: Image.Image, size: int, bg: tuple[int, int, int, int]) -> Image.Image:
    base = Image.new("RGBA", (size, size), bg)
    icon = fit_square(img, size, pad_ratio=0.0)
    base.paste(icon, (0, 0), icon)
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)
    return out


def make_legacy_icon(img: Image.Image, size: int, bg: tuple[int, int, int, int]) -> Image.Image:
    base = Image.new("RGBA", (size, size), bg)
    icon = fit_square(img, size, pad_ratio=0.0)
    base.paste(icon, (0, 0), icon)
    return base


def bake(image_path: str) -> None:
    if not os.path.isfile(image_path):
        raise SystemExit(f"Icon image not found: {image_path}")
    if os.path.getsize(image_path) > 2 * 1024 * 1024:
        raise SystemExit("Icon image exceeds 2 MB limit.")

    img = Image.open(image_path)
    if img.format not in ("PNG", "JPEG", "WEBP"):
        raise SystemExit(f"Unsupported icon format: {img.format}")
    img = img.convert("RGBA")
    bg = sample_edge_color(img)
    bg_hex = f"#{bg[0]:02X}{bg[1]:02X}{bg[2]:02X}"

    # 1. Legacy & round mipmaps for all densities
    for density, size in DENSITIES.items():
        out_dir = RES_DIR / f"mipmap-{density}"
        out_dir.mkdir(parents=True, exist_ok=True)
        make_legacy_icon(img, size, bg).save(out_dir / "ic_launcher.png", "PNG")
        make_round_icon(img, size, bg).save(out_dir / "ic_launcher_round.png", "PNG")

    # 2. Android 8+ adaptive icon (432x432 foreground with logo centered in safe zone)
    drawable_dir = RES_DIR / "drawable-nodpi"
    drawable_dir.mkdir(parents=True, exist_ok=True)
    fg = fit_square(img, 432, pad_ratio=0.14)
    fg.save(drawable_dir / "ic_launcher_foreground.png", "PNG")

    values_dir = RES_DIR / "values"
    values_dir.mkdir(parents=True, exist_ok=True)
    (values_dir / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        f'    <color name="ic_launcher_background">{bg_hex}</color>\n'
        '</resources>\n',
        encoding="utf-8",
    )

    anydpi_dir = RES_DIR / "mipmap-anydpi-v26"
    anydpi_dir.mkdir(parents=True, exist_ok=True)
    adaptive_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
        '</adaptive-icon>\n'
    )
    (anydpi_dir / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
    (anydpi_dir / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")

    # 3. Wire android:icon and android:roundIcon into AndroidManifest.xml (idempotent)
    manifest_text = MANIFEST.read_text(encoding="utf-8")
    if 'android:icon=' not in manifest_text:
        manifest_text = manifest_text.replace(
            "<application\n",
            '<application\n        android:icon="@mipmap/ic_launcher"\n        android:roundIcon="@mipmap/ic_launcher_round"\n',
            1,
        )
        MANIFEST.write_text(manifest_text, encoding="utf-8")

    print(f"Baked custom Android launcher icon from {image_path} ({img.width}x{img.height}).")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: bake_app_icon.py <image_path>")
    bake(sys.argv[1])
