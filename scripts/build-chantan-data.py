#!/usr/bin/env python3
"""Build public/data/apartments.json for Chantan.

Inputs (read-only, passed as arguments):
  1. the biograpi.ge page data of /ka/ch/apartments (apartment catalogue and floor drawings)
  2. the saved Overpass response (osm_context.json), for the construction plot outline

Only residential rows (property_type = ბინა) are used. Parking is never written.
Prices are kept only for available apartments. No client data exists in the source.

Usage: python3 -I scripts/build-chantan-data.py site_ch_apartments.json osm_context.json
"""
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'data' / 'apartments.json'
SNAPSHOT = {'date': '2026-12-02', 'time': '21:38'}
PLOT_WAY = 1292122978

sys.path.insert(0, str(ROOT / 'scripts'))
from geom import parse_path, parse_points, area, centroid, hull  # noqa: E402

STATUS = {17: 'available', 18: 'reserved', 19: 'sold'}
KIND = {52: ('studio', 0), 10: ('1br', 1), 6: ('2br', 2), 11: ('3br', 3)}
# Apartment names (Pirosmani paintings and Georgian words). English and Russian are transliterations.
NAME = {
    'მარაო': ('Marao', 'Марао'), 'არიფანა': ('Aripana', 'Арифана'), 'დაირა': ('Daira', 'Даира'),
    'მარგარიტა': ('Margarita', 'Маргарита'), 'ფიროსმანი': ('Pirosmani', 'Пиросмани'), 'ყოჩი': ('Qochi', 'Кочи'),
    'ტურფა': ('Turpa', 'Турпа'), 'დარაია': ('Daraia', 'Дарая'), 'ვარდი': ('Vardi', 'Варди'), 'ქოლგა': ('Kolga', 'Колга'),
    'ბორანი': ('Borani', 'Борани'), 'კალო': ('Kalo', 'Кало'), 'ნიკალა': ('Nikala', 'Никала'),
    'შავი ლომი': ('Shavi Lomi', 'Шави Ломи'), 'ნატურმორტი': ('Naturmorti', 'Натюрморти'), 'გრენა': ('Grena', 'Грена'),
    'ყვითელი ლომი': ('Kviteli Lomi', 'Квители Ломи'), 'მოარი': ('Moari', 'Моари'), 'მეთევზე': ('Metevze', 'Метевзе'),
    'ეპოსი': ('Eposi', 'Эпоси'), 'ირემი': ('Iremi', 'Иреми'),
}
# Plan order on the sales floor plans (01_Floor and Apartment Plans 2D: "N name.pdf").
ORDER_P1 = ['მარაო', 'არიფანა', 'დაირა', 'მარგარიტა', 'ფიროსმანი', 'ყოჩი', 'ტურფა', 'ვარდი', 'ქოლგა', 'ბორანი', 'კალო',
            'ნიკალა', 'შავი ლომი', 'ნატურმორტი', 'გრენა', 'ყვითელი ლომი', 'მოარი', 'მეთევზე', 'ეპოსი', 'ირემი']
ORDER_P2 = ['მარაო', 'არიფანა', 'დაირა', 'მარგარიტა', 'ფიროსმანი', 'ყოჩი', 'დარაია']
# Block A is the 18-storey tower on Mayakovsky St, block B the 8-storey wing on Metreveli St.
BLOCK_A = set(ORDER_P2) | {'ტურფა'}


def plate(floor):
    return 'P1' if floor <= 8 else 'P2'


