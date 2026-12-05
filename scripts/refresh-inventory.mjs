#!/usr/bin/env node
/*
 * Refresh apartment status and price in public/data/apartments.json from the Bitrix24 catalog.
 *
 * Only `status`, `price_usd` and `price_per_m2_usd` (plus the snapshot date) change.
 * Area, geometry, plans, types and positions are never touched. Area changes are always zero.
 *
 * Matching is the 2026-12-05 11:55 catalog rule:
 *   section name CHANTANI (and its child sections),
 *   product type ფართის ტიპი = ბინა (apartment),
 *   match the site apartment by floor and number,
 *   every site apartment matched exactly once.
 * Prices are published only for available apartments. Sold, reserved, NFS and queue
 * apartments keep no price. No deal id is read or written.
 *
 * Sources:
 *   --from-bitrix          read the catalog over Bitrix REST (env BITRIX_WEBHOOK_URL, list/get only)
 *   --from-file <rows.json> rows: [{ floor, number, status, price }]
 * Options:
 *   --dry-run              print the changes, write nothing
 *   --date YYYY-MM-DD      snapshot date (default: today in Asia/Tbilisi)
 *   --max-change <0..1>    abort when more than this share of statuses changes at once (default 0.25)
 *
 * The file is written only when every site apartment is matched exactly once, every status
 * is known, and every available apartment has a positive price. Otherwise nothing is written.
 * Never call Bitrix from the browser and never commit the webhook URL.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const DATA_FILE = new URL('../public/data/apartments.json', import.meta.url);
export const SECTION_NAME = 'CHANTANI';
export const APARTMENT_TYPE = 'ბინა';
export const STATUS = {
  'თავისუფალი': 'available', 'დაჯავშნილი': 'reserved', 'გაყიდული': 'sold', 'ჯავშნის რიგი': 'queue', NFS: 'nfs',
  free: 'available', available: 'available', reserved: 'reserved', sold: 'sold', queue: 'queue', nfs: 'nfs',
};
// Catalog property names. A loose match finds the field; the exact name wins when
// several properties share the same word (სართულის გეგმა is not the floor).
export const PROP_MATCH = {
  status: /სტატუს/i,
  floor: /სართულ/i,
  number: /ბინის\s*ნომერ/i,
  type: /ფართის\s*ტიპ/i,
};
export const PROP_NAME = {
  status: 'სტატუსი',
  floor: 'სართული',
  number: 'ბინის ნომერი',
  type: 'ფართის ტიპი',
};
const READ_METHODS = new Set([
  'crm.productsection.list',
  'crm.product.list',
  'crm.product.property.list',
  'crm.product.property.get',
]);

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const floorNumberKey = (floor, number) => `${Number(floor)}|${Number(String(number).trim())}`;
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(new Date());
export const tbilisiTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());

export function mapStatus(raw) {
  const text = String(raw ?? '').trim();
  return STATUS[text] || STATUS[text.toLowerCase()] || null;
}

/** One decimal when the value is a whole number, matching apartments.json (143820.0, 138720.5). */
export function formatCatalogNumber(n) {
  const v = Math.round(Number(n) * 100) / 100;
  if (!Number.isFinite(v)) throw new Error('bad catalog number');
  if (Number.isInteger(v)) return `${v}.0`;
  return v.toFixed(2).replace(/0$/, '');
}

export function snapshotStamp(dateOpt) {
  if (dateOpt) return { date: dateOpt, time: null };
  return { date: today(), time: tbilisiTime() };
}

