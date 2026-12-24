import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {csp, concepts, financeExample, inputLimits, scoring, study} from '../dist/config.mjs';
import {parseData, validateSnapshot} from '../dist/data.mjs';
import {breakEven, buildHeatGrid, estimateLeaseCost, leaseCost, leaseCostLimit, marketPlaces, monthlyBaseRent, scoreSite} from '../dist/model.mjs';
import {measureLeases, rankLeases} from '../dist/rank.mjs';
import {draft, parseAngle, selectOnDevice} from '../dist/advice.mjs';
import {briefHref, loadLeaseEstimates, saveLeaseEstimates, storefrontHref, validateSalesMix, validateSelection} from '../dist/session.mjs';
import {compareSalesMix, salesLimits} from '../dist/sales-model.mjs';
import {marketBackup, studyData} from '../dist/snapshot-catalog.mjs';
import {buildBusinessCatalog} from '../dist/business-catalog.mjs';

const read = path => readFile(new URL(`../dist/${path}`, import.meta.url));
const snapshot = Object.fromEntries(await Promise.all(Object.keys(inputLimits.dataBytes).map(async name =>
  [name, parseData(await read(`data/${name}.json`), name)])));
validateSnapshot(snapshot);
const {places, basemap, market, history, trends, comparison, access, zoning, traffic, demographics, taxes} = snapshot;
assert.deepEqual(basemap.context.bounds, study.contextBounds);
assert.ok(basemap.context.roads.some(([, {type, coordinates}]) => type === 'LineString' &&
  coordinates.some(([longitude, latitude]) => longitude < study.bounds[0] || longitude > study.bounds[2] ||
    latitude < study.bounds[1] || latitude > study.bounds[3])), 'Regional roads must extend beyond the study area.');
const headers = (await read('_headers')).toString();
assert.deepEqual(studyData, JSON.parse(await read('study.json')));
assert.deepEqual(marketBackup, market);
const allowedFiles = ['_headers', 'advice.mjs', 'app.mjs', 'assets', 'brief.html', 'brief.mjs', 'business-browser.mjs', 'business-catalog.mjs', 'config.mjs', 'data', 'data.mjs', 'demand.mjs', 'index.html', 'intro.mjs', 'lease-editor.mjs', 'map.mjs', 'model.mjs', 'process.html', 'process.mjs', 'rank.mjs', 'sales-model.mjs', 'sales.mjs', 'session.mjs', 'snapshot-catalog.mjs', 'study.json', 'styles.css'];
const dist = new URL('../dist/', import.meta.url);
const rootFiles = await readdir(dist, {withFileTypes: true});
assert.deepEqual(rootFiles.map(file => file.name).sort(), allowedFiles.sort());
assert.ok(rootFiles.every(file => ['assets', 'data'].includes(file.name) ? file.isDirectory() : file.isFile()));
const assets = await readdir(new URL('assets/', dist), {withFileTypes: true});
assert.deepEqual(assets.map(file => file.name).sort(), ['city-block.webp', 'scout-guide.mp3', 'scout-guide.webp', 'scout-icon.png', 'site-scout-share.jpg', 'survey-pin.webp']);
for (const asset of assets) {
  assert.ok(asset.isFile());
  const bytes = await read(`assets/${asset.name}`);
  if (asset.name.endsWith('.mp3')) {
    assert.ok(bytes.subarray(0, 3).toString() === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0));
    assert.ok(bytes.length > 1024 && bytes.length <= 200_000);
    continue;
  }
  if (asset.name === 'scout-icon.png') {
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), 192);
    assert.equal(bytes.readUInt32BE(20), 192);
    assert.ok(bytes.length <= 64_000);
    continue;
  }
  if (asset.name === 'site-scout-share.jpg') {
    assert.equal(bytes.subarray(0, 2).toString('hex'), 'ffd8');
    assert.equal(bytes.subarray(-2).toString('hex'), 'ffd9');
    assert.ok(bytes.length <= 100_000);
    continue;
  }
  assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
  assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
  assert.ok(bytes.length <= (asset.name === 'scout-guide.webp' ? 160_000 : 100_000));
  if (asset.name === 'scout-guide.webp') {
    assert.equal(bytes.subarray(12, 16).toString(), 'VP8X');
    assert.ok(bytes[20] & 0x02, 'The collie guide must be an animated WebP.');
  }
}
const dataFiles = await readdir(new URL('data/', dist), {withFileTypes: true});
assert.ok(dataFiles.every(file => file.isFile()));
assert.deepEqual(dataFiles.map(file => file.name).sort(), Object.keys(inputLimits.dataBytes).map(name => `${name}.json`).sort());
for (const file of allowedFiles.filter(name => name.endsWith('.mjs'))) {
  const source = (await read(file)).toString();
  assert.doesNotMatch(source, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|setHTMLUnsafe)\b|new\s+Function\s*\(/);
  if (file !== 'data.mjs') assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/);
}
for (const filename of ['index.html', 'brief.html', 'process.html']) {
  const html = (await read(filename)).toString();
  assert.ok(html.includes(`http-equiv="Content-Security-Policy" content="${csp}"`));
  assert.match(html, /rel="icon"[^>]+href="assets\/scout-icon\.png"/);
  assert.match(html, /property="og:image" content="https:\/\/alex-kamenev\.github\.io\/site-scout\/assets\/site-scout-share\.jpg"/);
  assert.doesNotMatch(html, /(?:src|href)=["'](?:https?:)?\/\/[^"']+\.(?:mjs|js|css)["']|<script\b[^>]*>\s*[^<]|[—]/i);
}
assert.ok(headers.includes(`Content-Security-Policy: ${csp}; frame-ancestors 'none'`));
assert.ok(headers.includes('X-Content-Type-Options: nosniff'));