def main():
    site, osm = sys.argv[1], sys.argv[2]
    d = json.load(open(site, encoding='utf-8'))
    cat = d['apartmentCatalogue']
    types = {t['id']: t for t in cat['types']}
    site_apts = {str(a['id']): a for a in cat['apartments'] if a['property_type'] == 'ბინა'}
    if len(site_apts) != 210:
        raise SystemExit(f'expected 210 apartments, got {len(site_apts)}')
    floors = d['pageData']['blocks'][0]['data']['data_bindings'][0]['binding']['data']

    # The site numbers floors from 1 for the first residential floor. The sales folders
    # (15_Sales/APARTAMENTS/FLOOR N) put apartments 61–80 on floor 5, so floor = site + 1.
    px = {}
    for f in floors:
        dr = f.get('drawing') or {}
        if not dr.get('svg'):
            continue
        fn = int(f['number']) + 1
        for tag, attrs in re.findall(r'<(path|polygon)\b([^>]*)/?>', dr['svg']):
            u = re.search(r'data-uuid="([^"]+)"', attrs)
            if not u:
                continue
            pts = parse_path(re.search(r'\sd="([^"]+)"', attrs).group(1)) if tag == 'path' else parse_points(re.search(r'points="([^"]+)"', attrs).group(1))
            a = site_apts.get(str((dr['polygons'].get(u.group(1)) or {}).get('resource_id') or ''))
            if a:
                px[str(a['id'])] = (fn, pts)
    missing = [k for k in site_apts if k not in px]
    if missing:
        raise SystemExit(f'no drawing polygon for {len(missing)} apartments')

    # The floor drawings are the same axonometric view as Libretto's: plan edges at 30 deg
    # (east-west, along Metreveli St) and 131.5 deg (north-south) in drawing pixels.
    U = (math.cos(math.radians(30)), math.sin(math.radians(30)))
    V = (math.cos(math.radians(131.5)), math.sin(math.radians(131.5)))
    det = U[0] * V[1] - U[1] * V[0]

    def ab(p):
        x, y = p
        return ((x * V[1] - y * V[0]) / det, (U[0] * y - U[1] * x) / det)

    plan = {k: [ab(p) for p in pts] for k, (fn, pts) in px.items()}
    name_of = {k: types[a['type_id']]['name'].strip() for k, a in site_apts.items()}
    # Each floor sits at its own place in the picture. Floors are lined up on the tower
    # apartments 1–6, which have the same place on every floor.
    tall = {'მარაო', 'არიფანა', 'დაირა', 'მარგარიტა', 'ფიროსმანი', 'ყოჩი'}

    def tall_centre(fn):
        cs = [centroid(plan[k]) for k in plan if px[k][0] == fn and name_of[k] in tall]
        return (sum(c[0] for c in cs) / len(cs), sum(c[1] for c in cs) / len(cs))
    centres = {fn: tall_centre(fn) for fn in {px[k][0] for k in px}}
    plan = {k: [(x - centres[px[k][0]][0], y - centres[px[k][0]][1]) for x, y in v] for k, v in plan.items()}
    # The drawings of floors 9–18 are drawn at a larger zoom than floors 2–8, so the
    # scale is taken per floor (median area ratio) and every floor is brought to floor 5's.
    def floor_mpp(fn):
        r = sorted(float(site_apts[k]['space']) / abs(area(plan[k])) for k in plan if px[k][0] == fn)
        return math.sqrt(r[len(r) // 2])
    fm = {fn: floor_mpp(fn) for fn in centres}
    mpp = fm[5]
    plan = {k: [(x * fm[px[k][0]] / mpp, y * fm[px[k][0]] / mpp) for x, y in v] for k, v in plan.items()}

    # Plot: OSM way 1292122978 (landuse=construction) at the corner of Metreveli and
    # Mayakovsky streets. Its north edge (Metreveli St) runs at a bearing of 66.1 deg.
    els = json.load(open(osm, encoding='utf-8'))['elements']
    w = next(e for e in els if e['type'] == 'way' and e['id'] == PLOT_WAY)
    g = [(p['lat'], p['lon']) for p in w['geometry']][:-1]
    lat0 = sum(a for a, _ in g) / len(g); lon0 = sum(b for _, b in g) / len(g)
    kx = 111320 * math.cos(math.radians(lat0)); ky = 110574
    ROT = 90 - 66.1  # three.js: +Y rotation turns +X toward north

    def to_local(east, north):  # plot frame: u along Metreveli (east-north-east), v toward south
        r = math.radians(ROT)
        u = east * math.cos(r) + north * math.sin(r)
        v = east * math.sin(r) - north * math.cos(r)
        return u, v
    plot_uv = [to_local((lo - lon0) * kx, (la - lat0) * ky) for la, lo in g]

    # The drawings leave gaps between apartments, so the floor comes out a little long.
    # The whole floor is fitted to the plot's north edge (72 m), less 1 m at each end,
    # with one scale for both axes so the shapes keep their proportions.
    full = [p for k in plan if px[k][0] == 5 for p in plan[k]]
    ext_u = (max(x for x, _ in full) - min(x for x, _ in full)) * mpp
    s = 70.0 / ext_u
    north_v = min(v for _, v in plot_uv[1:3])
    west_u = min(u for u, _ in plot_uv[:2])
    off_u = west_u + 1.0 - min(x for x, _ in full) * mpp * s
    off_v = north_v + 1.0 - min(y for _, y in full) * mpp * s

    def local(poly):
        out = []
        for x, y in poly:
            q = (round(x * mpp * s + off_u, 2), round(y * mpp * s + off_v, 2))
            if not out or abs(out[-1][0] - q[0]) + abs(out[-1][1] - q[1]) > 0.05:
                out.append(q)
        if len(out) > 2 and abs(out[0][0] - out[-1][0]) + abs(out[0][1] - out[-1][1]) <= 0.05:
            out.pop()
        if area(out) < 0:
            out.reverse()
        return out

    world = {k: local(v) for k, v in plan.items()}
    blk = {k: ('A' if name_of[k] in BLOCK_A else 'B') for k in world}
    # Tower centre per block: the middle of its floor-5 footprint. Outlines are stored
    # relative to that centre, in the tower's own turned frame (x along Metreveli, z south).
    centre = {}
    for b in ('A', 'B'):
        pts = [p for k in world if blk[k] == b and px[k][0] == 5 for p in world[k]]
        centre[b] = ((min(x for x, _ in pts) + max(x for x, _ in pts)) / 2, (min(z for _, z in pts) + max(z for _, z in pts)) / 2)

    def rel(poly, b):
        return [[round(x - centre[b][0], 2), round(z - centre[b][1], 2)] for x, z in poly]

    def slot(poly, span):
        c = centroid(poly)
        ang = math.atan2(c[1], c[0]) % math.tau
        mid = ang / math.tau
        return {'from': round((mid - span / 2) % 1, 4), 'to': round((mid + span / 2) % 1, 4)}

    def facing(poly):
        # Which side the apartment faces: compass direction from the tower centre.
        c = centroid(poly)
        r = math.radians(ROT)
        east = c[0] * math.cos(r) + c[1] * math.sin(r)
        north = c[0] * math.sin(r) - c[1] * math.cos(r)
        b = (math.degrees(math.atan2(east, north)) + 360) % 360
        return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][int((b + 22.5) // 45) % 8]

    media = ROOT / 'public' / 'data' / 'media-index.json'
    plans_idx = json.loads(media.read_text(encoding='utf-8')).get('plans', {}) if media.exists() else {}
    types_out, seen, apartments = [], {}, []
    for k, a in sorted(site_apts.items(), key=lambda kv: (px[kv[0]][0], int(kv[1]['number']))):
        fn = px[k][0]; no = int(a['number']); name = name_of[k]; b = blk[k]; pl = plate(fn)
        order = ORDER_P1 if pl == 'P1' else ORDER_P2
        if name not in order:
            raise SystemExit(f'{name} not on plate {pl}')
        pos = order.index(name) + 1
        t = types[a['type_id']]
        kind, beds = KIND[t['type_id']]
        status = STATUS.get(a['status_id'])
        if not status:
            raise SystemExit(f'unknown status {a["status_id"]} on {no}')
        poly = rel(world[k], b)
        per_floor = sum(1 for x in site_apts if px[x][0] == fn and blk[x] == b)
        sl = slot(poly, 1 / per_floor)
        side = facing(poly)
        rooms = {kk.strip(): float(v) for kk, v in (t.get('extra_attributes') or {}).items() if re.fullmatch(r'[\d.]+', str(v).strip())}
        tkey = f'{pl}-{pos:02d}'
        if tkey not in seen:
            seen[tkey] = True
            en, ru = NAME[name]
            types_out.append({
                'key': tkey, 'type_no': pos, 'plate': pl, 'block': b, 'kind': kind, 'bedrooms': beds,
                'name': {'ka': name, 'en': en, 'ru': ru},
                'area_m2': float(a['space']), 'rooms_m2': rooms,
                'orientation': side, 'slot': sl, 'outline': poly,
                'plan_2d': plans_idx.get(pl, {}).get(name, {}).get('plan_2d'),
                'plan_3d': plans_idx.get(pl, {}).get(name, {}).get('plan_3d'),
            })
        apt = {
            'id': f'{b}-{fn:02d}-{no:03d}', 'block': b, 'floor': fn, 'number': str(no),
            'position': pos, 'type_key': tkey, 'area_m2': float(a['space']),
            'status': status, 'orientation': side, 'slot': sl, 'outline': poly,
            'source': f'biograpi.ge-{SNAPSHOT["date"]}',
        }
        if status == 'available':
            price = float(a['price']) if a.get('price') else None
            if not price:
                raise SystemExit(f'available apartment {no} has no price')
            apt['price_usd'] = price
            ppm = str(a.get('price_per_m2') or '').split('|')[0]
            if ppm:
                apt['price_per_m2_usd'] = float(ppm)
        apartments.append(apt)

    shafts = {}
    for b in ('A', 'B'):
        shafts[b] = hull([p for x in apartments if x['block'] == b and x['floor'] == 5 for p in x['outline']])
    r = math.radians(ROT)

    def world_xz(u, v):  # plot frame -> scene x (east), z (south)
        east = u * math.cos(r) + v * math.sin(r)
        north = u * math.sin(r) - v * math.cos(r)
        return round(east, 2), round(-north, 2)
    out = {
        'schema_version': 2,
        'meta': {
            'project': 'Chantan by Biograpi Living',
            'updated': SNAPSHOT['date'],
            'floor_height_m': 3.3,
            'floor_2_elevation_m': 5.1,
            'residential_floors': [2, 18],
            'notes': [
                '210 apartments: block A (18 storeys, Mayakovsky St) has 7 on each of floors 2–18; block B (8 storeys, Metreveli St) has 13 on each of floors 2–8.',
                f'Status and list price are the biograpi.ge snapshot of {SNAPSHOT["date"]} {SNAPSHOT["time"]} Asia/Tbilisi. Prices are stored only for available apartments.',
                'Parking and commercial space are not part of this site.',
                'Plates: P1 floors 2–8 (20 apartments, plan numbers 1–20), P2 floors 9–18 (7 apartments, plan numbers 1–7).',
                'Outlines are the public biograpi.ge floor-drawing polygons, taken out of their axonometric view onto plan axes and fitted to the construction plot (OSM way 1292122978). They show where each apartment is, not its surveyed shape.',
            ],
            'site_snapshot': {**SNAPSHOT, 'note': 'Sold and reserved prices are omitted.'},
            'origin': [lat0, lon0], 'rot_deg': ROT, 'metres_per_unit': round(mpp * s, 5),
            'axonometric_axes_deg': [30, 131.5],
        },
        'blocks': [
            {'id': 'A', 'name': {'ka': 'ბლოკი A', 'en': 'Block A', 'ru': 'Блок A'}, 'floors': 18, 'residential_floors': [2, 18],
             'has_data': True, 'apartments_per_floor': 7, 'shaft': shafts['A'], 'centre': world_xz(*centre['A'])},
            {'id': 'B', 'name': {'ka': 'ბლოკი B', 'en': 'Block B', 'ru': 'Блок B'}, 'floors': 8, 'residential_floors': [2, 8],
             'has_data': True, 'apartments_per_floor': 13, 'shaft': shafts['B'], 'centre': world_xz(*centre['B'])},
        ],
        'types': types_out,
        'apartments': apartments,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(len(apartments), Counter((a['block'], a['status']) for a in apartments), 'scale', round(mpp * s, 4), 'fit', round(s, 3), 'centres', out['blocks'][0]['centre'], out['blocks'][1]['centre'])


if __name__ == '__main__':
    main()
