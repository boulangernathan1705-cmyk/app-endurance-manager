#!/usr/bin/env python3
"""LMU circuits for the preview of a race's link on X (server/link-preview.ts): X cuts the sides of the thin band.

Cut from the covers at the height that shows their subject. Run again after a new cover.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
COVERS = ROOT / "images/endurance/lmu"
SHARED = ROOT / "images/endurance/lmu-share"
SIZE = (1200, 628)
# The height of each subject, in percent.
FOCUS = {
    "bahrain": 30,
    "barcelona": 30,
    "cota": 28,
    "daytona": 45,
    "fuji": 40,
    "imola": 25,
    "indianapolis": 38,
    "interlagos": 45,
    "laguna-seca": 30,
    "le-mans": 40,
    "long-beach": 20,
    "lusail": 40,
    "monza": 28,
    "paul-ricard": 25,
    "portimao": 45,
    "road-atlanta": 50,
    "sebring": 45,
    "silverstone": 20,
    "spa": 28,
    "watkins-glen": 35,
    "watkins-glen-short": 35,
}


def main():
    SHARED.mkdir(exist_ok=True)
    for cover in sorted(COVERS.glob("*.webp")):
        with Image.open(cover) as photo:
            photo = photo.convert("RGB")
            photo = photo.resize((SIZE[0], round(photo.height * SIZE[0] / photo.width)), Image.LANCZOS)
            top = round((photo.height - SIZE[1]) * FOCUS.get(cover.stem, 50) / 100)
            photo.crop((0, top, SIZE[0], top + SIZE[1])).save(SHARED / cover.name, "WEBP", quality=74, method=6)


if __name__ == "__main__":
    main()
