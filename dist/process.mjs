import {loadSnapshot} from './data.mjs';
import {marketPlaces} from './model.mjs';
import {rankLeases} from './rank.mjs';
import {study} from './config.mjs';
import {storefrontHref} from './session.mjs';

const report = document.getElementById('release-report');

function drawRanks(leases) {
  const table = document.createElement('table');
  table.createCaption().textContent = `Coffee shop · ${study.defaultRadius} mi radius · ${study.defaultBudget.toLocaleString('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0})}/mo base rent limit`;
  const labels = table.createTHead().insertRow();
  for (const text of ['Storefront', 'Map and rent', 'With city search', 'With travel too']) {
    const label = document.createElement('th');
    label.scope = 'col';
    label.textContent = text;
    labels.append(label);
  }
  const body = table.createTBody();
  for (const lease of leases) {
    const row = body.insertRow();
    const title = document.createElement('th');
    title.scope = 'row';
    const link = document.createElement('a');
    link.href = storefrontHref(lease.id, 'selection');
    link.textContent = lease.name;
    title.append(link);
    row.append(title);
    for (const value of [lease.before, lease.after, lease.finalRank]) row.insertCell().textContent = String(value);
  }
  document.getElementById('rank-proof').replaceChildren(table);
}

/** Verify this served release and recalculate its public example with the shared model. */
async function checkRelease() {
  const {places, market, trends, access, unavailable} = await loadSnapshot(['places', 'market', 'trends', 'access']);
  if (unavailable.length) {
    report.textContent = `This example is missing ranking data (${unavailable.length} files).`;
    return;
  }
  const result = rankLeases({catalog: market, places: marketPlaces(places.records, study.defaultCategory),
    radius: study.defaultRadius, bounds: places.bounds, budget: study.defaultBudget, search: trends[study.defaultCategory], access: access.sites});
  const without = result.ranked.find(lease => lease.before === 1);
  const withSearch = result.ranked.find(lease => lease.after === 1);
  if (!without || !withSearch || !result.useSearch || !result.useAccess) throw new Error('Default comparison is incomplete.');
  const withTravel = result.ranked[0];
  const summary = [`${without.name} leads on map fit and rent.`];
  if (withSearch.id !== without.id) summary.push(`City search puts ${withSearch.name} first.`);
  if (withTravel.id !== withSearch.id) summary.push(`Travel access puts ${withTravel.name} first.`);
  report.textContent = summary.join(' ');
  drawRanks(result.ranked);
}

checkRelease().catch(() => { report.textContent = 'The browser couldn’t check this release. Reload and try again.'; });