const badLink = [{...market.leases[0], url: 'https://example.org/untrusted'}, ...market.leases.slice(1)];
assert.throws(() => validateSnapshot({...snapshot, market: {...market, leases: badLink}}), /Invalid study areas or lease listings/);
assert.throws(() => validateSnapshot({...snapshot, places: {...places, release: '0.0'}}), /release or study bounds/);
assert.throws(() => validateSnapshot({...snapshot, history: {...history, cohortThrough: 2099}}), /Invalid industry history/);
assert.throws(() => validateSnapshot({...snapshot, history: {...history, recentCohortYear: history.cohortThrough}}), /Invalid industry history/);
const activity = history.localEvents;
assert.ok(['coffee', 'pizza'].every(type => ['opened', 'closed'].every(status =>
  activity.records.some(row => row.types.includes(type) && row.status === status))));
const [sampleEvent, ...otherEvents] = activity.records;
for (const change of [{source: 'https://example.com/report'}, {date: '2026-12-01'}, {date: '2026-02-29'}, {types: ['unknown']}]) {
  const localEvents = {...activity, records: [{...sampleEvent, ...change}, ...otherEvents]};
  assert.throws(() => validateSnapshot({...snapshot, history: {...history, localEvents}}), /Invalid Richmond business changes/);
}
assert.throws(() => validateSnapshot({...snapshot, trends: {...trends, coffee: {...trends.coffee, indices: {Richmond: 96, Mechanicsville: 101}}}}), /Invalid city search snapshot/);
assert.throws(() => validateSnapshot({...snapshot, trends: {coffee: trends.coffee}}), /Invalid city search snapshot/);
assert.throws(() => validateSnapshot({...snapshot, access: {...access, sites: {...access.sites, clay: null}}}), /Invalid storefront access snapshot/);
const unsafeZoning = {...zoning, listings: {...zoning.listings, clay: {...zoning.listings.clay, recordSource: 'https://example.org/zoning'}}};
assert.throws(() => validateSnapshot({...snapshot, zoning: unsafeZoning}), /Invalid parcel zoning snapshot/);
const invalidTraffic = {...traffic, segments: [{...traffic.segments[0], aadt: -1}, ...traffic.segments.slice(1)]};
assert.throws(() => validateSnapshot({...snapshot, traffic: invalidTraffic}), /Invalid VDOT traffic snapshot/);
const wrongTract = {...demographics, listings: {...demographics.listings, stonewall: demographics.listings.belmont}};
assert.throws(() => validateSnapshot({...snapshot, demographics: wrongTract}), /Invalid Census tract profile/);
const wrongTax = {...taxes, jurisdictions: {...taxes.jurisdictions, 'City of Richmond': {...taxes.jurisdictions['City of Richmond'], meals: {rate: 101, source: 'https://www.rva.gov/finance/meals-tax'}}}};
assert.throws(() => validateSnapshot({...snapshot, taxes: wrongTax}), /Invalid local tax snapshot/);
assert.throws(() => parseData(new Uint8Array(inputLimits.dataBytes.market + 1), 'market'), /size limit/);

