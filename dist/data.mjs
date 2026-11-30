import {concepts, inputLimits, listingHosts, study} from './config.mjs';
import {marketBackup} from './snapshot-catalog.mjs';

const leaseBases = new Set(['NNN', 'Modified gross', null]);
const roads = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified']);
const text = (value, max = inputLimits.inputLabel) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const key = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value);
const array = (value, min, max) => Array.isArray(value) && value.length >= min && value.length <= max;
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const point = (longitude, latitude, bounds = study.bounds) => inRange(longitude, bounds[0], bounds[2]) && inRange(latitude, bounds[1], bounds[3]);
const unique = values => new Set(values).size === values.length;
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const trafficLayer = /^https:\/\/services\.arcgis\.com\/p5v98VHDX9Atv3l7\/ArcGIS\/rest\/services\/VDOT_Bidirectional_Traffic_Volume_(\d{4})\/FeatureServer\/0$/;
const zoningHosts = {
  'City of Richmond': ['cor.maps.arcgis.com', 'services1.arcgis.com', 'www.rva.gov', 'richmondva.legistar.com'],
  'Hanover County': ['parcelmap.hanovercounty.gov', 'maps.civ.quest', 'www.hanovercounty.gov', 'www.hanovercounty.gov'],
};
const localEventHosts = new Set([
  'www.axios.com', 'www.artefice.cafe', 'www.wtvr.com', 'www.12onyourside.com',
  'richmondmagazine.com', 'pressroom.virginia.org', 'www.styleweekly.com', 'styleweekly.com',
]);

function httpsLink(value, host) {
  const url = text(value, 512) ? URL.parse(value) : null;
  return url?.protocol === 'https:' && url.host === host && !url.username && !url.password;
}

function coordinates(value, depth, bounds) {
  if (!array(value, 0, 35_000)) return false;
  if (depth === 0) return value.length === 2 && point(...value, bounds);
  return value.every(part => coordinates(part, depth - 1, bounds));
}

const geometryDepth = {Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3};
function shape(value, bounds, level = 0) {
  if (!value || level > 2) return false;
  if (value.type === 'GeometryCollection') return array(value.geometries, 0, 64) && value.geometries.every(part => shape(part, bounds, level + 1));
  return Object.hasOwn(geometryDepth, value.type) && coordinates(value.coordinates, geometryDepth[value.type], bounds);
}

function trafficGeometry(geometry) {
  const line = value => array(value, 2, 2000) && value.every(pair => array(pair, 2, 2) && point(...pair));
  return geometry?.type === 'LineString' ? line(geometry.coordinates) :
    geometry?.type === 'MultiLineString' && array(geometry.coordinates, 1, 50) && geometry.coordinates.every(line);
}

function validateTraffic(traffic) {
  if (!Number.isInteger(traffic?.year) || !inRange(traffic.year, 2000, 2100) ||
      trafficLayer.exec(traffic.source)?.[1] !== String(traffic.year) ||
      !httpsLink(traffic.methodology, 'www.vdot.virginia.gov') ||
      !array(traffic.segments, 1, inputLimits.trafficRows) || !traffic.segments.every(segment => segment &&
        Number.isSafeInteger(segment.id) && segment.id > 0 && text(segment.name) &&
        Number.isInteger(segment.aadt) && inRange(segment.aadt, 1, 1_000_000) && segment.year === traffic.year &&
        (segment.quality === null || /^[A-Z]$/.test(segment.quality)) &&
        (segment.from === null || text(segment.from, 280)) && (segment.to === null || text(segment.to, 280)) &&
        trafficGeometry(segment.geometry)) || !unique(traffic.segments.map(segment => segment.id))) {
    throw new Error('Invalid VDOT traffic snapshot.');
  }
}

