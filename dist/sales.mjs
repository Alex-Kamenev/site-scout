import {leaseCost} from './model.mjs';
import {setupLeaseEditor} from './lease-editor.mjs';
import {compareSalesMix, salesLimits} from './sales-model.mjs';
import {briefHref, loadSalesMix, saveSalesMix} from './session.mjs';

const channelExamples = [
  {id: 'walk-in', label: 'Walk-in', ticket: 10, cost: 3, fee: 0},
  {id: 'pickup', label: 'Direct pickup', ticket: 14, cost: 5, fee: 0},
  {id: 'delivery', label: 'Third-party delivery', ticket: 25, cost: 9, fee: 25},
];
const exampleOrders = new Map([['belmont', [455, 220, 125]], ['stonewall', [385, 270, 150]]]);
const sharedExample = [400, 250, 140];
const exampleFor = id => exampleOrders.get(id) ?? sharedExample;
const volumeFactors = {slow: 0.8, base: 1, busy: 1.2};
const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
const usdCents = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'});
const number = new Intl.NumberFormat('en-US');
const date = new Intl.DateTimeFormat('en-US', {dateStyle: 'medium', timeZone: 'UTC'});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function sitePicker(label, listings, selected) {
  const card = element('div', undefined, 'sales-site');
  const heading = element('label', label);
  const select = element('select');
  select.id = `sales-space-${label.slice(-1).toLowerCase()}`;
  heading.htmlFor = select.id;
  for (const listing of listings) {
    select.add(new Option(listing.name, listing.id, listing.id === selected, listing.id === selected));
  }
  const address = element('p', undefined, 'row-meta');
  const nearby = element('p', undefined, 'row-meta');
  nearby.hidden = true;
  const rent = element('p', undefined, 'sales-rent');
  const rateNote = element('p', undefined, 'row-meta');
  const formula = element('p', undefined, 'row-meta');
  const evidence = element('a', 'Broker flyer');
  evidence.target = '_blank';
  evidence.rel = 'noopener noreferrer';
  const source = element('a');
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  const listingDetails = element('details', undefined, 'sales-listing-details');
  listingDetails.append(element('summary', 'Rent source and calculation'), formula, source, ' ', evidence);
  card.append(heading, select, address, rent, rateNote, nearby, listingDetails);
  return {card, select, address, nearby, rent, rateNote, formula, source, evidence};
}

function channelFields(example) {
  const group = element('fieldset', undefined, 'sales-channel');
  group.append(element('legend', example.label));
  const fields = element('div', undefined, 'sales-fields');
  function field(label, kind, initial) {
    const wrapper = element('label', label);
    const input = element('input');
    input.type = 'number';
    input.min = '0';
    input.step = kind === 'orders' ? '1' : '0.01';
    input.max = String(kind === 'orders' ? Math.floor(salesLimits.orders / volumeFactors.busy) : salesLimits[kind]);
    input.inputMode = kind === 'orders' ? 'numeric' : 'decimal';
    input.required = true;
    input.defaultValue = String(initial);
    wrapper.append(input);
    fields.append(wrapper);
    return input;
  }
  const orders = ['A', 'B'].map(space => field(`Orders/mo, Space ${space}`, 'orders', ''));
  const ticket = field('Average sale ($)', 'ticket', example.ticket);
  const cost = field('Cost per order ($)', 'cost', example.cost);
  const fee = field('Platform fee (%)', 'fee', example.fee);
  group.append(fields);
  return {group, orders, ticket, cost, fee};
}