for (const concept of Object.keys(concepts)) {
  const placesForCategory = marketPlaces(places.records, concept);
  const enoughPlaces = placesForCategory.filter(place => place.competitor).length >= scoring.minimumCategoryPlaces;
  const closedForCategory = marketPlaces(places.records, concept, {closed: true});
  assert.ok(closedForCategory.every(place => place.status === 'permanently_closed'));
  assert.ok(placesForCategory.every(place => place.status === 'open' || place.status === null));
  assert.equal(rankLeases({catalog: market, places: placesForCategory, radius: study.defaultRadius, bounds: study.bounds,
    budget: study.defaultBudget, search: trends[concept]}).useSearch, enoughPlaces && !Object.values(trends[concept].indices).includes(null));
  for (const zone of market.zones) {
    const near = scoreSite(zone, placesForCategory, 0.25, study.bounds);
    const far = scoreSite(zone, placesForCategory, 1, study.bounds);
    const summary = scoreSite(zone, placesForCategory, 1, study.bounds, {collect: false});
    if (enoughPlaces) assert.ok(near.score > 0 && near.score <= 100 && far.score > 0 && far.score <= 100);
    else assert.deepEqual([near.score, far.score], [null, null]);
    assert.ok(far.competitors.length >= near.competitors.length && far.activity >= near.activity);
    assert.equal(summary.score, far.score);
    assert.equal(summary.nearest, far.nearest);
  }
}

const uncommonRetail = marketPlaces(places.records, 'overture:baby_gear_and_nursery_store');
const sparseScore = scoreSite(market.zones.find(zone => zone.name === 'Jackson Ward'), uncommonRetail, study.defaultRadius, study.bounds);
assert.deepEqual([sparseScore.categoryCount, sparseScore.activity, sparseScore.competitors.length, sparseScore.score], [4, 451, 0, null]);

assert.deepEqual(Object.values(trends).map(snapshot => snapshot.indices), [
  {Richmond: 96, Mechanicsville: 49}, {Richmond: 55, Mechanicsville: 47}, {Richmond: 70, Mechanicsville: 73},
  {Richmond: 59, Mechanicsville: null}, {Richmond: 81, Mechanicsville: 60}, {Richmond: 87, Mechanicsville: 68},
  {Richmond: 100, Mechanicsville: null},
]);
assert.deepEqual(comparison.weeklyAverages, {coffee: 3.08, pizza: 75.57, sushi: 18.77, ramen: 7.09, bar: 0.02});
assert.ok(places.records.filter(row => row[6] === 'permanently_closed').length === 203);
assert.equal(marketPlaces(places.records, 'restaurant', {closed: true}).length, 120);
assert.doesNotMatch((await read('index.html')).toString(), /type="file"|demand-dialog|Try example demand/);

