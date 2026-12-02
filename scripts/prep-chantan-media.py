#!/usr/bin/env python3
"""Turn the Chantan Marketing & Sales files into web media under public/.

Usage: python3 -I scripts/prep-chantan-media.py <folder holding the "10. Marketing & Sales" tree>

Only resized WebP copies, a re-encoded film and the sales PDFs are written to the repo.
Originals stay on SharePoint. Parking (15_Sales/PARKINGS, 16_Parking) is never read.
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parents[1]
PUB = ROOT / 'public'
SRC = Path(sys.argv[1])
NAME_EN = {
    'მარაო': 'marao', 'არიფანა': 'aripana', 'დაირა': 'daira', 'მარგარიტა': 'margarita', 'ფიროსმანი': 'pirosmani',
    'ყოჩი': 'qochi', 'ტურფა': 'turpa', 'დარაია': 'daraia', 'ვარდი': 'vardi', 'ქოლგა': 'kolga', 'ბორანი': 'borani',
    'კალო': 'kalo', 'ნიკალა': 'nikala', 'შავი ლომი': 'shavi-lomi', 'ნატურმორტი': 'naturmorti', 'გრენა': 'grena',
    'ყვითელი ლომი': 'kviteli-lomi', 'მოარი': 'moari', 'მეთევზე': 'metevze', 'ეპოსი': 'eposi', 'ირემი': 'iremi',
}


def webp(im, out, max_w, max_h=None, q=80):
    im = im.convert('RGB')
    im.thumbnail((max_w, max_h or max_w * 4), Image.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, 'WEBP', quality=q, method=6)
    return list(im.size)


def renders():
    out = PUB / 'renders'
    base = SRC / '08_Exterior Renders' / '2026.05.05_Chantan Final Exterior Renders'
    sizes = {}
    # Hero: C2 (day) and C2_Dusk share one camera, so the floor bands fit both.
    for key, name in (('hero', 'C2.jpg'), ('hero-night', 'C2_Dusk.jpg')):
        im = Image.open(base / name)
        sizes[key] = webp(im, out / f'{key}.webp', 1600, 2000, 82)
        webp(im, out / f'{key}-1280.webp', 1024, 1280, 80)
        webp(im, out / f'{key}-thumb.webp', 320, 400, 70)
    for key, rel in (('ext-01', base / 'C4.jpg'), ('ext-02', base / 'C12.jpg'), ('ext-03', base / 'C3 .jpg'),
                     ('ext-04', base / 'C10.jpg'), ('ext-05', base / 'C14.jpg'), ('ext-06', base / 'C1.jpg'),
                     ('ext-07', base / 'C13.jpg'), ('ext-08', SRC / '09_Exterior Photomontage' / 'Chantan_Views-2.jpg')):
        im = Image.open(rel)
        sizes[key] = webp(im, out / f'{key}.webp', 1600, 1600, 80)
        webp(im, out / f'{key}-960.webp', 960, 960, 78)
        webp(im, out / f'{key}-thumb.webp', 360, 360, 70)
    return sizes


def lobby():
    shots = []
    for i, name in enumerate(('Lobby1.jpg', 'Lobby2.jpg', 'Lobby3.jpg', 'Lobby11.jpg', 'Hallway1.png', 'Hallway2.png')):
        p = SRC / '07_Lobby & Hallway' / name
        w, h = webp(Image.open(p), PUB / 'lobby' / f'{i + 1:02d}.webp', 1600, 2134, 80)
        shots.append({'file': f'lobby/{i + 1:02d}.webp', 'n': str(i + 1), 'w': w, 'h': h, 'hallway': name.startswith('Hallway')})
    return shots


def plans():
    """3D plan PNGs and 2D plan PDFs per plate (P1 floors 2–8, P2 floors 9–18) and apartment name."""
    found = {}
    for plate, d3, d2 in (('P1', 'სართული 2-8', 'Typical 2-8 level'), ('P2', 'სართული 9-18', 'Typical 9-18 level')):
        for p3 in sorted((SRC / '02_Floor and Apartment Plans 3D' / d3).glob('*.png')):
            m = re.match(r'(\d+) (.+)\.png$', p3.name)
            if not m or m.group(2) not in NAME_EN:
                continue
            ka = m.group(2); en = NAME_EN[ka]
            webp(Image.open(p3), PUB / 'plans' / '3d' / f'{plate}-{en}.webp', 1400, 1400, 80)
            found.setdefault(plate, {}).setdefault(ka, {})['plan_3d'] = f'plans/3d/{plate}-{en}.webp'
        for p2 in sorted((SRC / '01_Floor and Apartment Plans 2D' / d2).glob('*.pdf')):
            m = re.match(r'(\d+) (.+)\.pdf$', p2.name)
            if not m or m.group(2) not in NAME_EN:
                continue
            ka = m.group(2); en = NAME_EN[ka]
            with tempfile.TemporaryDirectory() as tmp:
                subprocess.run(['pdftoppm', '-png', '-r', '110', '-singlefile', str(p2), f'{tmp}/p'], check=True)
                webp(Image.open(f'{tmp}/p.png'), PUB / 'plans' / '2d' / f'{plate}-{en}.webp', 1100, 1500, 82)
            found.setdefault(plate, {}).setdefault(ka, {})['plan_2d'] = f'plans/2d/{plate}-{en}.webp'
    return found


def drone():
    """11_Drone View by Floor to Floor. Shot n is taken from floor n + 1.
    Block A (tower): North_Left and West for every floor, South_Left for floors 2–8.
    Block B (wing): North_Centre, North_Right and South_Right, floors 2–8."""
    base = SRC / '11_Drone View by Floor to Floor'
    sets = {'A': (('North', 'North_Left', 'N', 'L'), ('West', 'West', 'W', ''), ('South', 'South_Left', 'S', 'L')),
            'B': (('North', 'North_Centre', 'N', 'C'), ('North', 'North_Right', 'N', 'R'), ('South', 'South_Right', 'S', 'R'))}
    out = {}
    for blk, groups in sets.items():
        for folder, prefix, d, side in groups:
            for p in sorted((base / folder).glob(f'{prefix}_*.jpg')):
                m = re.match(rf'{prefix}_(\d+)_([\d.]+)m\.jpg$', p.name)
                if not m:
                    continue
                floor = int(m.group(1)) + 1
                rel = f'drone/{blk}/{floor:02d}-{d}{side}.webp'
                webp(Image.open(p), PUB / rel, 1600, 1600, 74)
                out.setdefault(blk, {}).setdefault(str(floor), []).append({'dir': d, 'side': side, 'file': rel, 'height_m': float(m.group(2))})
    (PUB / 'data' / 'drone-views.json').write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8')
    return {k: len(v) for k, v in out.items()}


def sales_pdfs(apartments):
    """15_Sales: one PDF per floor and one per apartment, copied under plain names."""
    floors, units = {}, {}
    dest = PUB / 'plans' / 'sales'
    dest.mkdir(parents=True, exist_ok=True)
    for p in (SRC / '15_Sales' / 'FLOORS').glob('FLOOR *.pdf'):
        n = int(re.search(r'FLOOR (\d+)', p.name).group(1))
        shutil.copyfile(p, dest / f'floor-{n:02d}.pdf')
        floors[str(n)] = f'plans/sales/floor-{n:02d}.pdf'
    for p in (SRC / '15_Sales' / 'APARTAMENTS').glob('FLOOR */*.pdf'):
        n = int(re.match(r'(\d+)-', p.name).group(1))
        shutil.copyfile(p, dest / f'unit-{n:03d}.pdf')
        units[str(n)] = f'plans/sales/unit-{n:03d}.pdf'
    by_block = {}
    for a in apartments:
        b = by_block.setdefault(a['block'], {'floors': {}, 'units': {}})
        if str(a['floor']) in floors:
            b['floors'][str(a['floor'])] = floors[str(a['floor'])]
        if a['number'] in units:
            b['units'][a['number']] = units[a['number']]
    (PUB / 'data' / 'plan-pdfs.json').write_text(json.dumps(by_block, ensure_ascii=False), encoding='utf-8')
    return {'floors': len(floors), 'units': len(units)}


def interiors():
    """05_Interior Renders: illustrative photos per apartment kind, the same for both blocks."""
    base = SRC / '05_Interior Renders (Studion, 1BD, 2BD)' / 'Apartment Renders'
    kinds = {'studio': 'Studio', '1br': '1 Bedroom', '2br': '2 Bedroom'}
    index = {}
    for kind, folder in kinds.items():
        files = sorted((base / folder).iterdir(), key=lambda p: [int(x) for x in re.findall(r'\d+', p.stem)] or [0])
        for i, p in enumerate(files):
            rel = f'interiors/{kind}-{i + 1:02d}.webp'
            webp(Image.open(p), PUB / rel, 1600, 1600, 78)
            index.setdefault(kind, []).append(rel)
    (PUB / 'data' / 'interiors.json').write_text(json.dumps({'A': index, 'B': index}, ensure_ascii=False), encoding='utf-8')
    return {k: len(v) for k, v in index.items()}


def video():
    src_mp4 = SRC / '10_Exterior Video' / 'Chantan_Final Exterior VIdeo.mp4'
    out = PUB / 'video'
    out.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(src_mp4), '-vf', 'scale=1280:-2', '-c:v', 'libx264',
                    '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', str(out / 'exterior.mp4')], check=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', '3', '-i', str(out / 'exterior.mp4'), '-frames:v', '1', str(out / 'poster.png')], check=True)
    webp(Image.open(out / 'poster.png'), out / 'exterior-poster.webp', 1280, 1280, 78)
    (out / 'poster.png').unlink()
    return (out / 'exterior.mp4').stat().st_size


def main():
    apts = json.loads((PUB / 'data' / 'apartments.json').read_text(encoding='utf-8'))['apartments']
    report = {'renders': renders(), 'lobby': lobby(), 'plans': plans(), 'drone': drone(), 'sales': sales_pdfs(apts),
              'interiors': interiors(), 'video': video()}
    (PUB / 'data' / 'media-index.json').write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    print(json.dumps({k: (len(v) if isinstance(v, (dict, list)) else v) for k, v in report.items()}))


if __name__ == '__main__':
    main()
