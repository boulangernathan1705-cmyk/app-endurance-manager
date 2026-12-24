#!/usr/bin/env python3
"""Bands of the iRacing circuits for the previews of a race's link (server/link-preview.ts), same shape as the LMU ones.

Cut from the approved panoramas at the height the site shows (--panorama-focus). Run again after a new panorama.
"""
import re
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PANOS = ROOT / "images/endurance/iracing-pano"
BANDS = ROOT / "images/endurance/iracing-band"
SIZE = (1280, 240)
# Photos whose subject would be cut in a band this thin: the height that shows it.
FOCUS = {
    "daytona": 75,
    "le-mans": 67,
    "mid-ohio": 95,
    "nordschleife": 100,
    "oran-park": 100,
    "sonoma": 90,
    "summit-point": 83,
    "willow-springs": 67,
}


def main():
    css = (ROOT / "styles/pages/endurance-cards.css").read_text(encoding="utf-8")
    BANDS.mkdir(exist_ok=True)
    for pano in sorted(PANOS.glob("*.webp")):
        rule = re.search(r"/iracing-pano/" + re.escape(pano.name) + r"'\)[^}]*--panorama-focus: \d+% (\d+)%", css)
        focus = FOCUS.get(pano.stem.removeprefix("iracing-"), int(rule.group(1)) if rule else 50) / 100
        with Image.open(pano) as photo:
            photo = photo.convert("RGB")
            photo = photo.resize((SIZE[0], round(photo.height * SIZE[0] / photo.width)), Image.LANCZOS)
            top = round((photo.height - SIZE[1]) * focus)
            photo.crop((0, top, SIZE[0], top + SIZE[1])).save(BANDS / pano.name, "WEBP", quality=80, method=6)


if __name__ == "__main__":
    main()