function validateZoning(zoning, leases) {
  const records = zoning?.listings;
  const types = Object.keys(concepts);
  if (!date(zoning?.checked) || !records || Object.keys(records).length !== leases.length || !leases.every(({id, address}) => {
    const item = records[id];
    const hosts = zoningHosts[item?.jurisdiction];
    const status = item?.uses;
    const notes = item?.useNotes;
    if (!hosts || item.address !== address || !httpsLink(item.source, hosts[0]) || !httpsLink(item.reviewSource, hosts[2]) ||
        !status || !notes || Object.keys(status).length !== types.length || Object.keys(notes).length !== types.length ||
        !types.every(type => ['check', 'extra-check', 'listed'].includes(status[type]) && text(notes[type], 320))) return false;
    if (item.match === 'unmatched') return item.parcelId === null && item.district === null &&
      item.recordSource === null && item.ordinanceSource === null && types.every(type => status[type] !== 'listed');
    return item.match === 'address' && text(item.parcelId, 48) && text(item.district, 48) &&
      array(item.addressPoint, 2, 2) && point(...item.addressPoint) &&
      httpsLink(item.recordSource, hosts[1]) && httpsLink(item.ordinanceSource, hosts[3]) &&
      (item.case === null || text(item.case, 100)) && (item.siteNote === null || text(item.siteNote, 320));
  })) throw new Error('Invalid parcel zoning snapshot.');
}

function validateDemographics(demographics, leases, zoning) {
  const count = value => Number.isInteger(value) && inRange(value, 0, 10_000_000);
  const groups = (rows, total) => array(rows, 3, 3) && rows.every(item => item && text(item.label, 60) &&
    count(item.count) && count(item.moe) && inRange(item.percent, 0, 100) &&
    Math.abs(item.percent - 100 * item.count / total) <= 0.051) &&
    rows.reduce((sum, item) => sum + item.count, 0) === total;
  const profiles = demographics?.listings;
  const sources = demographics?.sources;
  if (demographics?.geography !== 'Census tract' || !/^\d{4}–\d{4}$/.test(demographics.vintage) ||
      !['population', 'income', 'medianIncome'].every(key => httpsLink(sources?.[key], 'www2.census.gov')) ||
      !httpsLink(sources?.land, 'tigerweb.geo.census.gov') || !profiles || Object.keys(profiles).length !== leases.length ||
      !leases.every(({id}) => {
        const row = profiles[id];
        const jurisdiction = zoning?.listings[id].jurisdiction;
        const counties = jurisdiction === undefined ? ['51760', '51085'] :
          [jurisdiction === 'City of Richmond' ? '51760' : '51085'];
        return row && typeof row.geoid === 'string' && /^\d{11}$/.test(row.geoid) && counties.includes(row.geoid.slice(0, 5)) &&
          text(row.tract, 20) && text(row.county, 80) && count(row.population) && row.population > 0 &&
          count(row.populationMoe) && inRange(row.landSqMi, 0.00001, 1000) && count(row.density) &&
          Math.abs(row.density - row.population / row.landSqMi) <= 1 && groups(row.ages, row.population) &&
          (row.underFive === undefined || count(row.underFive?.count) && count(row.underFive.moe) && row.underFive.count <= row.ages[0].count) &&
          count(row.households) && row.households > 0 && groups(row.incomes, row.households) &&
          count(row.medianIncome) && count(row.medianIncomeMoe) && httpsLink(row.source, 'data.census.gov') &&
          new URL(row.source).pathname === `/table/ACSDT5Y${demographics.vintage.slice(-4)}.B01001` &&
          new URL(row.source).searchParams.get('g') === `1400000US${row.geoid}`;
      })) throw new Error('Invalid Census tract profile.');
}

