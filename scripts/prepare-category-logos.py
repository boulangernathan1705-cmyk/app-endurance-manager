"""One-off authoring tool: resize the three original category logos, never at runtime.
Requires Pillow; originals remain untouched. Review the generated variants before commit.
"""
from pathlib import Path
from PIL import Image, ImageOps
import base64

root = Path(__file__).resolve().parents[1]
output = root / "images" / "category-small"
output.mkdir(parents=True, exist_ok=True)
for name in ("P3.webp", "GT3.webp", "GTE.webp"):
    source = root / "images" / name
    target = output / name
    with Image.open(source) as image:
        if image.format != "WEBP" or getattr(image, "is_animated", False):
            raise ValueError(f"{name}: expected static WebP")
        image = ImageOps.exif_transpose(image).convert("RGBA")
        before = image.size
        image.thumbnail((128, 128), Image.Resampling.LANCZOS)
        image.save(target, "WEBP", lossless=True, method=6)
    size = target.stat().st_size
    if size > 20000 or size >= source.stat().st_size:
        raise ValueError(f"{name}: unexpected variant size {size}")
    print(f"{name}: {before} -> {image.size}; {source.stat().st_size} -> {size} bytes")
    # Only public, generated image bytes, not any environment or secret.
    print(f"EM_LOGO_BASE64_{name}={base64.b64encode(target.read_bytes()).decode('ascii')}")