/** Apply catalog rows to the data document. Returns { doc, changes, errors } and never mutates the input. */
export function applyInventory(input, rows, { date, maxChange = 0.25 } = {}) {
  const doc = structuredClone(input);
  const errors = [];
  const site = new Map();
  for (const a of doc.apartments) {
    const key = floorNumberKey(a.floor, a.number);
    if (!Number.isInteger(Number(a.floor)) || !Number.isInteger(Number(a.number))) {
      errors.push(`bad site floor/number ${a.id}`);
      continue;
    }
    if (site.has(key)) errors.push(`site floor and number repeat: ${key}`);
    else site.set(key, a);
  }
  const seen = new Set();
  const updates = [];
  for (const r of rows) {
    const floor = Number(r.floor);
    const number = Number(String(r.number ?? '').trim());
    if (!Number.isInteger(floor) || !Number.isInteger(number)) {
      errors.push(`bad floor/number ${r.floor}/${r.number}`);
      continue;
    }
    const key = floorNumberKey(floor, number);
    const apt = site.get(key);
    if (!apt) { errors.push(`not on the site: floor ${floor} number ${number}`); continue; }
    if (seen.has(apt.id)) { errors.push(`duplicate: ${apt.id}`); continue; }
    seen.add(apt.id);
    const status = mapStatus(r.status);
    if (!status) { errors.push(`unknown status "${r.status}" for ${apt.id}`); continue; }
    const raw = r.price === '' || r.price == null ? null : Number(r.price);
    const currency = r.currency ? String(r.currency).trim().toUpperCase() : '';
    if (status === 'available') {
      if (currency && currency !== 'USD') { errors.push(`non-USD price for ${apt.id}`); continue; }
      if (!(raw > 0)) { errors.push(`available without price: ${apt.id}`); continue; }
    }
    updates.push({ id: apt.id, status, price: raw == null ? null : Math.round(raw), raw });
  }
  for (const apt of site.values()) if (!seen.has(apt.id)) errors.push(`missing in Bitrix: ${apt.id}`);
  if (errors.length) return { doc: input, changes: [], errors };

  const changes = [];
  let statusChanges = 0;
  for (const u of updates) {
    const a = doc.apartments.find((x) => x.id === u.id);
    const before = { status: a.status, price: a.price_usd ?? null };
    // Prices are published for available apartments only (sold, reserved, NFS and queue are omitted).
    let price = u.status === 'available' ? u.price : null;
    // Sub-dollar differences are rounding (e.g. 138720.50), not a price change.
    if (price != null && before.price != null && Math.abs(before.price - u.raw) <= 0.5) price = before.price;
    if (before.status === u.status && before.price === price) continue;
    a.status = u.status;
    if (price == null) { delete a.price_usd; delete a.price_per_m2_usd; }
    else { a.price_usd = price; a.price_per_m2_usd = Math.round((price / a.area_m2) * 100) / 100; }
    if (before.status !== a.status) statusChanges++;
    changes.push({
      id: u.id,
      from: before,
      to: { status: a.status, price, perM2: a.price_per_m2_usd ?? null },
    });
  }
  if (statusChanges > site.size * maxChange) {
    return {
      doc: input,
      changes,
      errors: [`${statusChanges} of ${site.size} statuses changed at once (limit ${Math.round(maxChange * 100)}%); refusing. Re-run with --max-change if this is expected.`],
    };
  }
  if (changes.length) {
    const stamp = snapshotStamp(date);
    doc.meta.updated = stamp.date;
    if (doc.meta.site_snapshot) {
      doc.meta.site_snapshot.date = stamp.date;
      if (stamp.time) doc.meta.site_snapshot.time = stamp.time;
      else delete doc.meta.site_snapshot.time;
    }
    if (Array.isArray(doc.meta.notes)) {
      doc.meta.notes = doc.meta.notes.map((note) => note.replace(
        /snapshot of \d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?/,
        `snapshot of ${stamp.date}${stamp.time ? ` ${stamp.time}` : ''}`,
      ));
    }
  }
  return { doc, changes, errors: [] };
}

const PRICE_FIELDS = /,"price_usd":-?\d+(?:\.\d+)?,"price_per_m2_usd":-?\d+(?:\.\d+)?/;

function spanOfId(text, id) {
  const marker = `"id":"${id}"`;
  const at = text.indexOf(marker);
  if (at < 0) throw new Error(`apartment ${id} is not in the data file`);
  let start = at;
  while (start > 0 && text[start] !== '{') start--;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return [start, i + 1];
    }
  }
  throw new Error(`apartment ${id} object did not end`);
}

function patchApartment(text, change) {
  const [start, end] = spanOfId(text, change.id);
  let obj = text.slice(start, end);
  if (!/"status":"[^"]*"/.test(obj)) throw new Error(`no status field for ${change.id}`);
  obj = obj.replace(/"status":"[^"]*"/, `"status":"${change.to.status}"`);
  if (change.to.price == null) {
    obj = obj.replace(PRICE_FIELDS, '');
  } else {
    const usd = formatCatalogNumber(change.to.price);
    const per = formatCatalogNumber(change.to.perM2);
    const fields = `,"price_usd":${usd},"price_per_m2_usd":${per}`;
    if (PRICE_FIELDS.test(obj)) obj = obj.replace(PRICE_FIELDS, fields);
    else if (obj.endsWith('}')) obj = `${obj.slice(0, -1)}${fields}}`;
    else throw new Error(`cannot write price for ${change.id}`);
  }
  if (PRICE_FIELDS.test(obj) && change.to.price == null) throw new Error(`price left on ${change.id}`);
  return text.slice(0, start) + obj + text.slice(end);
}

