"""Import approved LMU 1.5 artwork locally. Requires Python 3 and Pillow.
No network requests at site runtime. Run from any directory.
"""
import argparse
import io
import json
import re
import urllib.request
from pathlib import Path
from zipfile import ZipFile
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
CAR = 'Chevrolet Camaro ZL1 (Garage 56)'
SOURCES = {
    'watkins-glen': 'https://traxion.gg/wp-content/uploads/2026/12/1920x1080WG_3-1024x576.jpg',
    'indianapolis': 'https://traxion.gg/wp-content/uploads/2026/12/1920x1080IMS_1-1024x576.jpg',
}
CAMARO_SCREENSHOT = 'https://traxion.gg/wp-content/uploads/2026/12/1920x1080G56_5-1024x576.jpg'
CREDIT = ROOT / 'images/endurance/SOURCES.md'
PENDING = ROOT / 'shared/lmu-artwork.mjs'
MEMO = ROOT / 'shared/memo-links.mjs'
CAR_SOURCES = ROOT / 'images/memo-cars/sources.json'
MAX_DOWNLOAD = 12 * 1024 * 1024
MAX_WEBP = 180000

def get_image(path, url):
    if path:
        raw = path.read_bytes()
    else:
        request = urllib.request.Request(url, headers={'User-Agent': 'EnduranceManager artwork import'})
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read(MAX_DOWNLOAD + 1)
    if len(raw) > MAX_DOWNLOAD:
        raise ValueError('Image exceeds size limit')
    with Image.open(io.BytesIO(raw)) as im:
        if im.width < 400 or im.height < 250:
            raise ValueError(f'Image too small: {im.size}')
        return ImageOps.exif_transpose(im).convert('RGB')

def encode(im, size):
    im = im.copy()
    im.thumbnail(size, Image.Resampling.LANCZOS)
    for quality in (84, 78, 72, 65, 58, 50, 42):
        out = io.BytesIO()
        im.save(out, format='WEBP', quality=quality, method=6)
        if len(out.getvalue()) <= MAX_WEBP:
            return out.getvalue()
    raise ValueError('Cannot encode image within WebP budget')

def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f'Unexpected repository state: {old}')
    return text.replace(old, new, 1)

def pending_update(text, key, values):
    pattern = r"(export const " + key + r" = Object.freeze\()\[[^\n]*?\](\);)"
    result, count = re.subn(pattern, lambda m: m[1]+json.dumps(values, ensure_ascii=False)+m[2], text)
    if count != 1:
        raise ValueError('Missing pending artwork registry: '+key)
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--watkins', type=Path, help='Local approved LMU Watkins Glen screenshot')
    parser.add_argument('--indianapolis', type=Path, help='Local approved LMU Indianapolis screenshot')
    parser.add_argument('--download', action='store_true', help='Fetch the two exact published screenshots if local paths are absent')
    parser.add_argument('--ui-zip', type=Path, help='LMU Bin/UI.zip, optional for native Camaro thumbnail')
    parser.add_argument('--camaro-thumbnail', help='Exact verified path inside UI.zip, ending _frontAngle.webp')
    parser.add_argument('--list-thumbnails', action='store_true', help='List native thumbnail paths for manual verification, without changes')
    args = parser.parse_args()
    if args.list_thumbnails:
        if not args.ui_zip:
            parser.error('--list-thumbnails requires --ui-zip')
        with ZipFile(args.ui_zip) as archive:
            for name in archive.namelist():
                if name.startswith('start/images/cars/FrontThumbnail/') and name.endswith('_frontAngle.webp'):
                    print(name)
        return
    if not args.download and not (args.watkins and args.indianapolis) and not (args.ui_zip and args.camaro_thumbnail):
        parser.error('Supply both circuit images (or --download), and optionally the verified native Camaro thumbnail')
    if bool(args.ui_zip) != bool(args.camaro_thumbnail):
        parser.error('Supply --ui-zip and --camaro-thumbnail together')
    writes = {}
    pending = PENDING.read_text(encoding='utf-8')
    if args.download or args.watkins or args.indianapolis:
        if not args.download and not (args.watkins and args.indianapolis):
            parser.error('Both circuit images are required')
        photos = {key: get_image(path, SOURCES[key]) for key, path in [('watkins-glen', args.watkins), ('indianapolis', args.indianapolis)]}
        for key, image in photos.items():
            cover = encode(image, (640,640))
            pano = encode(image, (1280,720))
            for track in ([key, 'watkins-glen-short'] if key == 'watkins-glen' else [key]):
                writes[ROOT / f'images/endurance/lmu/{track}.webp'] = cover
                writes[ROOT / f'images/endurance/lmu-pano/{track}.webp'] = pano
        pending = pending_update(pending, 'LMU_PENDING_TRACK_ARTWORK', [])
        credits = CREDIT.read_text(encoding='utf-8')
        marker = '## LMU 1.5 — approved game captures'
        if marker not in credits:
            credits += '\n\n'+marker+'\n\nStudio 397 / Motorsport Games, game captures published by Traxion, 3 December 2026. Reuse confirmed by project owner. Local WebP conversions, no runtime remote requests.\n\n' + '\n'.join(f'- {key}: {url}' for key,url in SOURCES.items()) + '\n- watkins-glen-short: same venue image as Grand Prix; distinct track map and catalogue ID.\n'
        writes[CREDIT] = credits.encode()
    if args.ui_zip:
        name = args.camaro_thumbnail
        if not re.fullmatch(r'start/images/cars/FrontThumbnail/[^/]+_frontAngle\.webp', name):
            raise ValueError('Expected the exact original FrontThumbnail path')
        with ZipFile(args.ui_zip) as archive:
            info=archive.getinfo(name)
            if info.file_size >= 100000:
                raise ValueError('Native thumbnail exceeds existing asset budget')
            raw = archive.read(info)
        with Image.open(io.BytesIO(raw)) as im:
            if im.format != 'WEBP' or im.size != (500,200) or 'A' not in im.getbands():
                raise ValueError('Expected original transparent 500 × 200 WebP')
            im.load()
        sources = json.loads(CAR_SOURCES.read_text(encoding='utf-8'))
        sources = [entry for entry in sources if entry['id'] != 'camaro-garage56']
        sources.append({'id':'camaro-garage56','names':[CAR],'source':name})
        writes[CAR_SOURCES] = (json.dumps(sources, ensure_ascii=False, indent=2)+'\n').encode()
        writes[ROOT / 'images/memo-cars/camaro-garage56.webp'] = raw
        memo=MEMO.read_text(encoding='utf-8')
        entry='  ["camaro-garage56", "Chevrolet Camaro ZL1 (Garage 56)"],'
        if entry not in memo:
            memo=replace_once(memo,'  ["porsche-gte", "Porsche 911 RSR-19"],','  ["porsche-gte", "Porsche 911 RSR-19"],\n'+entry)
        writes[MEMO]=memo.encode()
        pending=pending_update(pending,'LMU_PENDING_CAR_ARTWORK',[])
    writes[PENDING]=pending.encode()
    # Validate all inputs and prepare all outputs before writing any file.
    for path, data in writes.items():
        path.write_bytes(data)
        print(path.relative_to(ROOT))
    print('Run npm run check and review the visual result before committing.')

if __name__ == '__main__':
    main()
