import {activityCategories, concepts, scoring} from './config.mjs';
import {businessTag, mappedCategoryName} from './business-catalog.mjs';

const activity = new Set(activityCategories);
const radians = degrees => degrees * Math.PI / 180;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Great-circle distance for longitude and latitude pairs, in statute miles. */
export function distanceMiles(a, b) {
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 3958.76 * 2 * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}

/** Partition closure observations from places eligible for current map fit. */
export function marketPlaces(records, category, {closed = false} = {}) {
  const {basic, detail} = concepts[category] ?? {};
  const mapped = mappedCategoryName(category);
  return records.flatMap(([id, name, longitude, latitude, categoryName, categoryDetail, status]) => {
    const competitor = mapped ? businessTag(categoryName, categoryDetail) === mapped :
      basic?.includes(categoryName) || detail?.includes(categoryDetail) || false;
    const include = closed ? status === 'permanently_closed' && competitor :
      (status === 'open' || status === null) && (competitor || activity.has(categoryName));
    return include ? [{id, name, longitude, latitude, status, competitor}] : [];
  });
}

/** Score sites with a full search radius and enough mapped examples of that business type. */
export function scoreSite(site, places, radius, bounds, {collect = true} = {}) {
  const {longitude, latitude} = site;
  const [west, south, east, north] = bounds;
  const latPadding = radius / 68.9;
  const lonPadding = radius / (68.9 * Math.cos(radians(latitude)));
  const complete = longitude - lonPadding >= west && longitude + lonPadding <= east && latitude - latPadding >= south && latitude + latPadding <= north;
  const competitors = [];
  let activity = 0;
  let competitorCount = 0;
  let categoryCount = 0;
  let nearest = null;
  for (const place of places) {
    if (place.competitor) categoryCount += 1;
    if (Math.abs(place.latitude - latitude) > latPadding || Math.abs(place.longitude - longitude) > lonPadding) continue;
    const miles = distanceMiles(site, place);
    if (miles > radius) continue;
    if (place.competitor) {
      competitorCount += 1;
      nearest = nearest === null ? miles : Math.min(nearest, miles);
      if (collect) competitors.push({...place, miles});
    } else activity += 1;
  }
  competitors.sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name));
  const density = competitorCount / (Math.PI * radius ** 2);
  const activityFit = clamp(Math.log1p(activity / (Math.PI * radius ** 2)) / Math.log1p(scoring.activityDensityCap), 0, 1);
  const room = scoring.neighborDensityWeight / (1 + density / scoring.competitorDensityHalfWeight) +
    (1 - scoring.neighborDensityWeight) * clamp((nearest ?? radius) / radius, 0, 1);
  // A flat empty area offers too little evidence for a site ranking.
  const score = complete && categoryCount >= scoring.minimumCategoryPlaces && (activity + competitorCount) >= scoring.minimumSignals ?
    100 * (scoring.activityWeight * activityFit + (1 - scoring.activityWeight) * room) : null;
  return {score, complete, competitors, activity, nearest, categoryCount};
}

export function leaseCost(lease, listings) {
  const base = lease.annualRate > 0 && lease.sqft > 0 ? lease.annualRate * lease.sqft / 12 : null;
  const peers = listings.filter(item => item.id !== lease.id && item.basis && item.basis === lease.basis && item.annualRate > 0)
    .map(item => item.annualRate).sort((a, b) => a - b);
  const middle = Math.floor(peers.length / 2);
  const median = peers.length >= scoring.minimumLeasePeers ? (peers[middle] + peers[Math.floor((peers.length - 1) / 2)]) / 2 : null;
  const rateDifference = median !== null && lease.annualRate > 0 ? (lease.annualRate / median - 1) * 100 : null;
  return {base, median, rateDifference, peers: peers.length};
}

export const leaseCostLimit = 10_000_000;

const leaseCents = amount => Number.isFinite(amount) && amount >= 0 && amount <= leaseCostLimit
  ? Math.round((amount + Number.EPSILON * amount) * 100) || 0 : null;

/** Add the known monthly occupancy costs, keeping cash due at signing separate. */
export function estimateLeaseCost(listedBase, extras = {}) {
  const quoted = extras?.quotedBase != null;
  const base = leaseCents(quoted ? extras.quotedBase : listedBase);
  const leaseCharges = leaseCents(extras?.leaseCharges);
  const tenantCosts = leaseCents(extras?.tenantCosts);
  const signingCash = leaseCents(extras?.signingCash);
  const monthly = base !== null && leaseCharges !== null && tenantCosts !== null
    ? base + leaseCharges + tenantCosts : null;
  return {
    base: base === null ? null : base / 100,
    baseSource: base === null ? null : quoted ? 'quote' : 'listing',
    leaseCharges: leaseCharges === null ? null : leaseCharges / 100,
    tenantCosts: tenantCosts === null ? null : tenantCosts / 100,
    signingCash: signingCash === null ? null : signingCash / 100,
    monthly: monthly === null || monthly > 100 * leaseCostLimit ? null : monthly / 100,
  };
}

/** Estimate required sales from user assumptions and a published base rent. */
export function breakEven(baseRent, {ticket, variableCost, fixed, days}) {
  const values = [baseRent, ticket, variableCost, fixed, days];
  if (values.some(value => !Number.isFinite(value) || value < 0 || value > leaseCostLimit) ||
      ticket - variableCost < 0.01 || !Number.isInteger(days) || days < 1 || days > 31) return null;
  const contribution = ticket - variableCost;
  const transactions = Math.ceil((baseRent + fixed) / contribution);
  const transactionsPerDay = Math.ceil(transactions / days);
  return {transactions, transactionsPerDay, revenuePerMonth: transactions * ticket};
}