function patchMeta(text, stamp) {
  let next = text;
  const updated = next.replace(/"updated":"\d{4}-\d{2}-\d{2}"/, `"updated":"${stamp.date}"`);
  if (updated === next) throw new Error('snapshot date was not written');
  next = updated;
  if (stamp.time) {
    const snapped = next.replace(
      /"site_snapshot":\{"date":"\d{4}-\d{2}-\d{2}","time":"[^"]*"/,
      `"site_snapshot":{"date":"${stamp.date}","time":"${stamp.time}"`,
    );
    if (snapped === next) throw new Error('snapshot clock was not written');
    next = snapped;
  } else {
    const snapped = next.replace(
      /"site_snapshot":\{"date":"\d{4}-\d{2}-\d{2}","time":"[^"]*",/,
      `"site_snapshot":{"date":"${stamp.date}",`,
    );
    if (snapped === next) throw new Error('snapshot date was not written');
    next = snapped;
  }
  const noted = next.replace(
    /snapshot of \d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?/,
    `snapshot of ${stamp.date}${stamp.time ? ` ${stamp.time}` : ''}`,
  );
  if (noted === next) throw new Error('snapshot note was not written');
  return noted;
}

/** Rewrite status, price and the snapshot stamp without reformatting the rest of the file. */
export function patchInventoryText(raw, changes, stamp) {
  if (!changes.length) return raw;
  let text = raw;
  for (const change of changes) text = patchApartment(text, change);
  return patchMeta(text, stamp);
}

// ---------- Bitrix REST (read-only) ----------
const propValue = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return propValue(v[0]);
  if (typeof v === 'object') return v.value ?? v.VALUE ?? '';
  return v;
};

const scrub = (message, hook) => {
  let text = String(message ?? '');
  if (hook) text = text.split(hook).join('***');
  return text.replace(/https?:\/\/\S+/g, '<url>');
};

async function call(base, method, params, fetchImpl) {
  if (!READ_METHODS.has(method) || !/\.(list|get)$/.test(method)) throw new Error(`refusing method ${method}`);
  const url = base.replace(/\/?$/, '/') + method + '.json';
  let res;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {}) });
  } catch (e) {
    throw new Error(scrub(`${method} failed: ${e.message}`, base));
  }
  if (!res.ok) throw new Error(scrub(`${method}: HTTP ${res.status}`, base));
  const json = await res.json();
  if (json.error) throw new Error(scrub(`${method}: ${json.error} ${json.error_description || ''}`.trim(), base));
  return json;
}

async function allPages(base, method, params, fetchImpl) {
  const rows = [];
  let start = 0;
  for (let guard = 0; guard < 200; guard++) {
    const page = await call(base, method, { ...params, start }, fetchImpl);
    const result = page.result;
    rows.push(...(Array.isArray(result) ? result : Object.values(result || {})));
    if (page.next == null) return rows;
    start = page.next;
  }
  throw new Error(`${method}: too many pages`);
}

function pickProp(props, re, label) {
  const hits = props.filter((p) => re.test(String(p.NAME || '').trim()));
  const exact = hits.filter((p) => norm(p.NAME) === norm(PROP_NAME[label]));
  if (exact.length === 1) return exact[0];
  if (hits.length === 1) return hits[0];
  throw new Error(`Bitrix property for ${label}: found ${hits.length} (${hits.map((p) => p.NAME).join(', ')})`);
}

/**
 * Read the Chantan catalog section and return apartment rows for applyInventory().
 * Only list/get methods are called. Product ids stay in memory for de-duplication and are not returned.
 */