const belmont = leaseCost(market.leases.find(lease => lease.id === 'belmont'), market.leases);
assert.equal(monthlyBaseRent({annualRate: 20, sqft: 934}), 20 * 934 / 12);
assert.equal(monthlyBaseRent({annualRate: null, sqft: 934}), null);
assert.equal(monthlyBaseRent({annualRate: 20, sqft: null}), null);
assert.deepEqual(breakEven(belmont.base, financeExample), {transactions: 576, transactionsPerDay: 23, revenuePerMonth: 9216});
assert.equal(breakEven(null, financeExample), null);
assert.equal(breakEven(belmont.base, {...financeExample, ticket: financeExample.variableCost}), null);
assert.deepEqual(breakEven(2115.05, {ticket: 9.01, variableCost: 3.23, fixed: 1352.95, days: 30}),
  {transactions: 600, transactionsPerDay: 20, revenuePerMonth: 5406});
assert.deepEqual(breakEven(1, {ticket: .11, variableCost: .10, fixed: 0, days: 1}),
  {transactions: 100, transactionsPerDay: 100, revenuePerMonth: 11});
assert.equal(leaseCostLimit, salesLimits.rent);
const includedLeaseCosts = {leaseCharges: 0, tenantCosts: 0};
assert.deepEqual(estimateLeaseCost(belmont.base, {leaseCharges: 320.15, tenantCosts: 150.15, signingCash: 2000}), {
  base: 1556.67, baseSource: 'listing', leaseCharges: 320.15, tenantCosts: 150.15, signingCash: 2000, monthly: 2026.97,
});
assert.equal(estimateLeaseCost(belmont.base, includedLeaseCosts).monthly, 1556.67);
assert.equal(estimateLeaseCost(belmont.base, {signingCash: 2000, leaseCharges: 0}).monthly, null);
assert.equal(estimateLeaseCost(null, includedLeaseCosts).monthly, null);
assert.equal(estimateLeaseCost(null, {quotedBase: 1250.55, ...includedLeaseCosts}).monthly, 1250.55);
assert.equal(estimateLeaseCost(belmont.base, {quotedBase: 0, ...includedLeaseCosts}).baseSource, 'quote');
assert.equal(estimateLeaseCost(belmont.base, {quotedBase: NaN, ...includedLeaseCosts}).baseSource, null);
assert.equal(estimateLeaseCost(leaseCostLimit, {leaseCharges: 0.01, tenantCosts: 0}).monthly, null);

const salesScenario = {
  rents: [1000, 700],
  channels: [
    {orders: [150, 100], ticket: 20, cost: 5, fee: 0},
    {orders: [100, 140], ticket: 15, cost: 5, fee: 0},
    {orders: [50, 60], ticket: 20, cost: 6, fee: 25},
  ],
};
const occupancyCosts = [
  estimateLeaseCost(1000, {leaseCharges: 100, tenantCosts: 50, signingCash: 2000}),
  estimateLeaseCost(700, {leaseCharges: 180, tenantCosts: 100, signingCash: 1300}),
];
assert.deepEqual(compareSalesMix({...salesScenario, rents: occupancyCosts.map(cost => cost.monthly)}).total,
  {monthly: [2550, 2460], winner: 0});
