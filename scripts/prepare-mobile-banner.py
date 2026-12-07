"""Export the small default banner once, outside the site's runtime."""
from pathlib import Path
from PIL import Image, ImageOps
import base64

root = Path(__file__).resolve().parents[1]
source = root / "images/endurance-manager-banner.webp"
target = root / "images/endurance-manager-banner-mobile.webp"
with Image.open(source) as image:
    image = ImageOps.exif_transpose(image).convert("RGB")
    if image.size != (2048, 512):
        raise ValueError(f"Unexpected original size: {image.size}")
    image = image.resize((1024, 256), Image.Resampling.LANCZOS)
    image.save(target, "WEBP", quality=85, method=6)
size = target.stat().st_size
if size > 100000 or size >= source.stat().st_size:
    raise ValueError(f"Unexpected variant size: {size}")
print(f"Banner: {source.stat().st_size} -> {size} bytes, 1024x256")
print("EM_BANNER_BASE64=" + base64.b64encode(target.read_bytes()).decode("ascii"))
