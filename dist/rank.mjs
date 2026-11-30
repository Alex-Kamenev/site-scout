import {scoring} from './config.mjs';
import {leaseCost, scoreSite} from './model.mjs';

const by = field => (a, b) => b[field] - a[field] || a.id.localeCompare(b.id);
const positions = ordered => new Map(ordered.map(({id}, index) => [id, index + 1]));

/** Precompute address-level facts that are independent of budget and search interest. */
export function measureLeases({catalog, places, radius, bounds}) {
  return catalog.leases.map(lease => ({
    ...lease,
    stats: scoreSite(lease, places, radius, bounds),
    cost: leaseCost(lease, catalog.leases),
    market: lease.demandMarket ?? catalog.defaultDemandMarket,
  }));
}

/** Score reach as three bounded, independent signals. Populations may overlap. */
function scoreAccess(metrics) {
  if (!metrics) return null;
  return 100 * scoring.accessSignals.reduce((total, [field, anchor, weight]) =>
    total + weight * Math.min(1, Math.log1p(metrics[field]) / Math.log1p(anchor)), 0);
}

/** Rank priced, in-budget leases on map fit and rent and add comparable city interest. */
export function rankLeases({catalog, places, radius, bounds, budget, search, measured, access}) {
  const entries = (measured ?? measureLeases({catalog, places, radius, bounds})).map(lease => {
    const {stats, cost, market} = lease;
    const index = search?.indices[market] ?? null;
    const inBudget = budget > 0 && cost.base !== null && cost.base <= budget;
    const baseScore = inBudget && stats.score !== null ? scoring.leaseMapWeight * stats.score +
      (1 - scoring.leaseMapWeight) * (1 - cost.base / budget) * 100 : null;
    return {...lease, stats, cost, market, index, inBudget, baseScore, accessScore: scoreAccess(access?.[lease.id])};
  });
  const eligible = entries.filter(lease => lease.baseScore !== null);
  const useSearch = eligible.length > 1 && eligible.every(lease => lease.index !== null) &&
    new Set(eligible.map(lease => lease.market)).size > 1;
  const useAccess = eligible.length > 1 && eligible.every(lease => lease.accessScore !== null);
  for (const lease of eligible) {
    lease.combined = useSearch ? (1 - scoring.searchWeight) * lease.baseScore + scoring.searchWeight * lease.index : lease.baseScore;
    lease.finalScore = useAccess ? (1 - scoring.leaseAccessWeight) * lease.combined + scoring.leaseAccessWeight * lease.accessScore : lease.combined;
  }
  const basePositions = positions(eligible.sort(by('baseScore')));
  const searchPositions = useSearch ? positions(eligible.sort(by('combined'))) : basePositions;
  if (useAccess) eligible.sort(by('finalScore'));
  const ranked = eligible.map((lease, index) => ({
    ...lease, before: basePositions.get(lease.id), after: searchPositions.get(lease.id), finalRank: index + 1,
  }));
  return {useSearch, useAccess, ranked, unranked: entries.filter(lease => lease.baseScore === null)};
}
