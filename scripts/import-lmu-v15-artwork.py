"""Import the native Camaro ZL1 (Garage 56) thumbnail from LMU's Bin/UI.zip. Requires Python 3 and Pillow.

The circuit photos of LMU 1.5 are already in images/endurance (see images/endurance/SOURCES.md).

  python scripts/import-lmu-v15-artwork.py --ui-zip "C:/.../Le Mans Ultimate/Bin/UI.zip" --list
  python scripts/import-lmu-v15-artwork.py --ui-zip "C:/.../UI.zip" --thumbnail start/images/cars/FrontThumbnail/<file>_frontAngle.webp
"""
import argparse
import io
import json
import re
from pathlib import Path
from zipfile import ZipFile
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CAR = 'Chevrolet Camaro ZL1 (Garage 56)'
ID = 'camaro-garage56'
PREFIX = 'start/images/cars/FrontThumbnail/'
PENDING = ROOT / 'shared/lmu-artwork.mjs'
MEMO = ROOT / 'shared/memo-links.mjs'
SOURCES = ROOT / 'images/memo-cars/sources.json'


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--ui-zip', type=Path, required=True, help='LMU Bin/UI.zip')
    parser.add_argument('--list', action='store_true', help='List the native thumbnails, change nothing')
    parser.add_argument('--thumbnail', help='Exact path of the Camaro thumbnail inside UI.zip')
    args = parser.parse_args()
    with ZipFile(args.ui_zip) as archive:
        if args.list or not args.thumbnail:
            for name in archive.namelist():
                if name.startswith(PREFIX) and name.endswith('_frontAngle.webp'):
                    print(name)
            return
        if not re.fullmatch(re.escape(PREFIX) + r'[^/]+_frontAngle\.webp', args.thumbnail):
            parser.error('Expected a ' + PREFIX + '…_frontAngle.webp path')
        raw = archive.read(args.thumbnail)
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != 'WEBP' or image.size != (500, 200) or 'A' not in image.getbands():
            raise SystemExit('Expected the original transparent 500 × 200 WebP, like the other cars')
    if len(raw) >= 100000:
        raise SystemExit('Thumbnail larger than the other cars (100 kB)')

    sources = [entry for entry in json.loads(SOURCES.read_text(encoding='utf-8')) if entry['id'] != ID]
    sources.append({'id': ID, 'names': [CAR], 'source': args.thumbnail})
    memo = MEMO.read_text(encoding='utf-8')
    entry = f'  ["{ID}", "{CAR}"],'
    if entry not in memo:
        anchor = '  ["porsche-gte", "Porsche 911 RSR-19"],'
        if memo.count(anchor) != 1:
            raise SystemExit('shared/memo-links.mjs changed: add the mapping by hand')
        memo = memo.replace(anchor, anchor + '\n' + entry)
    pending = PENDING.read_text(encoding='utf-8').replace(f"'{CAR}'", '')

    (ROOT / f'images/memo-cars/{ID}.webp').write_bytes(raw)
    SOURCES.write_text(json.dumps(sources, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    MEMO.write_text(memo, encoding='utf-8')
    PENDING.write_text(pending, encoding='utf-8')
    print('Done. Run npm run check.')


if __name__ == '__main__':
    main()