function validateTaxes(taxes) {
  const records = taxes?.jurisdictions;
  const note = (item, host) => text(item?.text, 320) && httpsLink(item.source, host);
  if (!date(taxes?.checked) || !records || Object.keys(records).length !== Object.keys(zoningHosts).length ||
      !Object.entries(zoningHosts).every(([jurisdiction, hosts]) => {
        const item = records[jurisdiction];
        const host = hosts[2];
        return item && inRange(item.retailSales?.rate, 0, 30) && inRange(item.meals?.rate, 0, 30) &&
          inRange(item.equipment?.per100, 0, 100) &&
          [item.retailSales, item.meals, item.equipment].every(entry => httpsLink(entry.source, host)) &&
          text(item.preparedMealsNote, 320) && (!item.changeNote || note(item.changeNote, host));
      }) || !note(taxes.serviceNote, 'law.lis.virginia.gov')) throw new Error('Invalid local tax snapshot.');
}

function validateLocalEvents(activity) {
  if (activity === undefined) return;
  if (!date(activity?.checked) || !Number.isInteger(activity.year) || !inRange(activity.year, 2000, 2100) ||
      !array(activity.records, 1, 40) || !activity.records.every(row => {
        if (!key(row?.id) || !text(row.name) || !text(row.address) || !text(row.publisher, 70) ||
            !array(row.types, 1, 7) || !unique(row.types) || !row.types.every(type => Object.hasOwn(concepts, type)) ||
            !['opened', 'closed'].includes(row.status) || !['event', 'reported'].includes(row.dateKind) ||
            (row.note !== undefined && !text(row.note, 240))) return false;
        const source = text(row.source, 512) ? URL.parse(row.source) : null;
        const month = row.dateKind === 'event' && /^\d{4}-\d{2}$/.test(row.date) && date(`${row.date}-01`);
        return source && localEventHosts.has(source.host) && httpsLink(row.source, source.host) &&
          (date(row.date) || month) && row.date.slice(0, 4) === String(activity.year) && row.date <= activity.checked;
      }) || !unique(activity.records.map(row => row.id))) throw new Error('Invalid Richmond business changes.');
}

function validatePlaces(places) {
  if (places?.release !== study.release ||
      !array(places.bounds, 4, 4) || !study.bounds.every((value, index) => value === places.bounds[index])) throw new Error('Map release or study bounds do not match.');
  if (!array(places.records, 1, inputLimits.placeRows) || !places.records.every(row =>
    array(row, 7, 7) && text(row[0], 120) && text(row[1], 280) && point(row[2], row[3]) && text(row[4]) &&
    (row[5] === null || text(row[5])) && [null, 'open', 'permanently_closed', 'temporarily_closed'].includes(row[6])) || !unique(places.records.map(row => row[0]))) {
    throw new Error('Invalid or duplicate place records.');
  }
}

function validateBasemap(basemap) {
  if (basemap?.release !== study.release) throw new Error('Map release does not match.');
  function validateGeometry(layer, bounds, maxRoads) {
    if (!array(layer.roads, 1, maxRoads) || !layer.roads.every(row => array(row, 2, 2) && roads.has(row[0]) && shape(row[1], bounds)) ||
        !array(layer.water, 0, inputLimits.waterRows) || !layer.water.every(value => shape(value, bounds))) throw new Error('Invalid map geometry.');
  }
  validateGeometry(basemap, study.bounds, inputLimits.roadRows);
  if (basemap.context !== undefined) {
    if (!array(basemap.context?.bounds, 4, 4) || !basemap.context.bounds.every((value, index) => value === study.contextBounds[index])) {
      throw new Error('Regional map bounds do not match.');
    }
    validateGeometry(basemap.context, study.contextBounds, inputLimits.contextRoadRows);
  }
}