assert.deepEqual(compareSalesMix(salesScenario), {
  channels: [
    {monthly: [1250, 800], winner: 0},
    {monthly: [0, 700], winner: 1},
    {monthly: [-550, -160], winner: 1},
  ],
  contributions: [
    {monthly: [2250, 1500], winner: 0},
    {monthly: [1000, 1400], winner: 1},
    {monthly: [450, 540], winner: 1},
  ],
  total: {monthly: [2700, 2740], winner: 1},
  breakdown: [
    {orders: 300, revenue: 5500, variableCosts: 1550, fees: 250, rent: 1000},
    {orders: 300, revenue: 5300, variableCosts: 1560, fees: 300, rent: 700},
  ],
  channelBreakdowns: [
    [
      {orders: 150, revenue: 3000, variableCosts: 750, fees: 0, rent: 1000},
      {orders: 100, revenue: 2000, variableCosts: 500, fees: 0, rent: 700},
    ],
    [
      {orders: 100, revenue: 1500, variableCosts: 500, fees: 0, rent: 1000},
      {orders: 140, revenue: 2100, variableCosts: 700, fees: 0, rent: 700},
    ],
    [
      {orders: 50, revenue: 1000, variableCosts: 300, fees: 250, rent: 1000},
      {orders: 60, revenue: 1200, variableCosts: 360, fees: 300, rent: 700},
    ],
  ],
});
const zeroSales = salesScenario.channels.map(channel => ({...channel, orders: [0, 0]}));
const deliveryExample = compareSalesMix({
  rents: [belmont.base, 1140],
  channels: [...zeroSales.slice(0, 2), {orders: [125, 150], ticket: 25, cost: 9, fee: 25}],
});
assert.equal(deliveryExample.contributions[2].monthly[0], 1219);
assert.equal(deliveryExample.channels[2].monthly[0], -338);
assert.deepEqual(deliveryExample.channelBreakdowns[2][0], {
  orders: 125, revenue: 3125, variableCosts: 1125, fees: 781.25, rent: 1556.67,
});
assert.deepEqual(compareSalesMix({channels: zeroSales, rents: [700.5, 700.6]}).total, {monthly: [-701, -701], winner: null});
const halfDollar = {orders: [100, 100], ticket: 11.1, cost: 2.2, fee: 25};
assert.deepEqual(compareSalesMix({channels: [halfDollar, ...zeroSales.slice(1)], rents: [0, 0]}).total, {monthly: [613, 613], winner: null});
const fractionalFee = {orders: [3, 4], ticket: 0.33, cost: 0.21, fee: 0.5};
assert.deepEqual(compareSalesMix({channels: [fractionalFee, ...zeroSales.slice(1)], rents: [460 / 3, 0]}).breakdown, [
  {orders: 3, revenue: 0.99, variableCosts: 0.63, fees: 0, rent: 153.33},
  {orders: 4, revenue: 1.32, variableCosts: 0.84, fees: 0.01, rent: 0},
]);
assert.equal(compareSalesMix({...salesScenario, rents: [1000, null]}), null);
assert.equal(compareSalesMix({...salesScenario, channels: salesScenario.channels.slice(1)}), null);
for (const invalid of [{fee: 101}, {orders: [1.5, 10]}, {orders: [salesLimits.orders + 1, 10]}, {ticket: NaN}, {cost: -1}]) {
  const [walkIn, ...otherChannels] = salesScenario.channels;
  assert.equal(compareSalesMix({...salesScenario, channels: [{...walkIn, ...invalid}, ...otherChannels]}), null);
}

const rankInputs = {catalog: market, places: marketPlaces(places.records, 'coffee'), radius: 0.5, bounds: study.bounds, budget: 3500};
const withSearch = rankLeases({...rankInputs, search: trends.coffee});
const withoutSearch = rankLeases(rankInputs);
assert.deepEqual(rankLeases({measured: measureLeases(rankInputs), budget: rankInputs.budget, search: trends.coffee}), withSearch);
assert.deepEqual(withSearch.ranked.map(lease => [lease.id, lease.before, lease.after]), [
  ['belmont', 2, 1], ['cary-place', 3, 2], ['clay', 4, 3], ['stonewall', 1, 4],
]);
assert.equal(withoutSearch.ranked[0].id, 'stonewall');
assert.equal(withSearch.unranked.some(lease => lease.id === 'third-street'), true);
assert.equal(rankLeases({...rankInputs, search: {indices: {Richmond: 96}}}).useSearch, false);
assert.equal(rankLeases({...rankInputs, budget: 0, search: trends.coffee}).ranked.length, 0);
const withAccess = rankLeases({...rankInputs, search: trends.coffee, access: access.sites});
assert.equal(withAccess.useAccess, true);
const accessOnly = rankLeases({...rankInputs, access: access.sites});
assert.deepEqual(accessOnly.ranked.map(({id, before, after}) => [id, before, after]), [
  ['belmont', 2, 2], ['stonewall', 1, 1], ['clay', 4, 4], ['cary-place', 3, 3],
]);
assert.equal(withAccess.ranked[0].id, 'belmont');
assert.ok(withAccess.ranked.find(lease => lease.id === 'clay').accessScore > withAccess.ranked.find(lease => lease.id === 'stonewall').accessScore);
assert.equal(rankLeases({...rankInputs, search: trends.coffee, access: {belmont: access.sites.belmont}}).useAccess, false);
assert.equal(access.sites.clay.walkResidents, access.sites['jackson-ward'].walkResidents);