export async function fetchBitrixRows(webhook, { fetchImpl = fetch, sectionName = SECTION_NAME } = {}) {
  if (!/^https:\/\/crm\.biograpi\.ge\/rest\//.test(webhook || '')) {
    throw new Error('BITRIX_WEBHOOK_URL must be the crm.biograpi.ge inbound webhook');
  }
  const sections = await allPages(webhook, 'crm.productsection.list', { select: ['ID', 'SECTION_ID', 'NAME'] }, fetchImpl);
  const root = sections.find((s) => norm(s.NAME) === norm(sectionName));
  if (!root) {
    const roots = sections.filter((s) => !Number(s.SECTION_ID)).map((s) => s.NAME).join(', ');
    throw new Error(`Bitrix section ${sectionName} not found. Root sections: ${roots}`);
  }
  const ids = new Set([String(root.ID)]);
  for (let grew = true; grew;) {
    grew = false;
    for (const s of sections) {
      if (!ids.has(String(s.ID)) && ids.has(String(s.SECTION_ID))) { ids.add(String(s.ID)); grew = true; }
    }
  }
  const props = await allPages(webhook, 'crm.product.property.list', { order: { SORT: 'ASC' } }, fetchImpl);
  const picked = {};
  for (const [field, re] of Object.entries(PROP_MATCH)) picked[field] = pickProp(props, re, field);
  const enums = {};
  for (const [field, prop] of Object.entries(picked)) {
    if (prop.PROPERTY_TYPE !== 'L') continue;
    let values = prop.VALUES;
    if (!values) values = (await call(webhook, 'crm.product.property.get', { id: prop.ID }, fetchImpl)).result?.VALUES;
    enums[field] = {};
    for (const value of Array.isArray(values) ? values : Object.values(values || {})) {
      enums[field][String(value.ID)] = value.VALUE;
    }
  }
  const select = ['ID', 'PRICE', 'CURRENCY_ID', 'SECTION_ID', ...Object.values(picked).map((p) => `PROPERTY_${p.ID}`)];
  const read = (item, field) => {
    const prop = picked[field];
    let value = propValue(item[`PROPERTY_${prop.ID}`]);
    if (enums[field] && value !== '' && enums[field][String(value)] != null) value = enums[field][String(value)];
    return value;
  };
  const seenIds = new Set();
  const rows = [];
  for (const sectionId of ids) {
    const products = await allPages(webhook, 'crm.product.list', {
      order: { ID: 'ASC' },
      filter: { SECTION_ID: sectionId },
      select,
    }, fetchImpl);
    for (const item of products) {
      if (seenIds.has(String(item.ID))) continue;
      seenIds.add(String(item.ID));
      if (norm(read(item, 'type')) !== norm(APARTMENT_TYPE)) continue;
      rows.push({
        floor: read(item, 'floor'),
        number: read(item, 'number'),
        status: read(item, 'status'),
        price: item.PRICE,
        currency: item.CURRENCY_ID || '',
      });
    }
  }
  if (!rows.length) throw new Error(`no apartments (${APARTMENT_TYPE}) in section ${sectionName}`);
  return rows;
}

// ---------- CLI ----------
async function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const dry = argv.includes('--dry-run');
  let rows;
  if (argv.includes('--from-bitrix')) {
    const hook = process.env.BITRIX_WEBHOOK_URL;
    if (!hook) { console.log('BITRIX_WEBHOOK_URL is not set; nothing to do.'); return 0; }
    rows = await fetchBitrixRows(hook);
  } else if (arg('--from-file')) {
    rows = JSON.parse(await readFile(arg('--from-file'), 'utf8'));
  } else {
    console.error('Use --from-bitrix or --from-file <rows.json>'); return 2;
  }
  const raw = await readFile(DATA_FILE, 'utf8');
  const doc = JSON.parse(raw);
  const date = arg('--date');
  const { doc: next, changes, errors } = applyInventory(doc, rows, { date, maxChange: arg('--max-change') ? Number(arg('--max-change')) : undefined });
  if (errors.length) { console.error(`Not updated (${errors.length} problems):\n- ` + errors.slice(0, 30).join('\n- ')); return 1; }
  const count = (d, s) => d.apartments.filter((a) => a.status === s).length;
  const statusN = changes.filter((c) => c.from.status !== c.to.status).length;
  const priceN = changes.filter((c) => c.from.price !== c.to.price).length;
  console.log(`Rows: ${rows.length}. Apartments changed: ${changes.length}. Status changes: ${statusN}. Price changes: ${priceN}. Area changes: 0.`);
  console.log(`Available: ${count(doc, 'available')} → ${count(next, 'available')}.`);
  for (const c of changes) {
    const fromPrice = c.from.price != null ? ` $${c.from.price}` : '';
    const toPrice = c.to.price != null ? ` $${c.to.price}` : '';
    console.log(`  ${c.id}: ${c.from.status}${fromPrice} → ${c.to.status}${toPrice}`);
  }
  if (!changes.length || dry) return 0;
  const stamped = patchInventoryText(raw, changes, snapshotStamp(date));
  const written = JSON.parse(stamped);
  if (written.apartments.length !== doc.apartments.length) throw new Error('refusing to write a file with a different apartment count');
  await writeFile(DATA_FILE, stamped);
  console.log('Updated public/data/apartments.json');
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(scrub(e.message, process.env.BITRIX_WEBHOOK_URL));
    process.exit(1);
  });
}
