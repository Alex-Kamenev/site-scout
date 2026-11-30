import {concepts, inputLimits, study} from './config.mjs';
import {mappedCategoryName} from './business-catalog.mjs';
import {leaseCostLimit} from './model.mjs';
import {salesLimits} from './sales-model.mjs';

const KEY = 'site-scout-brief-v1';
const SALES_KEY = 'site-scout-sales-v1';
const LEASE_KEY = 'site-scout-leases-v1';
const salesRecordLimit = 16_384;
const validSiteId = value => typeof value === 'string' && /^[a-z0-9-]{1,80}$/.test(value);
const validNumber = (value, max) => Number.isFinite(value) && value >= 0 && value <= max;
const validCostInput = (value, max) => value === null || validNumber(value, max);
const leaseInput = value => validNumber(value, leaseCostLimit) ? value : null;

/** Keep the destination storefront in the link itself so opening it in another tab works. */
export function briefHref(leaseId, from = 'map') {
  const query = new URLSearchParams({from});
  if (validSiteId(leaseId)) query.set('storefront', leaseId);
  return `brief.html?${query}`;
}

export function storefrontHref(leaseId, section, resume = false) {
  const query = new URLSearchParams();
  if (resume) query.set('resume', '1');
  if (validSiteId(leaseId)) query.set('storefront', leaseId);
  return `./${query.size ? `?${query}` : ''}#${section}`;
}

/** Read only the versioned, minimal selection needed to reproduce the comparison. */
export function validateSelection(value) {
  if (!value || !(Object.hasOwn(concepts, value.concept) || mappedCategoryName(value.concept)) ||
      !study.radiusOptions.some(([radius]) => radius === value.radius) ||
      !Number.isFinite(value.budget) || value.budget < 0 || value.budget > study.maxBudget ||
      !(value.includeAccess === undefined || typeof value.includeAccess === 'boolean') ||
      !(value.leaseId === null || validSiteId(value.leaseId))) return null;
  return {concept: value.concept, radius: value.radius, budget: value.budget, leaseId: value.leaseId, includeAccess: value.includeAccess ?? true};
}

export function saveSelection(selection) {
  const record = validateSelection(selection);
  if (record) {
    try { sessionStorage.setItem(KEY, JSON.stringify(record)); } catch { /* The brief can use its default inputs. */ }
  }
}

export function loadSelection() {
  try { return validateSelection(JSON.parse(sessionStorage.getItem(KEY))); } catch { return null; }
}

/** Keep only the user's sales inputs and the IDs of the two spaces being compared. */
export function validateSalesMix(value) {
  if (!value || !Array.isArray(value.siteIds) || value.siteIds.length !== 2 ||
      !Array.from(value.siteIds).every(validSiteId) || value.siteIds[0] === value.siteIds[1] ||
      !['slow', 'base', 'busy'].includes(value.volume) || !Array.isArray(value.channels) || value.channels.length !== 3 ||
      !Array.isArray(value.siteOrders) || value.siteOrders.length > inputLimits.leaseRows) return null;
  const channelView = value.channelView ?? 'all';
  if (!['all', 'walk-in', 'pickup', 'delivery'].includes(channelView)) return null;
  const leaseBasis = value.leaseBasis;
  if (leaseBasis !== undefined && !['base', 'all-in'].includes(leaseBasis)) return null;
  const channels = [];
  for (const channel of value.channels) {
    if (!channel || !validCostInput(channel.ticket, salesLimits.ticket) ||
        !validCostInput(channel.cost, salesLimits.cost) || !validCostInput(channel.fee, salesLimits.fee)) return null;
    channels.push({ticket: channel.ticket, cost: channel.cost, fee: channel.fee});
  }
  const siteOrders = new Map();
  for (const entry of value.siteOrders) {
    if (!entry || !validSiteId(entry.id) || siteOrders.has(entry.id) ||
        !Array.isArray(entry.counts) || entry.counts.length !== 3 ||
        !Array.from(entry.counts).every(count => count === null ||
          Number.isInteger(count) && validNumber(count, salesLimits.orders))) return null;
    siteOrders.set(entry.id, {id: entry.id, counts: [...entry.counts]});
  }
  const record = {siteIds: [...value.siteIds], volume: value.volume, channelView, channels, siteOrders: [...siteOrders.values()]};
  if (leaseBasis !== undefined) record.leaseBasis = leaseBasis;
  return record;
}

export function saveSalesMix(value) {
  const record = validateSalesMix(value);
  if (record) {
    try { sessionStorage.setItem(SALES_KEY, JSON.stringify(record)); } catch { /* The comparison can start fresh. */ }
  }
}

export function loadSalesMix() {
  try {
    const raw = sessionStorage.getItem(SALES_KEY);
    return raw && raw.length <= salesRecordLimit ? validateSalesMix(JSON.parse(raw)) : null;
  } catch { return null; }
}

function sanitizeLeaseEstimates(records) {
  if (!Array.isArray(records) || records.length > inputLimits.leaseRows) return [];
  const leases = new Map();
  for (const row of records) {
    if (!row || !validSiteId(row.id) || leases.has(row.id)) continue;
    leases.set(row.id, {
      id: row.id, quotedBase: leaseInput(row.quotedBase), leaseCharges: leaseInput(row.leaseCharges),
      tenantCosts: leaseInput(row.tenantCosts), signingCash: leaseInput(row.signingCash),
    });
  }
  return [...leases.values()];
}

/** Keep estimates in this tab and normalize incomplete or invalid fields to unknown. */
export function saveLeaseEstimates(records) {
  try {
    const raw = JSON.stringify(sanitizeLeaseEstimates(records));
    if (raw.length <= salesRecordLimit) sessionStorage.setItem(LEASE_KEY, raw);
  } catch { /* The comparison still works without storage. */ }
}

export function loadLeaseEstimates() {
  try {
    const raw = sessionStorage.getItem(LEASE_KEY);
    return raw && raw.length <= salesRecordLimit ? sanitizeLeaseEstimates(JSON.parse(raw)) : [];
  } catch { return []; }
}
