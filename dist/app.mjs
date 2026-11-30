import {concepts, diningSpending, financeExample, neighborhoodContext, scoring, study, trafficBands} from './config.mjs';
import {setupBusinessBrowser} from './business-browser.mjs';
import {buildBusinessCatalog, foodAndDrinkIdeas} from './business-catalog.mjs';
import {loadSnapshot} from './data.mjs';
import {setupDemandLog} from './demand.mjs';
import {startCityIntro} from './intro.mjs?v=11';
import {breakEven, clamp, distanceMiles, marketPlaces, scoreSite} from './model.mjs';
import {createMap} from './map.mjs';
import {measureLeases, rankLeases} from './rank.mjs';
import {setupSalesMix} from './sales.mjs';
import {briefHref, loadSelection, saveSelection, storefrontHref} from './session.mjs';

const find = id => document.getElementById(id);
const category = find('category');
const radius = find('radius');
const budget = find('budget');
const status = find('status');
const selection = find('selection');
const source = find('search-source');
const mapLayer = find('map-layer');
const financeFields = Object.keys(financeExample).map(id => find(id));
const number = new Intl.NumberFormat('en-US');
const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
const usdCents = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'});
const day = new Intl.DateTimeFormat('en-US', {dateStyle: 'medium', timeZone: 'UTC'});
const month = new Intl.DateTimeFormat('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'});
const integer = value => value === null ? 'N/A' : Math.round(value).toString();
const dollars = value => usd.format(value);
const distance = miles => `${miles.toFixed(2)} mi`;
const formatDay = value => day.format(new Date(value));
const zoningStatus = {'listed': 'Use listed in district', 'check': 'Verify this use', 'extra-check': 'Ask about restrictions'};
const dataLabels = {places: 'mapped businesses', basemap: 'street map', history: 'business history',
  trends: 'city search interest', comparison: 'business idea comparisons', access: 'travel reach',
  zoning: 'parcel zoning', traffic: 'traffic counts', demographics: 'neighborhood profiles', taxes: 'local taxes'};
const trafficQuality = {
  A: 'Full-year continuous count',
  B: 'Selected continuous count',
  F: 'Short-term count adjusted to a yearly average',
  G: 'Short-term count adjusted for traffic growth',
  M: 'Estimate without a count on this segment',
};

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(label, url) {
  const node = make('a', '', label);
  node.href = url;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}

function action(label, run) {
  const node = make('button', 'text-btn', label);
  node.type = 'button';
  node.addEventListener('click', run);
  return node;
}

function metrics(pairs) {
  const grid = make('dl', 'metrics');
  for (const [label, value] of pairs) {
    const cell = make('div');
    cell.append(make('dt', '', label), make('dd', '', value));
    grid.append(cell);
  }
  return grid;
}

function meter(value, max) {
  const bar = make('progress');
  bar.max = max;
  bar.value = value;
  bar.setAttribute('aria-hidden', 'true');
  return bar;
}

function zoningDetails(item, mode) {
  const section = make('section', 'zoning-card');
  const title = make('h3', '', 'Zoning before you sign');
  const status = item.uses[mode] ?? 'check';
  const tag = make('span', `zoning-label ${status}`, zoningStatus[status]);
  section.append(title, tag);
  const location = item.district ? `${item.jurisdiction} · ${item.district} · Parcel ${item.parcelId}` :
    `${item.jurisdiction} · Parcel not matched`;
  section.append(make('p', '', item.useNotes[mode] ?? 'Ask the zoning office if your planned use is allowed at this address.'), make('p', 'subtitle', location));
  if (mode === 'bar') {
    const question = make('p', 'zoning-question', `“Can I open a cocktail bar at ${item.address}? What approvals would I need for my hours, alcohol service, and any entertainment?”`);
    section.append(question);
  }
  if (item.siteNote) section.append(make('p', '', item.siteNote));
  const zoningOffice = item.jurisdiction === 'City of Richmond' ? 'Richmond Zoning' : 'Hanover Zoning';
  const steps = make('div', 'record-links zoning-actions');
  steps.append(link(`Ask ${zoningOffice}`, item.reviewSource));
  if (mode === 'bar') steps.append(link('Check Virginia ABC licenses', 'https://www.abc.virginia.gov/licenses/retail-licenses'));
  section.append(steps);
  const sourcePanel = make('details', 'zoning-sources');
  const links = make('div', 'record-links');
  links.append(link('Open parcel map', item.source));
  if (item.recordSource) links.append(link('Zoning record', item.recordSource));
  if (item.ordinanceSource) links.append(link('Read the zoning rules', item.ordinanceSource));
  sourcePanel.append(make('summary', '', 'Parcel and zoning sources'), links);
  section.append(sourcePanel);
  return section;
}

function siteDetails(id, label, open) {
  const section = make('details', 'site-facts');
  section.id = id;
  section.open = open;
  section.append(make('summary', '', label));
  return section;
}

