# Chantan by Biograpi Living

Interactive 3D site for Chantan, in Didube, Tbilisi, at V. Mayakovsky St. N1a/N3 and S. Metreveli St. N9, across from Mushtaidi Garden.

- Block `A`: the 18-storey tower on Mayakovsky St, 7 apartments on each of floors 2–18
- Block `B`: the 8-storey wing on Metreveli St, 13 apartments on each of floors 2–8
- 210 apartments in all. Parking is not part of this site. The ground floor (commercial) is a label only.
- Languages: Georgian, English, and Russian

The site is meant for [https://chantan.biograpi.ge/](https://chantan.biograpi.ge/). `public/CNAME` is that domain. It replaces the earlier 360° site ([CHANTAN-360](https://github.com/gdvali777-jpg/CHANTAN-360)), whose two drone panoramas the 360° button still shows from `gdvali777-jpg.github.io/CHANTAN-360/`.

Built from the Libretto site ([LIBRETTO-3D-Landscape](https://github.com/gdvali777-jpg/LIBRETTO-3D-Landscape)), which came from the Gardani and Hisni sites.

Sales phone: 0322 500 505 (`tel:+995322500505`). WhatsApp: [https://api.whatsapp.com/send?phone=995577353581](https://api.whatsapp.com/send?phone=995577353581).

## Run locally

```bash
npm ci
npm run dev
```

Vite uses `base: '/'`. Open [http://localhost:5173/](http://localhost:5173/). GTM loads only on chantan.biograpi.ge.

## Deploy

Pushes to `main`, and manual runs from the Actions tab, build the site and upload `dist/` to GitHub Pages (`.github/workflows/pages.yml`). On the repository, **Settings → Pages → Source** is **GitHub Actions**.

## Data

| Output | Script | Source |
| --- | --- | --- |
| `public/data/apartments.json` | `scripts/build-chantan-data.py` | biograpi.ge `/ka/ch/apartments` (status, list price, areas, floor drawings), snapshot 2 Dec 2026 21:38 |
| `public/data/context.json` | `scripts/prep-chantan-context.py` | OpenStreetMap extract, 720 m around the construction plot (OSM way 1292122978) |
| `public/data/isometry-floors.json` | `scripts/prep-chantan-isometry.py` | biograpi.ge block drawing |
| renders, lobby, plans, drone, video, sales PDFs, interiors | `scripts/prep-chantan-media.py` | SharePoint Design Development / 03. Chantan / 10. Marketing & Sales |

Run `build-chantan-data.py` before `prep-chantan-context.py`: the two towers come from the apartment footprints. Prices are stored only for available apartments. The source holds no client data.

What is approximate:

- Apartment outlines come from the public floor drawings, an axonometric view. They are projected onto plan axes and fitted to the plot. They show where each apartment is, not its surveyed shape.
- Floor levels: floor 2 at 5.10 m and 3.30 m floor to floor (drone shots 3.3 m apart).
- The site counts the first residential floor as 1. Here floors follow the sales folders: the site floor + 1.

## UI

Explorer: block, then floor, then apartment. The apartment card shows the 2D/3D plan, area, type, status, a price only when the apartment is available, the drone photos from that floor and block, the official floor and apartment PDFs, and illustrative interiors for the apartment kind. The project panel has the lobby and hallway renders, the exterior film, renders and the facts for each block.

The landing still is the C2 street render (day and dusk). Floors of block A are cut along its three vertical facade edges; block B is the red wing on the left, floors 2–8. Each floor band is green for the share of free apartments and red for the rest.

Deep links: `?view=block&tower=A`, `?view=floor&tower=B&floor=5`, `?apt=A-14-182`, `?lang=ka|en|ru`, `?view=3d`, `?light=night`.

## Tests

```bash
npm run test:data
npx playwright test --config=playwright.smoke.config.js
```
