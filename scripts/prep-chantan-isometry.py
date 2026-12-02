#!/usr/bin/env python3
"""Facade drawing for the isometry view, from the public biograpi.ge block page.

Usage: python3 -I scripts/prep-chantan-isometry.py site_ch_apartments.json site_block_facade.webp

The block drawing on /ka/ch/apartments has one shape per floor over the block picture.
The site counts floors from 1 for the first residential floor, so floor = site + 1.
Floors 2–8 span both blocks and are filed under block A, the tower. Shapes keep the drawing's own viewBox, so they sit on the picture.
"""
import json
import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PUB = ROOT / 'public'


def main():
    doc = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    binding = doc['pageData']['blocks'][0]['data']['data_bindings']
    floors = {str(f['id']): int(f['number']) + 1 for f in binding[0]['binding']['data'] if 0 < int(f['number']) < 18}
    block = binding[1]['binding']['data'][0]
    svg = block['drawing']['svg']
    polys = block['drawing']['polygons']
    vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
    out = []
    for tag, attrs in re.findall(r'<(path|polygon)\b([^>]*)/?>', svg):
        u = re.search(r'data-uuid="([^"]+)"', attrs)
        if not u or u.group(1) not in polys:
            continue
        floor = floors.get(str(polys[u.group(1)].get('resource_id')))
        if floor is None:
            continue
        if tag == 'path':
            d = re.search(r'\sd="([^"]+)"', attrs).group(1)
        else:
            pts = re.search(r'points="([^"]+)"', attrs).group(1).split()
            d = 'M' + 'L'.join(f'{pts[i]},{pts[i + 1]}' for i in range(0, len(pts), 2)) + 'Z'
        out.append({'block': 'A', 'floor': floor, 'd': d})
    out.sort(key=lambda f: -f['floor'])
    im = Image.open(sys.argv[2]).convert('RGB')
    im.thumbnail((1600, 1700), Image.LANCZOS)
    w, h = im.size
    im.save(PUB / 'renders' / 'chantan-facade.webp', 'WEBP', quality=82, method=6)
    data = {'image': 'renders/chantan-facade.webp', 'w': w, 'h': h, 'viewBox': vb, 'floors': out, 'roofs': [], 'badges': [],
            'source': 'biograpi.ge /ka/ch/apartments block drawing'}
    (PUB / 'data' / 'isometry-floors.json').write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    print(len(out), 'floors', sorted(f['floor'] for f in out), (w, h), vb)


if __name__ == '__main__':
    main()