function tractDetails(profile, demographics, {open, showSpending, showContext, showFamilies, nearbyCampus}) {
  const section = siteDetails('tract-details', 'Neighborhood by the numbers', open);
  const distribution = make('div', 'tract-breakdowns');
  for (const [heading, rows] of [['Age of residents', profile.ages], ['Household income', profile.incomes]]) {
    const block = make('div');
    const list = make('dl', 'tract-breakdown');
    for (const row of rows) {
      const line = make('div');
      line.append(make('dt', '', row.label), make('dd', '', `${number.format(row.percent)}%`), meter(row.percent, 100));
      list.append(line);
    }
    block.append(make('h4', '', heading), list);
    distribution.append(block);
  }
  const sources = make('div', 'record-links');
  sources.append(link('Age and population', profile.source),
    link('Income brackets', profile.source.replace('B01001', 'B19001')),
    link('Median income', profile.source.replace('B01001', 'B19013')),
    link('Census land area', demographics.sources.land));
  const spending = siteDetails('dining-spending', 'U.S. dining spending by income', showSpending);
  const bands = make('dl', 'tax-rates');
  for (const [income, amount] of diningSpending.incomeBands) {
    const row = make('div');
    row.append(make('dt', '', income), make('dd', '', dollars(amount)));
    bands.append(row);
  }
  spending.append(make('p', 'subtitle', `${diningSpending.year} U.S. yearly averages for food away from home by income before tax. The survey counts people or groups who share expenses.`),
    bands, link('BLS spending table', diningSpending.source));
  const context = siteDetails('neighborhood-context', 'Population change, colleges, and retail', showContext);
  const population = neighborhoodContext.population[profile.county];
  if (Array.isArray(population)) {
    const [previous, latest] = population;
    const percentChange = (latest - previous) / previous * 100;
    context.append(make('p', 'subtitle', `${profile.county} population changed by ${percentChange.toFixed(2)}% from July 2024 to July 2025 (${number.format(previous)} to ${number.format(latest)} residents).`),
      link('Census annual population estimates', neighborhoodContext.population.source));
  }
  if (nearbyCampus) context.append(make('p', 'subtitle', `${nearbyCampus.name} is ${distance(nearbyCampus.miles)} away in a straight line. Check term dates when planning a test.`),
    link('Campus details', nearbyCampus.source));
  if (profile.county === 'Richmond city') {
    const {establishments: [previous, latest], source} = neighborhoodContext.richmondRetail;
    context.append(make('p', 'subtitle', `Richmond city averaged ${number.format(latest)} private retail establishments in 2025 and ${number.format(previous)} in 2024. This measures how many businesses were operating.`),
      link('BLS retail establishment counts', source));
  }
  const families = siteDetails('family-context', 'Young children in the area', showFamilies);
  if (profile.underFive) {
    const {count, moe} = profile.underFive;
    families.append(make('p', 'subtitle', `This Census tract has an estimated ${number.format(count)} children under five (±${number.format(moe)}), based on the ${demographics.vintage} survey.`),
      link('Census tract age estimates', profile.source));
  }
  const youngChildren = neighborhoodContext.youngChildren[profile.county];
  if (Array.isArray(youngChildren)) {
    const [previous, latest] = youngChildren;
    const change = new Intl.NumberFormat('en-US', {style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2}).format((latest - previous) / previous);
    families.append(make('p', 'subtitle', `${profile.county} had ${number.format(latest)} children under five in July 2025, a change of ${change} from July 2024.`),
      link('Census annual population by age', neighborhoodContext.youngChildren.source));
  }
  section.append(make('p', 'subtitle', `Census tract ${profile.tract}, ${profile.county} · ${demographics.vintage} ACS estimates`),
    metrics([['People per land sq mi', number.format(profile.density)],
      ['Median household income', dollars(profile.medianIncome)]]),
    distribution,
    make('p', 'subtitle', `Estimated ${number.format(profile.population)} residents (±${number.format(profile.populationMoe)}). Median income has a margin of error of ±${dollars(profile.medianIncomeMoe)}.`),
    sources, families, spending, context);
  return section;
}

function taxDetails(item, taxes, mode, open) {
  const section = siteDetails('tax-details', 'Local taxes', open);
  const rows = [
    ['General retail sales tax', `${number.format(item.retailSales.rate)}%`, item.retailSales.source],
    ['Local meals tax', item.meals.rate ? `${number.format(item.meals.rate)}%` : 'None', item.meals.source],
    ['Business equipment tax', `${usdCents.format(item.equipment.per100)} per $100 assessed`, item.equipment.source],
  ];
  const list = make('dl', 'tax-rates');
  for (const [label, value, source] of rows) {
    const row = make('div');
    const term = make('dt');
    term.append(link(label, source));
    row.append(term, make('dd', '', value));
    list.append(row);
  }
  section.append(make('p', 'subtitle', `Rates checked ${formatDay(taxes.checked)}`), list);
  if (mode === 'salon') {
    section.append(make('p', 'subtitle', taxes.serviceNote.text), link('Virginia rule for services', taxes.serviceNote.source));
  } else if (Object.hasOwn(concepts, mode)) {
    section.append(make('p', 'subtitle', item.preparedMealsNote));
  }
  if (item.changeNote) section.append(make('p', 'subtitle', item.changeNote.text), link('City tax update', item.changeNote.source));
  return section;
}

function showTrafficCount(traffic, segment) {
  const box = find('traffic-reading');
  box.replaceChildren();
  box.hidden = !segment;
  if (!segment) return;
  box.append(make('h3', '', segment.name));
  if (segment.from && segment.to) box.append(make('p', 'row-meta', `${segment.from} to ${segment.to}`));
  box.append(make('p', 'traffic-value', `${number.format(segment.aadt)} vehicles per day`),
    make('p', 'row-meta', `${segment.year} average for this stretch of road, counting both directions.`));
  if (segment.quality) box.append(make('p', 'row-meta', `${trafficQuality[segment.quality] ?? 'VDOT quality'} (code ${segment.quality})`));
  box.append(link('Open this VDOT record', `${traffic.source}/${segment.id}?f=pjson`));
}

