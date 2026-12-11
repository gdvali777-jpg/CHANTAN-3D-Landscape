import { addLangs } from './i18n-rtl.js';
// Chantan by Biograpi Living. Measurements and wording for the site live in this file.
// Counts and heights are from the info card (14_Info-Card). Two blocks share one ground floor:
// block A, the 18-storey tower on Mayakovsky St, and block B, the 8-storey wing on Metreveli St.
// Parking and commercial space are not part of this site.

export const PROJECT = {
  id: 'chantan',
  commitMeta: 'chantan-commit',
  storage: {
    lang: 'chantan-lang',
    overview: 'chantan-overview',
    chunk: 'chantan-chunk-reload',
  },
  siteUrl: 'https://chantan.biograpi.ge/',
  name: { ka: 'შანტანი', en: 'Chantan', ru: 'Шантан' },
  brandLine: { ka: 'ბიოგრაფი ლივინგ', en: 'Biograpi Living', ru: 'Биографи Ливинг' },
  // The default block (the tower). Every block is listed in `blocks`.
  block: { id: 'A' },
  blocks: [
    { id: 'A', top: 18, name: { ka: 'ბლოკი A', en: 'Block A', ru: 'Блок A' }, storeys: { ka: '18 სართული', en: '18 storeys', ru: '18 этажей' } },
    { id: 'B', top: 8, name: { ka: 'ბლოკი B', en: 'Block B', ru: 'Блок B' }, storeys: { ka: '8 სართული', en: '8 storeys', ru: '8 этажей' } },
  ],
  geometry: {
    aboveGround: 18,
    belowGround: 2,
    structuralHeightM: 64.83,
    residentialFrom: 2,
    residentialTo: 18,
    apartmentsPerFloor: 7,
    // Floor to floor follows the drone shots (11_Drone View by Floor to Floor), taken 3.3 m apart.
    // Floor 2 at 5.10 m puts block B's roof near the +28.40 terrace level on the info card.
    floorToFloorM: 3.3,
    firstResidentialElevationM: 5.1,
    ceilingM: 3.0,
    podiumTopM: 5.1,
  },
  podium: {
    commercialM2: 1157.66,
    commercial: 'ground',
  },
  // Floor plates from 01_Floor and Apartment Plans 2D.
  plates: { P1: [2, 3, 4, 5, 6, 7, 8], P2: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18] },
  map: {
    lat: 41.72346788,
    lng: 44.78746119,
    // The info card has no map link. This opens the plot at Metreveli and Mayakovsky streets.
    google: 'https://www.google.com/maps/search/?api=1&query=41.72346788,44.78746119',
  },
  // As published on biograpi.ge (project page).
  address: {
    ka: 'ვ. მაიაკოვსკის ქ. N1ა/N3 და ს. მეტრეველის ქ. N9, დიდუბე, თბილისი',
    en: 'V. Mayakovsky St. N1a/N3 and S. Metreveli St. N9, Didube, Tbilisi',
    ru: 'ул. В. Маяковского N1а/N3 и ул. С. Метревели N9, Дидубе, Тбилиси',
  },
  contact: {
    phone: '0322 500 505',
    tel: 'tel:+995322500505',
    whatsappPhone: '577 35 35 81',
    whatsapp: 'https://api.whatsapp.com/send?phone=995577353581',
  },
  // The lead form stays the existing stub. Nothing is posted until a URL is set on purpose.
  lead: { url: '' },
};

export const BLOCK_IDS = PROJECT.blocks.map((b) => b.id);
export const blockInfo = (id) => PROJECT.blocks.find((b) => b.id === id) || null;
export const blockTop = (id) => blockInfo(id)?.top ?? PROJECT.geometry.residentialTo;

export function floorElevation(floor) {
  const g = PROJECT.geometry;
  if (floor >= g.residentialFrom && floor <= g.residentialTo) {
    return Math.round((g.firstResidentialElevationM + (floor - g.residentialFrom) * g.floorToFloorM) * 100) / 100;
  }
  if (floor === 1) return 0;
  return null;
}

export function floorTop(floor) {
  const g = PROJECT.geometry;
  const base = floorElevation(floor);
  if (base == null) return null;
  if (floor < g.residentialTo) return floorElevation(floor + 1);
  return Math.round((base + g.ceilingM) * 100) / 100;
}

export function plateOf(floor) {
  const f = Number(floor);
  return Object.keys(PROJECT.plates).find((k) => PROJECT.plates[k].includes(f)) || null;
}

addLangs(PROJECT);