function validateMarket(market) {
  const site = item => item && key(item.id) && text(item.name) && point(item.longitude, item.latitude);
  const lease = item => site(item) && text(item.address) && leaseBases.has(item.basis) && Object.hasOwn(listingHosts, item.source) && httpsLink(item.url, listingHosts[item.source]) &&
    (item.demandMarket === undefined || text(item.demandMarket)) &&
    (item.sqft === null || Number.isInteger(item.sqft) && inRange(item.sqft, 1, 2_000_000)) &&
    (item.annualRate === null || inRange(item.annualRate, 0.01, 5000)) &&
    (item.baseRentNote === undefined || text(item.baseRentNote, 240)) &&
    (item.baseRentSource === undefined || text(item.baseRentNote, 240) && httpsLink(item.baseRentSource, 'images1.showcase.com'));
  if (!text(market?.city) || !text(market.defaultDemandMarket) || !date(market.listingsChecked) ||
      !array(market.zones, 2, inputLimits.studyRows) || !market.zones.every(site) ||
      !array(market.leases, 1, inputLimits.leaseRows) || !market.leases.every(lease) ||
      !unique([...market.zones, ...market.leases].map(item => item.id))) throw new Error('Invalid study areas or lease listings.');
}

function validateHistory(history) {
  const count = value => Number.isInteger(value) && inRange(value, 1, 10_000_000);
  const years = history?.years;
  const hasRecentCohort = history?.recentCohortYear !== undefined;
  if (!array(years, 2, 10) || !years.every((year, index) => Number.isInteger(year) && inRange(year, 1990, 2100) &&
    (!index || year === years[index - 1] + 1)) || !text(history.city) || !httpsLink(history.localSource, 'www.bls.gov') ||
    !Number.isInteger(history.cohortYear) || history.cohortThrough !== history.cohortYear + 5 ||
    (hasRecentCohort && history.recentCohortYear !== history.cohortThrough - 1) ||
    !Object.entries(concepts).every(([id, config]) => {
      const local = history.local?.[config.history ?? id];
      const national = history.national?.[config.cohort];
      const recent = hasRecentCohort
        ? count(national?.recentOpened) && inRange(national?.recentOneYear, 0, 100)
        : national?.recentOpened === undefined && national?.recentOneYear === undefined;
      return recent && text(local?.label) && array(local.counts, years.length, years.length) && local.counts.every(count) &&
        text(national?.label) && count(national.opened) && inRange(national.oneYear, 0, 100) &&
        inRange(national.fiveYears, 0, national.oneYear) && httpsLink(national.source, 'www.bls.gov');
    })) throw new Error('Invalid industry history.');
  validateLocalEvents(history.localEvents);
}

function validateTrends(trends, market) {
  const markets = new Set(market.leases.map(item => item.demandMarket ?? market.defaultDemandMarket));
  if (!trends || Object.keys(trends).length !== Object.keys(concepts).length || !Object.keys(concepts).every(concept => {
    const search = trends[concept];
    return search?.resolution === 'City' && search.network === 'Web Search' &&
      text(search.keyword) && text(search.region) && /^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/.test(search.period) &&
      httpsLink(search.source, 'trends.google.com') && /^[a-f0-9]{64}$/.test(search.csvSha256) &&
      search.indices && Object.keys(search.indices).length === markets.size &&
      [...markets].every(city => Object.hasOwn(search.indices, city) && (search.indices[city] === null ||
        Number.isInteger(search.indices[city]) && inRange(search.indices[city], 0, 100)));
  })) throw new Error('Invalid city search snapshot.');
}

function validateComparison(comparison, trends) {
  const terms = Object.entries(comparison?.weeklyAverages ?? {});
  if (!httpsLink(comparison?.source, 'trends.google.com') || !/^[a-f0-9]{64}$/.test(comparison.csvSha256) ||
    !/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/.test(comparison.period) ||
    terms.length < 2 || terms.some(([id, value]) => !Object.hasOwn(concepts, id) ||
      (trends && trends[id].period !== comparison.period) || !inRange(value, 0, 100))) throw new Error('Invalid shared search comparison.');
}

