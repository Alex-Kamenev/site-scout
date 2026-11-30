import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {activityCategories, concepts, inputLimits, study} from '../dist/config.mjs';
import {loadSnapshot, validateSnapshot} from '../dist/data.mjs';
import {estimateLeaseCost, marketPlaces} from '../dist/model.mjs';
import {rankLeases} from '../dist/rank.mjs';
import {compareSalesMix} from '../dist/sales-model.mjs';

const names = Object.keys(inputLimits.dataBytes);
const dataUrl = path => new URL(`../dist/${path}`, import.meta.url);
const files = Object.fromEntries(await Promise.all(names.map(async name =>
  [name, await readFile(dataUrl(`data/${name}.json`))])));
const canonical = Object.fromEntries(Object.entries(files).map(([name, body]) => [name, JSON.parse(body)]));
const studyData = JSON.parse(await readFile(dataUrl('study.json')));

/** Serve checked-in data through real Response streams with targeted faults. */
async function loadWith(faults = {}, requested = names) {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async url => {
    requests.push(url.href);
    const name = names.find(key => url.href === dataUrl(`data/${key}.json`).href);
    if (!name) return new Response(null, {status: 404});
    const {error, body = files[name], status = 200, mime = 'application/json'} = faults[name] ?? {};
    if (error) throw error;
    return new Response(body, {status, headers: {'Content-Type': mime}});
  };
  try {
    const snapshot = await loadSnapshot(requested);
    assert.deepEqual(requests.sort(), requested.map(name => dataUrl(`data/${name}.json`).href).sort());
    return snapshot;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function assertRecovery(snapshot, unavailable) {
  assert.deepEqual([...snapshot.unavailable].sort(), [...unavailable].sort());
  for (const name of names) {
    if (!unavailable.includes(name) || name === 'market') {
      assert.deepEqual(snapshot[name], canonical[name], name);
    } else if (name === 'places') {
      assert.deepEqual(snapshot.places, {release: study.release, bounds: study.bounds, records: []});
    } else if (name === 'basemap') {
      assert.deepEqual(snapshot.basemap, {release: study.release, roads: [], water: []});
    } else {
      assert.equal(snapshot[name], null, name);
    }
  }

  const places = marketPlaces(snapshot.places.records, study.defaultCategory);
  const comparison = rankLeases({catalog: snapshot.market, places, radius: study.defaultRadius,
    bounds: study.bounds, budget: study.defaultBudget, search: snapshot.trends?.[study.defaultCategory],
    access: snapshot.access?.sites});
  if (unavailable.includes('places')) assert.equal(comparison.ranked.length, 0);
  else assert.ok(comparison.ranked.length > 0);
  const available = [...comparison.ranked, ...comparison.unranked];
  assert.equal(available.length, canonical.market.leases.length);
  const pair = available.filter(lease => lease.inBudget).slice(0, 2);
  assert.equal(pair.length, 2, 'At least two priced storefronts are still comparable');
  const rents = pair.map(({cost}) => {
    assert.equal(estimateLeaseCost(cost.base).monthly, null);
    return estimateLeaseCost(cost.base, {leaseCharges: 225, tenantCosts: 250}).monthly;
  });
  assert.ok(rents.every(rent => rent > 0));
  const channels = Array.from({length: 3}, () => ({orders: [40, 50], ticket: 20, cost: 5, fee: 10}));
  const sales = compareSalesMix({channels, rents});
  assert.deepEqual(sales.breakdown.map(row => row.rent), rents);
  assert.ok(sales.total.monthly.every(Number.isFinite));
}

assert.equal(study.release, studyData.release);
assert.deepEqual(study.bounds, studyData.bounds);
assert.deepEqual(study.center, studyData.center);
assert.deepEqual(concepts, studyData.concepts);
assert.deepEqual(activityCategories, studyData.activityCategories);
const healthy = await loadWith();
validateSnapshot(healthy);
assertRecovery(healthy, []);

const standardBrief = await loadWith({basemap: {error: new Error('unrelated outage')}}, ['zoning', 'market']);
assert.deepEqual(standardBrief, {market: canonical.market, zoning: canonical.zoning, unavailable: []});
const mappedBrief = await loadWith({market: {status: 404, body: null}}, ['zoning', 'places', 'market']);
assert.deepEqual(mappedBrief, {
  places: canonical.places, market: canonical.market, zoning: canonical.zoning, unavailable: ['market'],
});
const ranking = await loadWith({traffic: {status: 404, body: null}}, ['access', 'trends', 'market', 'places']);
assert.deepEqual(ranking, {
  places: canonical.places, market: canonical.market, trends: canonical.trends, access: canonical.access, unavailable: [],
});
await assert.rejects(loadSnapshot(['missing-definition']), /Unknown data file requested/);

for (const name of names) {
  assertRecovery(await loadWith({[name]: {status: 404, body: null}}), [name]);
  assertRecovery(await loadWith({[name]: {body: '{}'}}), [name]);
}

for (const fault of [
  {error: new TypeError('Simulated network error')},
  {body: '<html>Unexpected gateway response</html>', mime: 'text/html'},
  {body: '{'},
  {body: new Uint8Array(inputLimits.dataBytes.market + 1)},
]) assertRecovery(await loadWith({market: fault}), ['market']);

const allMissing = Object.fromEntries(names.map(name => [name, {status: 404, body: null}]));
assertRecovery(await loadWith(allMissing), names);

console.log(`Passed ${names.length} isolated 404s, ${names.length} invalid datasets, four response faults, and a full data outage.`);
console.log('Verified brief and Build notes request only their inputs and keep listing fallback behavior.');
