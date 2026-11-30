import {estimateLeaseCost, leaseCostLimit} from './model.mjs';
import {loadLeaseEstimates, saveLeaseEstimates} from './session.mjs';

const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'});
const fields = [
  ['quotedBase', 'Base rent quote ($/mo)', 'Use the broker’s monthly quote.'],
  ['leaseCharges', 'Landlord fees ($/mo)', 'CAM, NNN, or other lease fees.'],
  ['tenantCosts', 'Tenant costs ($/mo)', 'Utilities and insurance you pay directly.'],
  ['signingCash', 'Due at signing ($)', 'Deposits, prepaid rent, and one-time fees.'],
];

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function listedRent(listing) {
  const basis = listing.basis ? ` · ${listing.basis === 'NNN' ? 'Triple net (NNN)' : listing.basis}` : '';
  if (listing.baseRent === null) return `Base rent on request${basis}`;
  const label = listing.baseRentNote ? 'Estimated base rent' : 'Listed base rent';
  return `${label}: ${usd.format(listing.baseRent)}/mo${basis}`;
}

/** Edit separate, tab-local lease assumptions for the storefronts in the sales comparison. */
export function setupLeaseEditor(listings, onChange) {
  const details = document.getElementById('lease-estimates');
  const holder = document.getElementById('lease-estimate-fields');
  const gap = document.getElementById('lease-estimate-gap');
  const byId = new Map(listings.map(listing => [listing.id, listing]));
  const entries = new Map(loadLeaseEstimates().filter(entry => byId.has(entry.id)).map(({id, ...extras}) => [id, extras]));
  const visible = new Map();

  function estimate(id) {
    const listing = byId.get(id);
    if (!listing) return null;
    const quoteInput = visible.get(id)?.inputs.get('quotedBase');
    const extras = entries.get(id);
    return estimateLeaseCost(listing.baseRent, quoteInput && !quoteInput.validity.valid
      ? {...extras, quotedBase: NaN}
      : extras);
  }

  function updateCard(id) {
    const {inputs, total, status} = visible.get(id);
    const result = estimate(id);
    const monthly = result.monthly === null ? 'Pending' : usd.format(result.monthly);
    if (total.textContent !== monthly) total.textContent = monthly;
    const invalid = [...inputs.values()].filter(input => !input.validity.valid);
    let message = '';
    if (invalid.length) message = `Enter an amount from $0 to ${usd.format(leaseCostLimit)} with up to two decimal places.`;
    else if (result.base === null) message = 'Add a base rent quote.';
    else if (result.leaseCharges !== null && result.tenantCosts !== null && result.monthly === null) message = `Monthly costs must add up to ${usd.format(leaseCostLimit)} or less.`;
    if (status.textContent !== message) status.textContent = message;
  }

  function updateGap() {
    const [first, second] = [...visible.keys()].map(id => ({name: byId.get(id).name, monthly: estimate(id).monthly}));
    gap.hidden = first.monthly === null || second.monthly === null;
    if (gap.hidden) return;
    const difference = first.monthly - second.monthly;
    const message = difference === 0 ? 'The monthly estimates are the same.' :
      `${difference < 0 ? first.name : second.name} is lower by ${usd.format(Math.abs(difference))} per month.`;
    if (gap.textContent !== message) gap.textContent = message;
  }

  function makeCard(id, index) {
    const listing = byId.get(id);
    const card = element('fieldset', undefined, 'sales-channel lease-estimate-card');
    card.append(element('legend', `Space ${index === 0 ? 'A' : 'B'} · ${listing.name}`),
      element('p', listedRent(listing), 'row-meta'));
    const controls = element('div', undefined, 'sales-fields lease-estimate-inputs');
    const extras = element('details', undefined, 'lease-estimate-extras');
    const more = element('div', undefined, 'sales-fields lease-estimate-inputs');
    extras.append(element('summary', listing.baseRent === null ? 'Add signing costs' : 'Change base rent or add signing costs'), more);
    extras.open = Boolean((listing.baseRent !== null && entries.get(id)?.quotedBase != null) || entries.get(id)?.signingCash != null);
    const inputs = new Map();
    for (const [key, title, note] of fields) {
      const label = element('label');
      const input = element('input');
      const hint = element('small', note);
      hint.id = `lease-estimate-${index}-${key}-hint`;
      input.setAttribute('aria-describedby', hint.id);
      input.type = 'number';
      input.min = '0';
      input.max = String(leaseCostLimit);
      input.step = '0.01';
      input.inputMode = 'decimal';
      input.value = entries.get(id)?.[key] ?? '';
      label.append(element('span', title), input);
      const field = element('div');
      field.append(label, hint);
      const optional = key === 'signingCash' || (key === 'quotedBase' && listing.baseRent !== null);
      (optional ? more : controls).append(field);
      inputs.set(key, input);

      input.addEventListener('input', () => {
        const valid = input.validity.valid;
        input.setAttribute('aria-invalid', String(!valid));
        const value = valid && input.value !== '' ? input.valueAsNumber : null;
        entries.set(id, {...entries.get(id), [key]: value});
        saveLeaseEstimates([...entries].map(([siteId, extras]) => ({id: siteId, ...extras})));
        updateCard(id);
        updateGap();
        onChange?.();
      });
    }

    const totalRow = element('div', undefined, 'lease-estimate-total');
    const total = element('output');
    total.setAttribute('aria-label', 'All-in monthly estimate');
    totalRow.append(element('span', 'All-in per month'), total);
    const status = element('p', undefined, 'row-meta lease-estimate-status');
    status.setAttribute('role', 'status');
    card.append(controls, totalRow, status, extras);
    visible.set(id, {inputs, total, status});
    updateCard(id);
    return card;
  }

  return {
    show(ids) {
      visible.clear();
      holder.replaceChildren(...ids.map(makeCard));
      updateGap();
    },
    estimate,
    open() {
      details.open = true;
    },
  };
}