function localBusinessChanges(activity, mode) {
  const card = make('article', 'history-local');
  card.append(make('h3', '', activity ? `${activity.year} openings and closures` : 'Recent openings and closures'),
    make('p', '', `Richmond city · ${concepts[mode].label}`));
  if (!activity) {
    card.append(make('p', '', 'The local activity list is unavailable in this snapshot.'));
    return card;
  }
  const records = activity.records.filter(row => row.types.includes(mode)).sort((a, b) => b.date.localeCompare(a.date));
  card.append(make('p', 'history-note', `A sample of reported changes, checked ${formatDay(activity.checked)}.`));
  if (!records.length) {
    card.append(make('p', '', `This sample has no verified ${activity.year} changes for this business type.`));
    return card;
  }
  const list = make('ul', 'history-events');
  for (const row of records) {
    const item = make('li');
    const eventDate = row.date.length === 7 ? month.format(new Date(`${row.date}-01`)) : formatDay(row.date);
    const status = make('p', 'history-event-date');
    const time = make('time', '', row.dateKind === 'reported' ? `Reported ${eventDate}` : eventDate);
    time.dateTime = row.date;
    status.append(make('span', `history-event-status ${row.status}`, row.status === 'opened' ? 'Opened' : 'Closed'), time);
    const evidence = link(row.publisher, row.source);
    evidence.setAttribute('aria-label', `Source for ${row.name} on ${row.publisher}`);
    item.append(status, make('h4', '', row.name), make('p', '', row.address));
    if (row.note) item.append(make('p', '', row.note));
    item.append(evidence);
    list.append(item);
  }
  card.append(list);
  return card;
}

function showHistory(history, mode) {
  const local = history.local[concepts[mode].history ?? mode];
  const cohort = history.national[concepts[mode].cohort];
  const earliest = local.counts[0];
  const latest = local.counts.at(-1);
  const change = latest - earliest;
  const startYear = history.years[0];
  const endYear = history.years.at(-1);
  const block = (title, description, pairs, max, notes, source, url) => {
    const card = make('div');
    const series = make('dl', 'history-series');
    for (const [label, value, display] of pairs) {
      const item = make('div');
      const result = make('dd');
      result.append(meter(value, max), make('span', '', display));
      item.append(make('dt', '', label), result);
      series.append(item);
    }
    card.append(make('h3', '', title), make('p', '', description), series, make('p', 'history-note', notes), link(source, url));
    return card;
  };
  const recentYear = history.recentCohortYear ?? history.cohortYear;
  const oneYear = cohort.recentOneYear ?? cohort.oneYear;
  const oneYearOpened = cohort.recentOpened ?? cohort.opened;
  const localCard = localBusinessChanges(history.localEvents, mode);
  const yearly = make('details', 'history-annual');
  yearly.append(make('summary', '', `Annual Richmond counts (${startYear} to ${endYear})`),
    block('Businesses in Richmond', local.label,
      history.years.map((year, i) => [String(year), local.counts[i], number.format(local.counts[i])]), Math.max(...local.counts),
      `${change === 0 ? 'No net change' : `${number.format(Math.abs(change))} ${change > 0 ? 'more' : 'fewer'} establishments`} from ${startYear} to ${endYear}. These are annual averages for establishments with covered employment.`,
      'BLS local counts', history.localSource));
  localCard.append(yearly);
  find('history-data').replaceChildren(localCard,
    block('U.S. business survival', `${cohort.label}. Latest BLS observations through March ${history.cohortThrough}.`,
      [[`1 year (${recentYear} to ${recentYear + 1})`, oneYear, `${oneYear}%`],
        [`5 years (${history.cohortYear} to ${history.cohortThrough})`, cohort.fiveYears, `${cohort.fiveYears}%`]], 100,
      `The one-year group had ${number.format(oneYearOpened)} openings in the year ending March ${recentYear}. The five-year group had ${number.format(cohort.opened)} openings in the year ending March ${history.cohortYear}.`, 'BLS survival data', cohort.source),
  );
}

function showTrends(trends, ranking, mappedType) {
  const box = find('trends-evidence');
  source.hidden = !trends;
  box.replaceChildren();
  if (!trends) {
    status.textContent = mappedType ? `${mappedType} uses Overture’s mapped businesses and nearby activity.` :
      'Search interest is unavailable. You can still compare storefronts and rent.';
    box.append(make('p', '', mappedType ? 'This category has map data. Google Trends is available for the detailed profiles.' :
      'Search interest is unavailable for this comparison.'));
    return;
  }
  const indices = Object.entries(trends.indices).map(([name, value]) => `${name} ${value ?? 'no reading'}`).join(' · ');
  status.textContent = `Relative search interest (0–100) for “${trends.keyword}” · ${indices}`;
  source.href = trends.source;
  if (ranking.useSearch) {
    const first = ranking.ranked.find(lease => lease.before === 1);
    const after = ranking.ranked.find(lease => lease.after === 1);
    const lead = first.id === after.id ? `${after.name} stays first with search demand.` : `Search demand moves ${after.name} ahead of ${first.name}.`;
    box.append(make('strong', '', lead));
  } else if (Object.values(trends.indices).some(value => value === null)) {
    box.append(make('p', '', 'Google Trends is missing a city reading for this business, so search won’t change the order.'));
  } else {
    box.append(make('p', '', 'Search affects the order when there are spaces in both cities within your budget.'));
  }
  box.append(make('p', '', `Google Trends city index (0–100). ${trends.period}.`));
}

function showConceptComparison(comparison, site, miles, competitors, mappedById, choose) {
  const chart = find('concept-chart');
  const title = make('h3', '', 'Food and drink ideas');
  title.id = 'food-idea-title';
  const table = make('table', 'concept-table');
  table.setAttribute('aria-labelledby', title.id);
  const header = table.createTHead().insertRow();
  const columns = ['Business type', 'Mapped nearby'];
  if (comparison) columns.push('Metro search interest');
  for (const text of columns) {
    const cell = make('th', '', text);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const id of foodAndDrinkIdeas) {
    const mapped = mappedById.get(id);
    const label = concepts[id]?.label ?? mapped?.label;
    if (!label) continue;
    const places = competitors[id] ?? mapped.places;
    const count = places.filter(place => distanceMiles(place, site) <= miles).length;
    const row = body.insertRow();
    const name = make('th');
    name.scope = 'row';
    const show = action(label, () => choose(id));
    show.setAttribute('aria-label', `Show ${label} on the map`);
    name.append(show);
    row.append(name, make('td', '', number.format(count)));
    if (comparison) {
      const value = comparison.weeklyAverages[id];
      row.append(value === undefined ? make('td', 'concept-uncollected', 'Not collected') :
        make('td', '', value < 1 ? '<1' : value.toFixed(1)));
    }
  }
  const partial = site.stats.complete ? '' : ' The radius extends beyond our map coverage.';
  chart.replaceChildren(
    title,
    make('p', 'row-meta', `Overture Maps counts within ${miles} mi of ${site.name}.${partial}`),
    table,
  );
  if (comparison) chart.append(
    make('p', 'row-meta', `Metro search interest is a Google Trends average (0–100) across Richmond-Petersburg. Data from ${comparison.period}.`),
    link('Google Trends comparison', comparison.source),
  );
}

