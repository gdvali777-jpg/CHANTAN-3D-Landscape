import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  applyInventory, fetchBitrixRows, patchInventoryText, SECTION_NAME, APARTMENT_TYPE,
} from '../../scripts/refresh-inventory.mjs';

const scriptUrl = new URL('../../scripts/refresh-inventory.mjs', import.meta.url);
const dataUrl = new URL('../../public/data/apartments.json', import.meta.url);
const workflowUrl = new URL('../../.github/workflows/refresh-inventory.yml', import.meta.url);
const source = readFileSync(scriptUrl, 'utf8');
const doc = JSON.parse(readFileSync(dataUrl, 'utf8'));
const LABEL = { available: 'თავისუფალი', reserved: 'დაჯავშნილი', sold: 'გაყიდული', queue: 'ჯავშნის რიგი', nfs: 'NFS' };

const asIs = () => doc.apartments.map((a) => ({
  floor: a.floor,
  number: a.number,
  status: LABEL[a.status],
  price: a.price_usd ?? 150000,
}));

test('the script stays read-only and names the Chantan section', () => {
  assert.match(source, new RegExp(SECTION_NAME));
  assert.match(source, new RegExp(APARTMENT_TYPE));
  assert.match(source, /list\/get/);
  assert.doesNotMatch(source, /deal_id/);
  assert.doesNotMatch(source, /AIza/);
  assert.doesNotMatch(source, /crm\.\w+\.(add|update|delete)/);
  assert.doesNotMatch(source, /BITRIX_WEBHOOK_URL\s*=\s*['"]https/);
});

test('the workflow runs at 10:00 and 22:00 Tbilisi on Monday to Saturday', () => {
  const yml = readFileSync(workflowUrl, 'utf8');
  assert.match(yml, /cron:\s*'0 6,18 \* \* 1-6'/);
  assert.match(yml, /cron:\s*'45 5 \* \* 1-6'/);
  assert.match(yml, /refresh-slot\.sh/);
  assert.match(yml, /github\.event_name == 'schedule'/);
  assert.match(yml, /group: refresh-inventory/);
  assert.match(yml, /cancel-in-progress: false/);
  assert.match(yml, /GITHUB_STEP_SUMMARY/);
  assert.match(yml, /dry_run/);
  assert.match(yml, /--from-bitrix/);
  assert.match(yml, /public\/data\/apartments\.json/);
  assert.doesNotMatch(yml, /17 \* \* \* \*/);
  assert.doesNotMatch(yml, /crm\.product\.(add|update|delete)/);
});

test('running without the webhook does not change the apartment file', () => {
  const before = readFileSync(dataUrl);
  const run = spawnSync(process.execPath, [fileURLToPath(scriptUrl), '--from-bitrix'], {
    encoding: 'utf8',
    env: { ...process.env, BITRIX_WEBHOOK_URL: '' },
  });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /BITRIX_WEBHOOK_URL is not set; nothing to do\./);
  assert.equal(readFileSync(dataUrl).equals(before), true);
});

test('unchanged catalog: no changes', () => {
  const { doc: next, changes, errors } = applyInventory(doc, asIs(), { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
  assert.equal(JSON.stringify(next), JSON.stringify(doc));
});

test('matches by floor and number, and keeps a price only for available', () => {
  const rows = asIs();
  assert.ok(rows.length >= 5, 'the catalog needs five apartments to exercise every status');
  const [sold, freed, queued, held, nfs] = rows;
  sold.status = LABEL.sold;
  freed.status = LABEL.available;
  freed.price = 123456.4;
  queued.status = LABEL.queue;
  queued.price = 999999;
  held.status = LABEL.reserved;
  nfs.status = LABEL.nfs;
  nfs.price = 42;
  const { doc: next, changes, errors } = applyInventory(doc, rows, { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  assert.ok(changes.length >= 1);
  const freedApt = next.apartments.find((a) => Number(a.floor) === Number(freed.floor) && Number(a.number) === Number(freed.number));
  assert.equal(freedApt.status, 'available');
  assert.equal(freedApt.price_usd, 123456);
  assert.equal(freedApt.price_per_m2_usd, Math.round((123456 / freedApt.area_m2) * 100) / 100);
  for (const status of ['sold', 'reserved', 'nfs', 'queue']) {
    assert.equal(next.apartments.some((a) => a.status === status && a.price_usd != null), false, status);
  }
  assert.equal(next.meta.updated, '2030-01-01');
  assert.equal(next.meta.site_snapshot.date, '2030-01-01');
  assert.equal(next.meta.site_snapshot.time, undefined);
  assert.match(next.meta.notes[1], /snapshot of 2030-01-01 Asia\/Tbilisi/);
  assert.deepEqual(
    next.apartments.map((a) => [a.id, a.area_m2, a.block, a.floor, a.number, a.outline]),
    doc.apartments.map((a) => [a.id, a.area_m2, a.block, a.floor, a.number, a.outline]),
  );
});

test('a sold apartment drops its price in the file and a freed one gains one', () => {
  const raw = readFileSync(dataUrl, 'utf8');
  const rows = asIs();
  assert.ok(rows.length >= 2, 'the catalog needs two apartments');
  const available = [rows[0]];
  const solds = [rows[1]];
  available[0].status = LABEL.sold;
  solds[0].status = LABEL.available;
  const gainedDoc = doc.apartments.find((a) => a.floor === solds[0].floor && Number(a.number) === Number(solds[0].number));
  const gainedPrice = gainedDoc.status === 'available' && gainedDoc.price_usd === 150000 ? 150001 : 150000;
  solds[0].price = gainedPrice;
  const { changes, errors } = applyInventory(doc, rows, { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  const stamped = patchInventoryText(raw, changes, { date: '2030-01-01', time: '09:00' });
  const written = JSON.parse(stamped);
  const dropped = written.apartments.find((a) => a.floor === available[0].floor && Number(a.number) === Number(available[0].number));
  const gained = written.apartments.find((a) => a.floor === solds[0].floor && Number(a.number) === Number(solds[0].number));
  assert.equal(dropped.status, 'sold');
  assert.equal(dropped.price_usd, undefined);
  assert.equal(gained.status, 'available');
  assert.equal(gained.price_usd, gainedPrice);
  assert.equal(gained.area_m2, doc.apartments.find((a) => a.id === gained.id).area_m2);
  assert.deepEqual(gained.outline, doc.apartments.find((a) => a.id === gained.id).outline);
  assert.match(stamped, /"time":"09:00"/);
  assert.doesNotMatch(JSON.stringify(written), /"deal_id"|"product_id"/);
});

test('a same-day status change still writes the snapshot clock', () => {
  const raw = readFileSync(dataUrl, 'utf8');
  const rows = asIs();
  const queued = rows[0];
  assert.ok(queued, 'the catalog needs one apartment');
  queued.status = queued.status === LABEL.reserved ? LABEL.sold : LABEL.reserved;
  const { changes, errors } = applyInventory(doc, rows);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 1);
  const stamped = patchInventoryText(raw, changes, { date: doc.meta.updated, time: '19:40' });
  const written = JSON.parse(stamped);
  const apt = written.apartments.find((a) => a.id === changes[0].id);
  assert.equal(apt.status, queued.status === LABEL.sold ? 'sold' : 'reserved');
  assert.equal(apt.price_usd, undefined);
  assert.equal(written.meta.updated, doc.meta.updated);
  assert.equal(written.meta.site_snapshot.time, '19:40');
  assert.match(written.meta.notes[1], new RegExp(`snapshot of ${doc.meta.updated} 19:40`));
});

test('a price edit rewrites only that apartment and the snapshot', () => {
  const raw = readFileSync(dataUrl, 'utf8');
  const rows = asIs();
  const target = rows[0];
  assert.ok(target, 'the catalog needs one apartment');
  target.status = LABEL.available;
  target.price = (Number(target.price) || 100000) + 1000;
  const { changes, errors } = applyInventory(doc, rows, { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 1);
  const stamped = patchInventoryText(raw, changes, { date: '2030-01-01', time: null });
  const written = JSON.parse(stamped);
  const before = doc.apartments.find((a) => a.id === changes[0].id);
  const after = written.apartments.find((a) => a.id === changes[0].id);
  assert.equal(after.status, 'available');
  assert.equal(after.price_usd, Math.round(target.price));
  assert.equal(after.area_m2, before.area_m2);
  assert.deepEqual(after.outline, before.outline);
  const other = doc.apartments.find((a) => a.id !== changes[0].id);
  const otherRaw = raw.slice(raw.indexOf(`"id":"${other.id}"`), raw.indexOf(`"id":"${other.id}"`) + 180);
  assert.ok(stamped.includes(otherRaw), 'an untouched apartment must stay byte for byte');
  assert.match(stamped, /"updated":"2030-01-01"/);
  assert.doesNotMatch(stamped, /deal_id|product_id/);
});

test('refuses a missing apartment, a duplicate, an unknown status, and an available apartment without a price', () => {
  const short = applyInventory(doc, asIs().slice(1));
  assert.match(short.errors.join(), /missing in Bitrix/);
  assert.equal(short.doc, doc);

  const rows = asIs();
  rows[0].status = 'რაღაც';
  rows.push({ ...rows[1], price: 10 });
  const av = rows.find((r) => r.status === LABEL.available) || rows[2];
  av.status = LABEL.available;
  av.price = '';
  const r = applyInventory(doc, rows);
  const e = r.errors.join('\n');
  assert.match(e, /unknown status/);
  assert.match(e, /duplicate/);
  assert.match(e, /available without price/);
  assert.equal(r.doc, doc);
});

test('refuses a catalog row that is not on the site', () => {
  const rows = asIs();
  rows.push({ floor: 2, number: 999, status: LABEL.sold, price: 1 });
  const r = applyInventory(doc, rows);
  assert.match(r.errors.join(), /not on the site: floor 2 number 999/);
  assert.equal(r.doc, doc);
});

test('refuses a mass status change above the limit', () => {
  const rows = asIs().map((r) => ({ ...r, status: LABEL.available, price: r.price || 150000 }));
  const r = applyInventory(doc, rows);
  assert.match(r.errors.join(), /refusing/);
  assert.equal(r.doc, doc);
});

test('half-dollar rounding is not a price change', (t) => {
  const rows = asIs();
  const av = rows.find((r) => r.status === LABEL.available);
  if (!av) {
    t.skip('this snapshot has no available apartment, so a half-dollar price cannot be compared');
    return;
  }
  av.price = av.price + 0.5;
  const { changes, errors } = applyInventory(doc, rows);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
});

test('Bitrix REST keeps apartments only, follows pages, and calls list/get methods', async () => {
  const calls = [];
  const sectionCalls = [];
  const props = [
    { ID: 76, NAME: 'სტატუსი', PROPERTY_TYPE: 'L' },
    { ID: 70, NAME: 'სართულის გეგმა (მონიშნული)', PROPERTY_TYPE: 'S' },
    { ID: 71, NAME: 'სართულის გეგმა', PROPERTY_TYPE: 'S' },
    { ID: 72, NAME: 'ძველი სართული', PROPERTY_TYPE: 'S' },
    { ID: 79, NAME: 'სართული', PROPERTY_TYPE: 'N' },
    { ID: 82, NAME: 'ბინის ნომერი', PROPERTY_TYPE: 'S' },
    { ID: 83, NAME: 'ბინის ნომერი (ძველი)', PROPERTY_TYPE: 'S' },
    { ID: 90, NAME: 'ფართის ტიპი', PROPERTY_TYPE: 'L' },
    { ID: 91, NAME: 'ფართის ტიპი შენიშვნა', PROPERTY_TYPE: 'S' },
  ];
  const products = {
    55: [
      { result: [
        { ID: 1, PRICE: '130620.00', CURRENCY_ID: 'USD', PROPERTY_76: { value: '301' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '2' }, PROPERTY_90: { value: '401' } },
        { ID: 3, PRICE: '10', CURRENCY_ID: 'USD', PROPERTY_76: { value: '302' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '2' }, PROPERTY_90: { value: '402' } },
      ], next: 50 },
      { result: [
        { ID: 2, PRICE: '0', CURRENCY_ID: 'USD', PROPERTY_76: { value: '302' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '1' }, PROPERTY_90: { value: '401' } },
      ] },
    ],
    56: [
      { result: [
        { ID: 1, PRICE: '130620.00', CURRENCY_ID: 'USD', PROPERTY_76: { value: '301' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '2' }, PROPERTY_90: { value: '401' } },
      ] },
    ],
  };
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop().replace('.json', '');
    calls.push(method);
    const body = JSON.parse(init.body);
    let result;
    if (method === 'crm.productsection.list') {
      result = { result: [
        { ID: 55, NAME: 'CHANTANI', SECTION_ID: null },
        { ID: 56, NAME: 'CHANTANI parking', SECTION_ID: 55 },
        { ID: 9, NAME: 'OTHER', SECTION_ID: null },
      ] };
    } else if (method === 'crm.product.property.list') result = { result: props };
    else if (method === 'crm.product.property.get') {
      result = { result: { VALUES: {
        301: { ID: 301, VALUE: 'თავისუფალი' },
        302: { ID: 302, VALUE: 'გაყიდული' },
        401: { ID: 401, VALUE: 'ბინა' },
        402: { ID: 402, VALUE: 'პარკინგი' },
      } } };
    } else if (method === 'crm.product.list') {
      sectionCalls.push(String(body.filter.SECTION_ID));
      const pages = products[body.filter.SECTION_ID];
      result = pages[body.start ? 1 : 0];
    } else {
      throw new Error(method);
    }
    return { ok: true, json: async () => result };
  };
  const rows = await fetchBitrixRows('https://crm.biograpi.ge/rest/1/secret/', { fetchImpl });
  assert.deepEqual(rows, [
    { floor: '6', number: '2', status: 'თავისუფალი', price: '130620.00', currency: 'USD' },
    { floor: '6', number: '1', status: 'გაყიდული', price: '0', currency: 'USD' },
  ]);
  assert.deepEqual(sectionCalls, ['55', '55', '56']);
  assert.ok(calls.every((m) => /\.(list|get)$/.test(m)), `only read calls: ${calls}`);
  assert.equal(calls.includes('crm.product.add'), false);
});

test('Bitrix REST rejects a webhook outside crm.biograpi.ge', async () => {
  await assert.rejects(fetchBitrixRows('https://example.com/rest/1/x/'), /crm\.biograpi\.ge/);
});

test('a backup slot skips only when another successful refresh already covered it', () => {
  const slot = fileURLToPath(new URL('../../scripts/refresh-slot.sh', import.meta.url));
  const bin = '/tmp/refresh-slot-fake-bin';
  mkdirSync(bin, { recursive: true });
  writeFileSync(`${bin}/gh`, `#!/usr/bin/env node
if (process.env.GH_FAKE_FAIL === '1') process.exit(1);
const args = process.argv.slice(2);
const jq = args[args.indexOf('--jq') + 1];
const open = jq.match(/createdAt >= "([^"]+)"/)[1];
const self = Number(jq.match(/databaseId != (\\d+)/)[1]);
const runs = JSON.parse(process.env.GH_FAKE_RUNS);
const n = runs.filter((r) => r.databaseId !== self && (r.event === 'schedule' || r.event === 'workflow_dispatch') && r.createdAt >= open).length;
process.stdout.write(String(n));
`);
  chmodSync(`${bin}/gh`, 0o755);
  const runs = [
    { databaseId: 1, createdAt: '2026-12-10T06:05:00Z', event: 'schedule' },
    { databaseId: 2, createdAt: '2026-12-09T18:10:00Z', event: 'workflow_dispatch' },
    { databaseId: 3, createdAt: '2026-12-10T06:01:00Z', event: 'push' },
  ];
  const decide = (now, self = 99) => {
    const out = `/tmp/slot-out-${self}-${now.replace(/[:]/g, '')}`;
    const summary = `/tmp/slot-sum-${self}-${now.replace(/[:]/g, '')}`;
    writeFileSync(summary, '');
    const res = spawnSync('bash', [slot], {
      env: {
        ...process.env,
        SLOT_NOW: now,
        GITHUB_RUN_ID: String(self),
        GITHUB_OUTPUT: out,
        GITHUB_STEP_SUMMARY: summary,
        GH_FAKE_RUNS: JSON.stringify(runs),
        PATH: `${bin}:${process.env.PATH}`,
      },
    });
    return { res, out: readFileSync(out, 'utf8'), summary: readFileSync(summary, 'utf8').trim() };
  };
  const morning = decide('2026-12-10T06:20:00Z');
  assert.equal(morning.res.status, 0, morning.res.stderr?.toString());
  assert.match(morning.out, /skip=true/);
  assert.match(morning.summary, /morning slot already refreshed/);
  const own = decide('2026-12-10T06:20:00Z', 1);
  assert.match(own.out, /skip=false/);
  assert.equal(own.summary, '');
  const evening = decide('2026-12-10T18:20:00Z');
  assert.match(evening.out, /skip=false/);
  const early = decide('2026-12-10T05:30:00Z');
  assert.match(early.out, /skip=true/);
  assert.match(early.summary, /evening slot already refreshed/);
  const broken = spawnSync('bash', [slot], {
    env: {
      ...process.env,
      SLOT_NOW: '2026-12-10T06:20:00Z',
      GITHUB_RUN_ID: '99',
      GITHUB_OUTPUT: '/tmp/slot-out-broken',
      GH_FAKE_FAIL: '1',
      PATH: `${bin}:${process.env.PATH}`,
    },
  });
  assert.equal(broken.status, 0, broken.stderr?.toString());
  assert.match(readFileSync('/tmp/slot-out-broken', 'utf8'), /skip=false/);
});