assert.equal(zoning.listings.clay.district, 'B-1');
assert.equal(zoning.listings.clay.uses.coffee, 'extra-check');
assert.equal(zoning.listings.clay.uses.salon, 'listed');
assert.equal(zoning.listings.stonewall.case, 'C-39-69 (c)');
assert.ok(Object.values(zoning.listings).every(listing => listing.uses.bar === 'extra-check'));
const trafficReading = traffic.segments.find(segment => segment.id === 94780);
assert.equal(trafficReading.aadt, 26000);
assert.equal(trafficReading.quality, 'F');
assert.equal(trafficReading.year, 2025);
assert.equal(demographics.listings.belmont.density, 4970);
assert.equal(demographics.listings.stonewall.medianIncome, 63583);
assert.equal(new Set(Object.values(demographics.listings).map(profile => profile.geoid)).size, 7);
assert.equal(taxes.jurisdictions['City of Richmond'].meals.rate, 7.5);
assert.equal(taxes.jurisdictions['Hanover County'].meals.rate, 0);

assert.equal(validateSelection({concept: 'coffee', radius: 4, budget: 3500, leaseId: null}), null);
assert.equal(validateSelection({concept: 'coffee', radius: 0.5, budget: 3500, leaseId: '<script>'}), null);
assert.deepEqual(validateSelection({concept: 'coffee', radius: 0.5, budget: 3500, leaseId: 'belmont', notes: 'discard'}),
  {concept: 'coffee', radius: 0.5, budget: 3500, leaseId: 'belmont', includeAccess: true});
assert.equal(validateSelection({concept: 'coffee', radius: 0.5, budget: 3500, leaseId: null, includeAccess: false}).includeAccess, false);
const browserCatalog = buildBusinessCatalog(places.records);
assert.ok(browserCatalog.length >= 100);
const bakery = browserCatalog.find(item => item.id === 'overture:bakery');
const bakeryIds = marketPlaces(places.records, bakery.id).filter(item => item.competitor).map(item => item.id);
assert.deepEqual(bakeryIds, bakery.places.map(item => item.id));
assert.equal(validateSelection({concept: bakery.id, radius: 0.5, budget: 3500, leaseId: 'belmont'}).concept, bakery.id);
assert.equal(validateSelection({concept: 'overture:<bakery>', radius: 0.5, budget: 3500, leaseId: 'belmont'}), null);
assert.equal(briefHref('belmont', 'sales'), 'brief.html?from=sales&storefront=belmont');
assert.equal(briefHref('clay'), 'brief.html?from=map&storefront=clay');
assert.equal(storefrontHref('clay', 'demand-log', true), './?resume=1&storefront=clay#demand-log');
assert.equal(storefrontHref('stonewall', 'selection'), './?storefront=stonewall#selection');
const resumeSales = {
  siteIds: ['clay', 'stonewall'], volume: 'slow', channelView: 'delivery',
  channels: [{ticket: 10, cost: null, fee: 0}, {ticket: 14, cost: 5, fee: 0}, {ticket: 25, cost: 9, fee: 25}],
  siteOrders: [{id: 'clay', counts: [null, null, 145]}],
};
assert.deepEqual(validateSalesMix(resumeSales), resumeSales);
assert.equal(validateSalesMix({...resumeSales, channelView: 'unknown'}), null);
assert.equal(validateSalesMix({...resumeSales, leaseBasis: 'all-in'}).leaseBasis, 'all-in');
assert.equal(validateSalesMix({...resumeSales, leaseBasis: 'unknown'}), null);