function resultRow(label, outcome, scale, estimate) {
  const row = element('tr');
  const heading = element('th', label);
  heading.scope = 'row';
  if (estimate) {
    const [left, right] = estimate.orders.map(count => number.format(count));
    const fee = estimate.fee ? ` · ${estimate.fee}% platform fee` : '';
    heading.append(element('small', `A ${left} · B ${right} orders/mo`, 'sales-row-input'),
      element('small', `${usdCents.format(estimate.ticket)} sale − ${usdCents.format(estimate.cost)} cost${fee}`, 'sales-row-input'));
  }
  row.append(heading);
  for (const result of outcome.monthly) {
    const cell = element('td', usd.format(result));
    const track = element('span', undefined, 'sales-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = element('span', undefined, result < 0 ? 'sales-bar loss' : 'sales-bar');
    const size = 50 * Math.abs(result) / scale;
    bar.style.width = `${size}%`;
    bar.style.insetInlineStart = `${result < 0 ? 50 - size : 50}%`;
    track.append(bar);
    cell.append(track);
    row.append(cell);
  }
  const gap = usd.format(Math.abs(outcome.monthly[0] - outcome.monthly[1]));
  const winner = outcome.winner === 0 ? 'A' : 'B';
  row.append(element('td', outcome.winner === null ? 'Tie' : `${winner} by ${gap}`, 'sales-lead'));
  return row;
}

function rentRow(sites, rentLabel) {
  const row = element('tr', undefined, 'sales-rent-row');
  const heading = element('th', `Subtract ${rentLabel.toLowerCase()}`);
  heading.scope = 'row';
  row.append(heading, ...sites.map(site => element('td', usd.format(-site.rent))), element('td'));
  return row;
}

function breakdownRows(sites, rentLabel) {
  return [
    ['orders', 'Estimated orders', number],
    ['revenue', 'Estimated sales before tax', usdCents],
    ['variableCosts', 'Order costs before fees', usdCents],
    ['fees', 'Platform fees', usdCents],
    ['rent', rentLabel, usdCents],
  ].map(([key, label, format]) => {
    const row = element('tr');
    const heading = element('th', label);
    heading.scope = 'row';
    row.append(heading, ...sites.map(site => element('td', format.format(site[key]))));
    return row;
  });
}

/** Compare monthly occupancy and editable sales scenarios, independently of the map ranking. */
export function setupSalesMix(market, {restore = false, demographics, onTest, onLeaseCostChange} = {}) {
  const listings = market.leases.map(lease => ({...lease, baseRent: leaseCost(lease, market.leases).base}));
  if (listings.length < 2) return {selectStorefront: () => false};
  const byId = new Map(listings.map(lease => [lease.id, lease]));
  const restored = restore ? loadSalesMix() : null;
  const first = byId.get('belmont') ?? listings[0];
  const second = listings.find(lease => lease.id === 'stonewall' && lease.id !== first.id) ??
    listings.find(lease => lease.id !== first.id);
  const siteIds = restored?.siteIds.every(id => byId.has(id)) ? restored.siteIds : [first.id, second.id];
  const pickers = [sitePicker('Space A', listings, siteIds[0]), sitePicker('Space B', listings, siteIds[1])];
  const orderBook = new Map((restored?.siteOrders ?? []).filter(entry => byId.has(entry.id)).map(({id, counts}) => [id, counts]));
  const ordersFor = id => orderBook.get(id) ?? exampleFor(id);
  const channels = channelExamples.map(channelFields);
  document.getElementById('sales-sites').append(...pickers.map(picker => picker.card));
  document.getElementById('sales-fields').append(...channels.map(channel => channel.group));
  document.getElementById('sales-sources').textContent = `Listing snapshot: ${date.format(new Date(market.listingsChecked))}.`;

  const form = document.getElementById('sales-inputs');
  const scenario = document.getElementById('sales-scenario');
  const channelView = document.getElementById('sales-channel-view');
  const leaseBasis = document.getElementById('sales-lease-basis');
  const feedback = document.getElementById('sales-feedback');
  const verdict = document.getElementById('sales-verdict');
  const chart = document.getElementById('sales-chart');
  const results = document.getElementById('sales-results');
  const mapSource = document.getElementById('sales-map-source');
  const breakdown = document.getElementById('sales-breakdown');
  const breakdownBody = document.getElementById('sales-breakdown-rows');
  const neighborhood = document.getElementById('sales-neighborhood');
  const neighborhoodRows = document.getElementById('sales-neighborhood-rows');
  const next = document.getElementById('sales-next');
  const testLinks = element('ul', undefined, 'sales-notes');
  next.append(element('h3', 'Test local demand'), testLinks);
  const chosenIds = () => pickers.map(picker => picker.select.value);
  const readNumber = input => input.validity.valid ? input.valueAsNumber : null;
  const readCosts = ({ticket, cost, fee}) => ({ticket: readNumber(ticket), cost: readNumber(cost), fee: readNumber(fee)});
  let mapEvidence = null;
  const leaseEditor = setupLeaseEditor(listings, () => {
    update();
    onLeaseCostChange?.();
  });

  function refreshOrderFields() {
    const counts = chosenIds().map(ordersFor);
    for (const [channelIndex, {orders}] of channels.entries()) {
      for (const [siteIndex, input] of orders.entries()) input.value = counts[siteIndex][channelIndex] ?? '';
    }
  }

  function planTest(listing) {
    const link = element('a', `Plan a test at ${listing.name}`);
    link.href = briefHref(listing.id, 'sales');
    link.addEventListener('click', () => {
      save();
      onTest?.(listing.id);
    });
    const item = element('li');
    item.append(link);
    return item;
  }

  function save() {
    saveSalesMix({
      siteIds: chosenIds(),
      volume: scenario.value,
      channelView: channelView.value,
      leaseBasis: leaseBasis.value,
      channels: channels.map(readCosts),
      siteOrders: Array.from(orderBook, ([id, counts]) => ({id, counts})),
    });
  }

  function showFeedback(message) {
    if (feedback.textContent !== message) feedback.textContent = message;
  }

  function showMapEvidence() {
    mapSource.hidden = !mapEvidence;
    if (mapEvidence) mapSource.textContent = `Overture Maps counts within ${mapEvidence.radius} mi of each address (${mapEvidence.label.toLowerCase()} comparison).`;
    for (const picker of pickers) {
      const stats = mapEvidence?.listings.find(listing => listing.id === picker.select.value)?.stats;
      picker.nearby.hidden = !stats;
      if (!stats) continue;
      const count = stats.competitors.length;
      picker.nearby.textContent = `${number.format(count)} mapped ${count === 1 ? 'competitor' : 'competitors'} · ${number.format(stats.activity)} other mapped places${stats.complete ? '' : ' · Partial map coverage'}`;
    }
  }

  function update({openMissingCosts = false} = {}) {
    const selected = chosenIds().map(id => byId.get(id));
    const leaseCosts = selected.map(({id}) => leaseEditor.estimate(id));
    const allIn = leaseBasis.value === 'all-in';
    const rentLabel = allIn ? 'All-in lease costs' : 'Base rent';
    for (const [index, picker] of pickers.entries()) {
      const listing = selected[index];
      const cost = leaseCosts[index];
      for (const option of picker.select.options) option.disabled = option.value === selected[1 - index].id;
      picker.address.textContent = `${listing.address}, ${listing.demandMarket ?? market.defaultDemandMarket}`;
      picker.rent.textContent = cost.base === null ? 'Base rent on request' :
        `${usd.format(cost.base)}/mo ${cost.baseSource === 'quote' ? 'quoted base rent' : listing.baseRentNote ? 'estimated base rent' : 'listed base rent'}`;
      if (allIn && cost.monthly !== null) picker.rent.textContent = `${usdCents.format(cost.monthly)}/mo estimated lease costs`;
      picker.rateNote.textContent = cost.baseSource === 'listing' ? listing.baseRentNote ?? '' : '';
      picker.rateNote.hidden = !picker.rateNote.textContent;
      picker.formula.textContent = listing.baseRent === null ? 'The listing requires a quote.' :
        `${usdCents.format(listing.annualRate)}/ft²/yr × ${number.format(listing.sqft)} ft² ÷ 12 = ${usdCents.format(listing.baseRent)}/mo`;
      picker.evidence.hidden = !listing.baseRentSource;
      if (listing.baseRentSource) picker.evidence.href = listing.baseRentSource;
      picker.source.href = listing.url;
      picker.source.textContent = `View listing on ${listing.source}`;
    }

    const volume = volumeFactors[scenario.value];
    const only = channelExamples.findIndex(channel => channel.id === channelView.value);
    const included = only === -1 ? channels : [channels[only]];
    for (const channel of channels) channel.group.hidden = !included.includes(channel);
    const estimates = channels.map(channel => included.includes(channel)
      ? {orders: channel.orders.map(input => input.validity.valid ? Math.round(input.valueAsNumber * volume) : NaN), ...readCosts(channel)}
      : {orders: [0, 0], ticket: 0, cost: 0, fee: 0});
    const rents = leaseCosts.map(cost => allIn ? cost.monthly : cost.base);
    const comparison = compareSalesMix({channels: estimates, rents});
    chart.hidden = !comparison;
    breakdown.hidden = !comparison;
    verdict.hidden = !comparison;
    if (!comparison) {
      const missingCosts = selected.filter((listing, index) => rents[index] === null);
      if (missingCosts.length) {
        if (openMissingCosts) leaseEditor.open();
        const missingNames = missingCosts.map(item => item.name).join(' and ');
        showFeedback(allIn
          ? `Add monthly costs for ${missingNames} under Edit lease costs.`
          : `Add a rent quote for ${missingNames} under Edit lease costs.`);
        return;
      }
      const incomplete = selected.filter((listing, index) => included.some(({orders}) => orders[index].value === ''));
      if (incomplete.length) {
        showFeedback(`Add monthly orders for ${incomplete.map(listing => listing.name).join(' and ')} under Edit order estimates. Use 0 for any channel you won’t use.`);
      } else {
        showFeedback('Check the order counts, sales, costs, and fees in your assumptions.');
      }
      return;
    }
    showFeedback('');
    const contributions = comparison.contributions;
    const total = only === -1 ? comparison.total : comparison.channels[only];
    const gap = Math.abs(total.monthly[0] - total.monthly[1]);
    verdict.textContent = total.winner === null || usd.format(gap) === '$0' ? 'With these inputs, both spaces leave about the same amount each month.' :
      `Space ${total.winner === 0 ? 'A' : 'B'} has about ${usd.format(gap)} more left each month after ${rentLabel.toLowerCase()} to cover other bills.`;
    const costs = only === -1 ? comparison.breakdown : comparison.channelBreakdowns[only];
    const entries = channelExamples.flatMap(({label}, index) => included.includes(channels[index]) ? [[label, contributions[index], estimates[index]]] : []);
    const scale = Math.max(1, ...[total, ...entries.map(([, outcome]) => outcome)].flatMap(outcome => outcome.monthly.map(Math.abs)));
    results.replaceChildren(...entries.map(([label, outcome, estimate]) => resultRow(label, outcome, scale, estimate)),
      rentRow(costs, rentLabel), resultRow(`Left after ${rentLabel.toLowerCase()}`, total, scale));
    breakdownBody.replaceChildren(...breakdownRows(costs, rentLabel));
  }

  for (const [channelIndex, channel] of channels.entries()) {
    const saved = restored?.channels[channelIndex];
    if (saved) {
      channel.ticket.value = saved.ticket ?? '';
      channel.cost.value = saved.cost ?? '';
      channel.fee.value = saved.fee ?? '';
    }
    for (const [siteIndex, input] of channel.orders.entries()) {
      input.addEventListener('input', () => {
        const id = pickers[siteIndex].select.value;
        const counts = [...ordersFor(id)];
        counts[channelIndex] = readNumber(input);
        orderBook.set(id, counts);
      });
    }
  }
  function applySite() {
    refreshOrderFields();
    const ids = chosenIds();
    leaseEditor.show(ids);
    showMapEvidence();
    testLinks.replaceChildren(...ids.map(id => planTest(byId.get(id))));
    if (demographics) {
      const profiles = ids.map(id => demographics.listings[id]);
      const rows = [
        ['Children under five', profile => profile.underFive ? `${number.format(profile.underFive.count)} ±${number.format(profile.underFive.moe)}` : 'Unavailable'],
        ['Median household income', profile => usd.format(profile.medianIncome)],
      ];
      neighborhoodRows.replaceChildren(...rows.map(([label, value]) => {
        const row = element('tr');
        const heading = element('th', label);
        heading.scope = 'row';
        row.append(heading, ...profiles.map(profile => element('td', value(profile))));
        return row;
      }));
      document.getElementById('sales-neighborhood-period').textContent = `${demographics.vintage} Census tract estimates. The ± values show the margin of error.`;
      neighborhood.hidden = false;
    }
    update({openMissingCosts: true});
  }
  for (const {select} of pickers) select.addEventListener('change', applySite);
  scenario.addEventListener('change', update);
  channelView.addEventListener('change', update);
  leaseBasis.addEventListener('change', () => update({openMissingCosts: true}));
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', update);
  document.getElementById('sales-reset').addEventListener('click', () => {
    form.reset();
    scenario.value = 'base';
    channelView.value = 'all';
    orderBook.clear();
    applySite();
  });
  scenario.value = restored?.volume ?? 'base';
  channelView.value = restored?.channelView ?? 'all';
  leaseBasis.value = restored?.leaseBasis ?? 'base';
  applySite();
  next.hidden = false;
  document.getElementById('sales-jump').hidden = false;
  document.getElementById('sales-mix').hidden = false;
  return {
    save,
    leaseEstimate: leaseEditor.estimate,
    openLeaseCosts: leaseEditor.open,
    setMapEvidence(context) {
      mapEvidence = context;
      showMapEvidence();
    },
    selectStorefront(id) {
      if (!byId.has(id)) return false;
      const [firstId, secondId] = chosenIds();
      if (firstId !== id) {
        if (secondId === id) pickers[1].select.value = firstId;
        pickers[0].select.value = id;
        applySite();
      }
      return true;
    },
  };
}