function validateAccess(access, market) {
  const sites = [...market.zones, ...market.leases];
  if (access?.release !== study.release || access.populationYear !== 2020 || !httpsLink(access.censusSource, 'tigerweb.geo.census.gov') ||
      !httpsLink(access.networkSource, 'docs.overturemaps.org') || !httpsLink(access.railSource, 'www.amtrak.com') ||
      ![access.walkMinutes, access.driveMinutes, access.busWalkMinutes].every(value => Number.isInteger(value) && inRange(value, 1, 60)) ||
      !httpsLink(access.transit?.source, 'www.ridegrtc.com') || !text(access.transit.version) ||
      !date(access.transit.serviceDate) || !/^[a-f0-9]{64}$/.test(access.transit.zipSha256) ||
      !access.sites || Object.keys(access.sites).length !== sites.length || !sites.every(({id}) => {
        const item = access.sites[id];
        return item && [item.walkResidents, item.driveResidents, item.busRoutes].every(value => Number.isInteger(value) && inRange(value, 0, 1_000_000)) &&
          text(item.railStation) && inRange(item.railMiles, 0, 30);
      })) throw new Error('Invalid storefront access snapshot.');
}

// Shared release and runtime validation, in dependency order.
const checks = {
  places: ({places}) => validatePlaces(places),
  basemap: ({basemap}) => validateBasemap(basemap),
  market: ({market}) => validateMarket(market),
  history: ({history}) => validateHistory(history),
  trends: ({trends, market}) => validateTrends(trends, market),
  comparison: ({comparison, trends}) => validateComparison(comparison, trends),
  access: ({access, market}) => validateAccess(access, market),
  traffic: ({traffic}) => validateTraffic(traffic),
  zoning: ({zoning, market}) => validateZoning(zoning, market.leases),
  demographics: ({demographics, market, zoning}) => validateDemographics(demographics, market.leases, zoning),
  taxes: ({taxes}) => validateTaxes(taxes),
};

/** Reject a release if any dataset is missing or violates the release checks. */
export function validateSnapshot(snapshot) {
  for (const check of Object.values(checks)) check(snapshot);
}

export function parseData(bytes, name) {
  if (!Object.hasOwn(inputLimits.dataBytes, name) || bytes.byteLength > inputLimits.dataBytes[name]) throw new Error('Data file exceeds its size limit.');
  return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
}

async function fetchDataset(name, limit) {
  const response = await fetch(new URL(`./data/${name}.json`, import.meta.url), {
    mode: 'same-origin', redirect: 'error', cache: name === 'history' ? 'no-cache' : 'default',
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok || Number(response.headers.get('Content-Length')) > limit ||
      !response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new Error(`Invalid ${name} response.`);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error(`${name} exceeded its size limit.`);
    }
    chunks.push(value);
  }
  const content = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    content.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return parseData(content, name);
}

/** Load the files a page uses. Include market when requesting trends, access, zoning, or demographics. */
export async function loadSnapshot(requested = Object.keys(checks)) {
  const wanted = new Set(requested);
  const names = Object.keys(checks).filter(name => wanted.has(name));
  if (names.length !== wanted.size) throw new Error('Unknown data file requested.');
  // Validate in dependency order even when requests finish in a different order.
  const results = await Promise.allSettled(names.map(name => fetchDataset(name, inputLimits.dataBytes[name])));
  const snapshot = {};
  const unavailable = [];
  const fallbacks = {
    places: () => ({release: study.release, bounds: study.bounds, records: []}),
    basemap: () => ({release: study.release, roads: [], water: []}),
    market: () => structuredClone(marketBackup),
  };
  for (const [index, name] of names.entries()) {
    const result = results[index];
    if (result.status === 'fulfilled') {
      snapshot[name] = result.value;
      try {
        checks[name](snapshot);
        continue;
      } catch {
        // An invalid file follows the same fallback path as a missing one.
      }
    }
    unavailable.push(name);
    snapshot[name] = fallbacks[name]?.() ?? null;
  }
  return {...snapshot, unavailable};
}