const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const storage = new Map();
Object.defineProperty(globalThis, 'sessionStorage', {configurable: true, value: {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
}});
try {
  assert.deepEqual(loadLeaseEstimates(), []);
  saveLeaseEstimates([
    {id: 'clay', quotedBase: 1400, leaseCharges: 0, tenantCosts: null, signingCash: 1500, notes: 'discard'},
    {id: 'stonewall', quotedBase: '1200', leaseCharges: -1, tenantCosts: 0},
    {id: '<invalid>'},
  ]);
  assert.deepEqual(loadLeaseEstimates(), [
    {id: 'clay', quotedBase: 1400, leaseCharges: 0, tenantCosts: null, signingCash: 1500},
    {id: 'stonewall', quotedBase: null, leaseCharges: null, tenantCosts: 0, signingCash: null},
  ]);
  storage.set([...storage.keys()][0], ' '.repeat(20_000));
  assert.deepEqual(loadLeaseEstimates(), []);
} finally {
  if (storageDescriptor) Object.defineProperty(globalThis, 'sessionStorage', storageDescriptor);
  else delete globalThis.sessionStorage;
}
assert.equal(parseAngle('{"angle":"local-search","promise":"guaranteed profit"}'), null);
assert.equal(parseAngle('{"angle":"invented-price"}'), null);
assert.equal(parseAngle('{"angle":"__proto__"}'), null);
const context = {concept: 'Coffee shop', market: 'Richmond', intent: 'search', notes: 'Test morning pickup'};
assert.match(draft('local-search', context).copy, /coffee shop in Richmond/);
assert.equal(draft('local-search', context).cta, 'Join the opening list');
let released = false;
assert.equal(await selectOnDevice({availability: async () => 'available', create: async () => ({
  prompt: async () => '{"angle":"opening-interest"}', destroy: () => { released = true; },
})}, context), 'opening-interest');
assert.equal(released, true);
assert.equal(await selectOnDevice({availability: async () => 'downloadable', create: async () => assert.fail('Unexpected download')}, context), null);
console.log('Verified release assets, parcel and tract links, taxes, VDOT counts, lease rankings, lease costs, sales mix, and launch ad output.');

const [west, south, east, north] = study.bounds;
const step = study.heatStep;
const points = [];
for (let longitude = west + step; longitude <= east - step; longitude += step) {
  for (let latitude = south + step; latitude <= north - step; latitude += step) points.push({longitude, latitude});
}
const summaryOnly = {collect: false};
function referenceGrid(records, radius) {
  const cells = [];
  for (const point of points) {
    const {score} = scoreSite(point, records, radius, study.bounds, summaryOnly);
    if (score !== null) cells.push({...point, score});
  }
  return cells;
}
const gridConcepts = [study.defaultCategory, 'restaurant'];
for (const concept of gridConcepts) {
  const records = marketPlaces(places.records, concept);
  for (const [radius] of study.radiusOptions) {
    assert.deepEqual(buildHeatGrid(records, radius, study.bounds, step), referenceGrid(records, radius), `${concept}, ${radius} mi`);
  }
}
console.log(`Heat grid matched the original scoring and drawing order for ${points.length * gridConcepts.length * study.radiusOptions.length} cells.`);

if (process.argv.includes('--benchmark')) {
  const time = run => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  const median = samples => samples.sort((a, b) => a - b)[2].toFixed(1);
  for (const [category, radius] of [[study.defaultCategory, study.defaultRadius], ['restaurant', 1]]) {
    const records = marketPlaces(places.records, category);
    const before = () => referenceGrid(records, radius);
    const after = () => buildHeatGrid(records, radius, study.bounds, step);
    before();
    after();
    const baseline = [];
    const optimized = [];
    for (let run = 0; run < 5; run++) {
      baseline.push(time(before));
      optimized.push(time(after));
    }
    console.log(`Heat grid, ${category} at ${radius} mi, 5-run median: ${median(baseline)} ms original loop, ${median(optimized)} ms optimized.`);
  }
}