function explainRank(item, ranking) {
  const stages = [`${item.before} on map and rent`];
  if (ranking.useSearch) stages.push(`${item.after} with Google search interest`);
  if (ranking.useAccess) stages.push(`${item.finalRank} with travel access`);
  return `Market rank ${stages.join(', ')}.`;
}

function selectionContent(item, mode, businessLabel, miles, ranking, access, zoning, demographics, taxes, exampleCosts, nearbyCount, closures,
  {hasPlaces, showNearby, openBrief, openTraffic, openLeaseCosts, openDemandLog, nearbyCampus}) {
  const showTract = selection.querySelector('#tract-details')?.open ?? true;
  const showSpending = selection.querySelector('#dining-spending')?.open ?? false;
  const showContext = selection.querySelector('#neighborhood-context')?.open ?? false;
  const showFamilies = selection.querySelector('#family-context')?.open ?? false;
  const showTax = selection.querySelector('#tax-details')?.open ?? true;
  const title = make('h2', '', item.name);
  title.id = 'selection-title';
  const caption = item.kind === 'lease' ? item.address : `${businessLabel}, ${miles} mi radius`;
  const score = make('div', 'scoreline');
  if (item.score === null) {
    const count = item.stats.categoryCount;
    score.append(make('span', '', count < scoring.minimumCategoryPlaces ?
      `Only ${number.format(count)} matching ${count === 1 ? 'business' : 'businesses'} mapped across the study area. Too few for a score.` : 'Limited map evidence'));
  } else score.append(make('span', 'bigscore', integer(item.score)), make('span', '', '/ 100 map fit'));
  const pairs = hasPlaces ? [
    ['Mapped competitors', number.format(item.stats.competitors.length)],
    ['Closest competitor', item.stats.nearest === null ? `Outside ${miles} mi` : distance(item.stats.nearest)],
    ['Other nearby places', number.format(item.stats.activity)],
    ['Reported closed nearby', number.format(closures.length)],
  ] : [];
  if (item.kind === 'lease' && Object.hasOwn(concepts, mode)) pairs.push([`Search interest in ${item.market}`, item.index === null ? 'No reading' : `${item.index}/100`]);
  selection.replaceChildren(
    make('p', 'above', item.kind === 'lease' ? 'Commercial space' : item.kind === 'custom' ? 'Selected map point' : item.rank ? `Rank ${item.rank} among study areas` : 'Study area'),
    title, make('p', 'subtitle', caption),
  );
  if (item.kind !== 'lease' && hasPlaces) selection.append(score);
  if (item.kind !== 'lease') {
    const button = action(nearbyCount ? `See ${nearbyCount} nearby ${nearbyCount === 1 ? 'space' : 'spaces'} in budget` : 'See nearby spaces', showNearby);
    button.className = 'button selection-action';
    selection.append(button);
  }
  if (item.kind === 'lease') {
    const {base, rateDifference, peers} = item.cost;
    const monthly = base === null ? 'Base rent on request' : `${dollars(base)}/mo ${item.baseRentNote ? 'estimated base rent' : 'listed base rent'}`;
    const rate = item.annualRate === null ? '' : `, $${item.annualRate.toFixed(2)}/ft²/yr`;
    const area = item.sqft === null ? '' : `, ${number.format(item.sqft)} ft²`;
    const basis = item.basis ? `, ${item.basis}` : '';
    selection.append(make('p', 'lease-description', `${monthly}${rate}${area}${basis}`));
    if (item.baseRentNote) {
      const note = make('p', 'subtitle', item.baseRentNote);
      if (item.baseRentSource) note.append(' ', link('Broker flyer', item.baseRentSource));
      selection.append(note);
    }
    const estimate = item.leaseEstimate;
    if (estimate?.baseSource === 'quote') selection.append(make('p', 'lease-description', `Your base rent quote: ${dollars(estimate.base)}/mo`));
    if (typeof estimate?.monthly === 'number') {
      selection.append(make('p', 'lease-description', `Your all-in lease estimate: ${usdCents.format(estimate.monthly)}/mo`));
    }
    if (item.before) selection.append(make('p', 'subtitle', explainRank(item, ranking)));
    if (item.breakEven) {
      const rentBasis = estimate?.monthly != null ? 'your all-in lease costs' : 'base rent only';
      selection.append(make('p', 'lease-description', `${number.format(item.breakEven.transactionsPerDay)} sales per day to break even${exampleCosts ? ' with example inputs' : ''}. Uses ${rentBasis} plus the other monthly costs entered.`));
    }
    if (rateDifference !== null) {
      const comparison = Math.abs(rateDifference) < 0.5 ? 'At the median' : `${Math.round(Math.abs(rateDifference))}% ${rateDifference > 0 ? 'above' : 'below'} the median`;
      selection.append(make('p', 'subtitle', `${comparison} of ${peers} other displayed ${item.basis} asking rates.`));
    }
    selection.append(make('p', 'lease-description', base === null ? 'You can enter the broker’s monthly quote to compare this space.' :
      item.inBudget ? 'The listing figure fits your base-rent budget. Check the extra monthly charges.' : 'The listing figure is over your base-rent budget.'));
    selection.append(link(`View listing on ${item.source}`, item.url));
    const controls = make('div', 'selection-actions');
    const compare = make('a', 'button selection-action', 'Compare this storefront');
    compare.href = storefrontHref(item.id, 'sales-mix');
    compare.addEventListener('click', openLeaseCosts);
    controls.append(compare);
    const brief = make('a', 'button selection-action selection-secondary', 'Plan a launch test');
    brief.href = briefHref(item.id);
    brief.addEventListener('click', openBrief);
    const log = make('a', 'button selection-action selection-secondary', 'Log visits and orders');
    log.href = '#demand-log';
    log.addEventListener('click', openDemandLog);
    controls.append(brief, log);
    if (openTraffic) {
      const trafficButton = action('See road traffic nearby', openTraffic);
      trafficButton.className = 'button selection-action selection-secondary';
      controls.append(trafficButton);
    }
    selection.append(controls);
    const parcel = zoning?.listings[item.id];
    if (parcel) selection.append(zoningDetails(parcel, mode));
    const profile = demographics?.listings[item.id];
    if (profile) selection.append(tractDetails(profile, demographics, {open: showTract, showSpending, showContext, showFamilies, nearbyCampus}));
    const localTaxes = taxes?.jurisdictions[parcel?.jurisdiction];
    if (localTaxes) selection.append(taxDetails(localTaxes, taxes, mode, showTax));
  }
  if (pairs.length) selection.append(metrics(pairs));
  if (hasPlaces && !item.stats.complete) selection.append(make('p', 'subtitle', 'Part of this area falls outside our map. The counts cover the part shown.'));
  const reach = access?.sites[item.id];
  if (reach && (item.kind === 'lease' || mapLayer.value === 'access')) {
    const people = value => number.format(Math.round(value / 100) * 100);
    selection.append(make('h3', '', 'Travel and nearby residents'), metrics([
      [`Within ${access.walkMinutes} min on foot`, `About ${people(reach.walkResidents)} residents`],
      [`Within ${access.driveMinutes} min by car`, `About ${people(reach.driveResidents)} residents`],
      [`Bus routes within ${access.busWalkMinutes} min walk`, number.format(reach.busRoutes)],
      [reach.railStation, `${reach.railMiles.toFixed(2)} mi straight line`],
    ]), make('p', 'subtitle', `${access.populationYear} Census and modeled travel. Bus service on ${access.transit.serviceDate}.`));
  }
  if (!reach && mapLayer.value === 'access') selection.append(make('p', 'subtitle', 'Travel estimates are available at study areas and listed storefronts.'));
  const nearby = make('ul', 'nearby');
  for (const place of item.stats.competitors.slice(0, 3)) {
    const line = make('li');
    const statusNote = place.status === 'open' ? '' : ' (status unknown)';
    line.append(make('span', '', place.name + statusNote), make('span', '', distance(place.miles)));
    nearby.append(line);
  }
  if (nearby.childElementCount) selection.append(make('h3', '', 'Closest mapped competitors'), nearby);
  if (mapLayer.value === 'closed') {
    const closed = make('ul', 'nearby');
    for (const place of closures.slice(0, 3)) {
      const row = make('li');
      row.append(make('span', '', place.name), make('span', '', distance(place.miles)));
      closed.append(row);
    }
    selection.append(make('h3', '', 'Reported closures in this radius'));
    if (closed.childElementCount) selection.append(closed);
    selection.append(make('p', 'subtitle', closures.length ? 'Overture records the status. Dates and reasons are unavailable.' : 'No closures are recorded for this business type in the selected radius.'));
  }
}

async function start() {
  const {places: snapshot, basemap, market, history, trends, comparison, access, zoning, traffic,
    demographics, taxes, unavailable} = await loadSnapshot();
  const hasPlaces = !unavailable.includes('places');
  const businessCatalog = buildBusinessCatalog(snapshot.records);
  const mappedById = new Map(businessCatalog.map(idea => [idea.id, idea]));
  const cachedListings = unavailable.includes('market');
  const ideas = hasPlaces;
  const missing = unavailable.filter(name => Object.hasOwn(dataLabels, name)).map(name => dataLabels[name]);
  const notes = [];
  if (missing.length) notes.push(`Unavailable for this visit: ${new Intl.ListFormat('en-US').format(missing)}.`);
  if (!hasPlaces) notes.push('Compare spaces by base rent while map scores are unavailable.');
  if (cachedListings) notes.push(`Using saved listings checked ${formatDay(market.listingsChecked)}.`);
  if (notes.length) {
    const notice = make('p', 'zoning-summary', notes.join(' '));
    notice.setAttribute('role', 'status');
    status.parentElement.after(notice);
  }
  const params = new URLSearchParams(location.search);
  const returning = params.get('resume') === '1';
  const saved = returning ? loadSelection() : null;
  const target = market.leases.find(lease => lease.id === (params.get('storefront') ?? saved?.leaseId));
  const featured = make('optgroup');
  featured.label = 'Detailed profiles';
  for (const [id, value] of Object.entries(concepts)) featured.append(new Option(value.label, id));
  const groupNames = [...new Set(businessCatalog.map(idea => idea.group))].sort((a, b) => a.localeCompare(b));
  const groups = new Map(groupNames.map(name => {
    const group = make('optgroup');
    group.label = name;
    return [name, group];
  }));
  for (const idea of businessCatalog) groups.get(idea.group).append(new Option(idea.label, idea.id));
  category.replaceChildren(featured, ...groups.values());
  category.value = Object.hasOwn(concepts, saved?.concept) || mappedById.has(saved?.concept) ? saved.concept : study.defaultCategory;
  radius.replaceChildren(...study.radiusOptions.map(([value, label]) => new Option(label, value, false, value === (saved?.radius ?? study.defaultRadius))));
  budget.max = study.maxBudget;
  budget.value = saved?.budget ?? study.defaultBudget;
  for (const option of mapLayer.options) {
    if (['fit', 'competition', 'closed'].includes(option.value)) option.disabled = !hasPlaces;
    if (option.value === 'access') option.disabled = !access;
    if (option.value === 'traffic') option.disabled = !traffic;
    if (option.value === 'streets' && unavailable.includes('basemap')) option.textContent = 'Map pins';
  }
  if (!hasPlaces) mapLayer.value = 'streets';
  if (traffic) {
    find('traffic-title').textContent = `${traffic.year} VDOT estimates · vehicles per day`;
    find('traffic-source').href = traffic.source;
    find('traffic-method-link').href = traffic.methodology;
    for (const band of trafficBands) {
      const swatch = make('i');
      swatch.style.backgroundColor = band.color;
      swatch.setAttribute('aria-hidden', 'true');
      const item = make('span');
      item.append(swatch, document.createTextNode(band.label));
      find('traffic-key').append(item);
    }
    showTrafficCount(traffic);
  }
  const percent = weight => `${Math.round(100 * weight)}%`;
  find('score-method').textContent = `The score is a map-based screening index. Nearby activity makes up ${percent(scoring.activityWeight)} and mapped competition makes up ${percent(1 - scoring.activityWeight)}. It uses straight-line distances. Scoring needs at least ${scoring.minimumCategoryPlaces} mapped businesses of the selected type across the study area.`;
  find('lease-method').textContent = `For spaces within budget, the first ranking uses map fit (${percent(scoring.leaseMapWeight)}) and rent savings (${percent(1 - scoring.leaseMapWeight)}). When both cities have search data, it makes up ${percent(scoring.searchWeight)} of the next score. Zoning and VDOT counts are shown alongside the comparison. We calculate monthly base rent by multiplying the annual rate per square foot by the size of the space and dividing by 12.`;
  const weights = Object.fromEntries(scoring.accessSignals.map(([field, , weight]) => [field, percent(weight)]));
  find('access-method').textContent = access
    ? `When enabled, travel access makes up ${percent(scoring.leaseAccessWeight)} of the final lease score. It combines ${access.walkMinutes}-minute walking reach (${weights.walkResidents}), ${access.driveMinutes}-minute driving reach (${weights.driveResidents}), and bus routes within a ${access.busWalkMinutes}-minute walk (${weights.busRoutes}). Passenger rail is shown separately as intercity context.`
    : 'Travel reach is unavailable for this visit.';
  let active = target ? {id: target.id, kind: 'lease'} : null;
  let custom = null;
  let exampleCosts = false;
  let lastHistoryMode = null;
  let currentSelection = null;
  let areaAnchor = null;
  let leaseScope = null;
  let measures = null;
  let trafficId = null;
  const openBrief = () => {
    sales?.save?.();
    saveSelection(currentSelection);
  };
  const nearOnly = find('near-only');
  const includeAccess = find('include-access');
  includeAccess.disabled = !access || !hasPlaces;
  includeAccess.checked = !includeAccess.disabled && (saved?.includeAccess ?? true);
  const log = setupDemandLog(market.leases);
  const sales = setupSalesMix(market, {
    restore: returning,
    demographics,
    onTest: leaseId => saveSelection({...currentSelection, leaseId}),
    onLeaseCostChange: render,
  });
  const openLeaseCosts = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    sales.selectStorefront(currentSelection.leaseId);
    if (location.hash === '#sales-mix') find('sales-mix').scrollIntoView({block: 'start'});
    else location.hash = 'sales-mix';
  };
  const placesByType = Object.fromEntries(Object.keys(concepts).map(type => [type, marketPlaces(snapshot.records, type)]));
  const closedByType = Object.fromEntries(Object.keys(concepts).map(type => [type, marketPlaces(snapshot.records, type, {closed: true})]));
  const competitorsByType = Object.fromEntries(Object.entries(placesByType).map(([type, places]) => [type, places.filter(place => place.competitor)]));
  const colleges = snapshot.records.flatMap(([id, , longitude, latitude]) => Object.hasOwn(neighborhoodContext.campuses, id) ?
    [{...neighborhoodContext.campuses[id], longitude, latitude}] : []);
  let discovered;
  function chooseBusiness(type, {showCompetitors = false} = {}) {
    if (!active && areaAnchor) active = {id: areaAnchor.id, kind: areaAnchor.kind};
    category.value = type;
    if (showCompetitors) mapLayer.value = 'competition';
    render();
    find('map-title').scrollIntoView({block: 'start'});
    mapLayer.focus({preventScroll: true});
  }
  const browser = setupBusinessBrowser({catalog: businessCatalog, onSelect: chooseBusiness});
  let lastIdeaSite = null;
  let lastIdeaRadius = null;
  const select = (id, kind, scroll = false) => {
    active = {id, kind};
    render();
    if (scroll) {
      selection.scrollIntoView({block: 'start'});
      selection.focus({preventScroll: true});
    }
  };
  const segments = traffic?.segments ?? [];
  const travelSites = access?.sites ?? {};
  const trafficById = new Map(segments.map(segment => [segment.id, segment]));
  const map = createMap({
    map: find('map'), canvas: find('map-canvas'), overlay: find('map-pins'), trafficOverlay: find('map-traffic-pins'),
    base: basemap, bounds: snapshot.bounds, traffic: segments,
    zoomIn: find('zoom-in'), zoomOut: find('zoom-out'), center: find('map-center'),
    reset: find('map-reset'), scaleBar: find('map-scale'), onSelect: select,
    onTraffic: id => {
      trafficId = id;
      showTrafficCount(traffic, trafficById.get(id));
      map.selectTraffic(id);
    },
    onPoint: coordinates => {
      custom = {...coordinates, id: 'custom', name: 'Map point'};
      select('custom', 'custom');
    },
  });
  const byScore = (a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name);

  function render() {
    const mode = category.value;
    const mappedType = mappedById.get(mode);
    const businessLabel = mappedType?.label ?? concepts[mode].label;
    const miles = Number(radius.value);
    const maxRent = Number.isFinite(budget.valueAsNumber) ? clamp(budget.valueAsNumber, 0, study.maxBudget) : 0;
    const finance = Object.fromEntries(financeFields.map(field => [field.id, field.valueAsNumber]));
    const hasHistory = Boolean(history && !mappedType);
    find('history').hidden = !hasHistory;
    find('history-link').hidden = !hasHistory;
    if (hasHistory && lastHistoryMode !== mode) { showHistory(history, mode); lastHistoryMode = mode; }
    if (mappedType && discovered?.mode !== mode) discovered = {mode, places: marketPlaces(snapshot.records, mode)};
    const places = mappedType ? discovered.places : placesByType[mode];
    const search = trends?.[mode];
    const evaluate = item => scoreSite(item, places, miles, snapshot.bounds);
    if (measures?.mode !== mode || measures.miles !== miles) {
      const areas = market.zones.map(zone => {
        const stats = evaluate(zone);
        return {...zone, kind: 'zone', stats, score: stats.score};
      }).sort(byScore).map((zone, i) => ({...zone, rank: zone.score === null ? null : i + 1}));
      measures = {mode, miles, areas, leases: measureLeases({catalog: market, places, radius: miles, bounds: snapshot.bounds})};
      sales.setMapEvidence?.(hasPlaces ? {label: businessLabel, radius: miles, listings: measures.leases} : null);
    }
    const areas = measures.areas;
    const ranking = rankLeases({budget: maxRent, search, measured: measures.leases, access: includeAccess.checked ? travelSites : null});
    const leases = [...ranking.ranked, ...ranking.unranked].map(lease => {
      const leaseEstimate = sales.leaseEstimate?.(lease.id);
      const leaseCost = leaseEstimate?.monthly ?? leaseEstimate?.base ?? lease.cost.base;
      return {...lease, kind: 'lease', score: lease.stats.score, breakEven: breakEven(leaseCost, finance), leaseEstimate};
    });

    let selected = areas[0];
    if (active?.kind === 'zone') selected = areas.find(area => area.id === active.id) ?? selected;
    if (active?.kind === 'lease') selected = leases.find(lease => lease.id === active.id) ?? selected;
    if (active?.kind === 'custom' && custom) {
      const stats = evaluate(custom);
      selected = {...custom, kind: 'custom', stats, score: stats.score};
    }
    const initial = !currentSelection;
    const briefSite = selected.kind === 'lease' ? selected : leases.find(lease => lease.inBudget) ?? leases[0];
    currentSelection = {concept: mode, radius: miles, budget: maxRent, leaseId: selected.kind === 'lease' ? selected.id : null, includeAccess: includeAccess.checked};
    find('brief-link').href = briefHref(briefSite?.id);
    if (ideas && (lastIdeaSite !== selected.id || lastIdeaRadius !== miles || selected.kind === 'custom')) {
      showConceptComparison(comparison, selected, miles, competitorsByType, mappedById,
        id => chooseBusiness(id, {showCompetitors: true}));
      lastIdeaSite = selected.id;
      lastIdeaRadius = miles;
    }
    browser.update({site: selected, radius: miles, selectedId: mode});
    if (selected.kind !== 'lease') areaAnchor = selected;
    areaAnchor ??= areas[0];
    const nearbyLeases = leases.filter(lease => distanceMiles(areaAnchor, lease) <= miles);
    const closed = mappedType?.closedPlaces ?? closedByType[mode];
    const closures = closed.map(place => ({...place, miles: distanceMiles(selected, place)}))
      .filter(place => place.miles <= miles).sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name));
    const nearbyCampus = selected.kind === 'lease' ? colleges.map(place => ({...place, miles: distanceMiles(selected, place)}))
      .filter(place => place.miles <= miles).sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name))[0] : null;
    selectionContent(selected, mode, businessLabel, miles, ranking, access, zoning, demographics, taxes, exampleCosts, nearbyLeases.filter(lease => lease.inBudget).length, closures, {
      showNearby() {
        leaseScope = areaAnchor;
        nearOnly.checked = true;
        render();
        find('leases-title').scrollIntoView({block: 'start'});
        nearOnly.focus({preventScroll: true});
      },
      hasPlaces, openBrief, openLeaseCosts, nearbyCampus,
      openDemandLog: () => log.select(selected.id),
      openTraffic: traffic ? () => {
        trafficId = null;
        showTrafficCount(traffic);
        mapLayer.value = 'traffic';
        render();
        find('map-center').click();
        mapLayer.focus();
      } : null,
    });
    if (briefSite && (initial || selected.kind === 'lease')) log.select(briefSite.id, {follow: true});
    const showLeases = find('show-leases').checked;
    const layer = mapLayer.value;
    const sparseCategory = selected.stats.categoryCount < scoring.minimumCategoryPlaces;
    find('fit-key').hidden = layer !== 'fit' || sparseCategory;
    find('competition-key').hidden = layer !== 'fit' && layer !== 'competition';
    find('closure-key').hidden = layer !== 'closed';
    find('access-key').hidden = layer !== 'access';
    find('lease-key').hidden = !showLeases;
    find('traffic-panel').hidden = layer !== 'traffic';
    find('traffic-reading').hidden = layer !== 'traffic' || trafficId === null;
    map.update({places, closed, layer, access: travelSites, radius: miles, zones: areas, leases, selected, competitors: selected.stats.competitors, showLeases, trafficId});

    find('rank-note').textContent = hasPlaces && !sparseCategory ? `Sorted by map fit within ${miles} mi.` : 'Map scores unavailable. Areas are listed by name.';
    find('near-label').textContent = `Only within ${miles} mi of ${(leaseScope ?? areaAnchor).name}`;
    showTrends(search, ranking, mappedType?.label);
    find('finance-status').textContent = breakEven(0, finance) ? (exampleCosts ? 'Example costs. Replace these with your own.' : 'Estimates use the costs you entered.') :
      financeFields.some(field => field.value) ? 'Enter all four values. Average sale must exceed variable cost.' : '';

    find('areas').replaceChildren(...areas.map(area => {
      const row = make('div', 'rank-row');
      if (selected.id === area.id) row.setAttribute('aria-current', 'true');
      const details = make('div');
      details.append(action(area.name, () => select(area.id, 'zone', true)));
      if (hasPlaces) details.append(make('p', 'row-meta', `${area.stats.competitors.length} mapped competitors, ${area.stats.activity} other nearby places`));
      row.append(make('span', 'rank-index', area.rank ?? ''), details);
      if (area.score !== null) row.append(make('span', 'score-pill', integer(area.score)));
      return row;
    }));

    const visibleLeases = leaseScope ? leases.filter(lease => distanceMiles(leaseScope, lease) <= miles) : leases;
    const shortlist = visibleLeases.filter(lease => lease.inBudget);
    if (!hasPlaces) shortlist.sort((a, b) => a.cost.base - b.cost.base || a.name.localeCompare(b.name));
    const otherLeases = visibleLeases.filter(lease => !lease.inBudget);
    const scope = leaseScope ? `near ${leaseScope.name}` : 'across both markets';
    const count = shortlist.length;
    find('lease-note').textContent = `${count} ${count === 1 ? 'listing' : 'listings'} ${scope} at or below ${dollars(maxRent)} in monthly base rent. Snapshot: ${formatDay(market.listingsChecked)}. Confirm availability with the broker.`;
    const extra = visibleLeases.filter(lease => zoning?.listings[lease.id]?.uses[mode] === 'extra-check').length;
    const note = find('zoning-summary');
    note.hidden = !visibleLeases.length;
    note.textContent = !zoning ? 'Parcel zoning is unavailable. Confirm your intended use with the zoning office before signing.' :
      extra ? `${extra} of ${visibleLeases.length} spaces flagged for extra zoning review. Ask the zoning office to confirm your plans before you sign.` :
      'Ask the zoning office to confirm your plans before you sign.';
    const leaseRow = lease => {
      const row = make('div', 'lease-row');
      if (selected.id === lease.id) row.setAttribute('aria-current', 'true');
      const details = make('div');
      const area = lease.sqft ? `, ${number.format(lease.sqft)} ft²` : '';
      const price = make('div', 'price', lease.cost.base === null ? 'Request quote' :
        `${dollars(lease.cost.base)}/mo${lease.baseRentNote ? ' est.' : ''}`);
      price.append(make('br'), link(lease.source, lease.url));
      details.append(action(lease.name, () => select(lease.id, 'lease', true)), make('p', 'row-meta', `${lease.address}, ${lease.market}${area}`));
      const zoningRecord = zoning?.listings[lease.id];
      if (zoningRecord) {
        const review = zoningRecord.uses[mode] ?? 'check';
        details.append(make('p', `zoning-label ${review}`, `Zoning ${zoningRecord.district ?? 'unknown'} · ${zoningStatus[review]}`));
      }
      if (typeof lease.leaseEstimate?.monthly === 'number') {
        details.append(make('p', 'row-meta', `${usdCents.format(lease.leaseEstimate.monthly)}/mo all-in estimate`));
      }
      if (lease.breakEven) details.append(make('p', 'row-meta', `${number.format(lease.breakEven.transactionsPerDay)} sales per day to break even${exampleCosts ? ' with example costs' : ''}.`));
      row.append(details, price);
      return row;
    };
    const matches = find('leases');
    matches.replaceChildren(...shortlist.map(leaseRow));
    if (!count) matches.append(make('p', 'lease-empty', leaseScope
      ? 'No spaces here fit your budget. Try a larger radius or clear the nearby filter.'
      : 'No posted rents fit your budget. Check the other spaces or raise your limit.'));
    find('other-leases').hidden = !otherLeases.length;
    find('other-leases-label').textContent = `See ${otherLeases.length} other ${otherLeases.length === 1 ? 'space' : 'spaces'}`;
    find('other-lease-list').replaceChildren(...otherLeases.map(leaseRow));
  }

  find('filters').addEventListener('submit', event => { event.preventDefault(); render(); });
  find('brief-link').addEventListener('click', openBrief);
  find('build-notes-link').addEventListener('click', openBrief);
  find('sales-jump').addEventListener('click', openLeaseCosts);
  for (const input of [category, radius, mapLayer, find('show-leases'), includeAccess, budget]) input.addEventListener('change', render);
  nearOnly.addEventListener('change', () => {
    leaseScope = nearOnly.checked ? areaAnchor : null;
    render();
  });
  for (const field of financeFields) field.addEventListener('input', () => {
    exampleCosts &&= financeFields.some(input => input.valueAsNumber === financeExample[input.id]);
    render();
  });
  find('finance-example').addEventListener('click', () => {
    for (const field of financeFields) field.value = financeExample[field.id];
    exampleCosts = true;
    render();
  });
  find('workspace').hidden = false;
  find('concept-chart').hidden = !ideas;
  find('concept-comparison').hidden = !ideas && !businessCatalog.length;
  document.querySelector('a[href="#concepts-title"]').hidden = !ideas && !businessCatalog.length;
  render();
  if (!returning && target && location.hash === '#sales-mix') sales.selectStorefront(target.id);
  if (location.hash === '#lease-estimates') sales.openLeaseCosts?.();
  const section = find(location.hash.slice(1));
  if (section && !section.closest('[hidden]')) section.scrollIntoView();
}

const replayIntro = find('replay-intro');
if (replayIntro) {
  replayIntro.addEventListener('click', () => startCityIntro({replay: true}));
  replayIntro.hidden = false;
}
startCityIntro();
start().catch(error => {
  console.error(error);
  status.textContent = 'Map data could not be loaded or verified. Reload to try again.';
});
