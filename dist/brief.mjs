import {draft, ruleAngle, selectOnDevice} from './advice.mjs';
import {buildBusinessCatalog} from './business-catalog.mjs';
import {concepts, study} from './config.mjs';
import {loadSnapshot} from './data.mjs';
import {loadSelection, storefrontHref} from './session.mjs';

const find = id => document.getElementById(id);

async function start() {
  const back = find('brief-back');
  const params = new URLSearchParams(location.search);
  const from = params.get('from');
  const fromSales = from === 'sales';
  const selection = fromSales || from === 'map' ? loadSelection() : null;
  const conceptId = selection?.concept ?? study.defaultCategory;
  const standardLabel = concepts[conceptId]?.label;
  const files = standardLabel ? ['market', 'zoning'] : ['places', 'market', 'zoning'];
  const {market, places, zoning} = await loadSnapshot(files);
  const concept = standardLabel ?? buildBusinessCatalog(places.records).find(item => item.id === conceptId)?.label ??
    concepts[study.defaultCategory].label;
  const leaseId = params.get('storefront') ?? selection?.leaseId ?? 'belmont';
  const lease = market.leases.find(item => item.id === leaseId);
  const area = lease ? lease.demandMarket ?? market.defaultDemandMarket : 'the Richmond area';
  find('brief-context').textContent = lease
    ? `${concept} at ${lease.name} · ${lease.address}, ${area}`
    : `${concept} in ${area}`;
  if (!lease) find('brief-choose-link').textContent = 'Choose a storefront';
  if (fromSales) {
    back.textContent = 'Back to sales comparison';
    back.href = storefrontHref(lease?.id, 'sales-mix', true);
  }
  if (lease) {
    if (!fromSales) {
      back.textContent = 'Back to this storefront';
      back.href = storefrontHref(lease.id, 'selection', true);
    }
    const zoningLink = find('brief-zoning');
    const zoningSource = zoning?.listings[lease.id]?.reviewSource;
    if (zoningSource) {
      zoningLink.href = zoningSource;
      zoningLink.hidden = false;
    }
    const record = find('brief-log');
    record.href = storefrontHref(lease.id, 'demand-log', true);
    record.hidden = false;
  }
  const intent = find('intent');
  const notes = find('notes');
  const context = () => ({concept, market: area, intent: intent.value, notes: notes.value});
  let currentAd = '';
  const copyAd = find('copy-ad');
  const copyStatus = find('copy-status');
  function render() {
    const inputs = context();
    const result = draft(ruleAngle(inputs.intent), inputs);
    currentAd = `${result.copy}\n${result.cta}`;
    copyStatus.textContent = '';
    find('ad-angle').textContent = result.title;
    find('ad-copy').textContent = result.copy;
    find('ad-cta').textContent = result.cta;
  }
  copyAd.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentAd);
      copyStatus.textContent = 'Ad text copied.';
    } catch {
      copyStatus.textContent = 'Select the ad text above to copy it.';
    }
  });
  render();
  find('brief-output').hidden = false;
  intent.disabled = false;
  copyAd.hidden = !navigator.clipboard;
  const button = find('model-draft');
  const state = find('brief-status');
  intent.addEventListener('change', () => {
    render();
    state.textContent = '';
  });
  const model = globalThis.LanguageModel;
  try {
    if (!model || await model.availability() !== 'available') return;
  } catch {
    return;
  }
  find('device-angle').hidden = false;
  button.disabled = false;
  button.addEventListener('click', async () => {
    const before = context();
    button.disabled = true;
    state.textContent = 'Choosing an ad idea…';
    try {
      const angle = await selectOnDevice(model, before);
      if (JSON.stringify(before) !== JSON.stringify(context())) {
        state.textContent = '';
      } else if (angle) {
        intent.value = angle === ruleAngle('search') ? 'search' : 'awareness';
        render();
        state.textContent = 'Ad and audience updated above.';
      } else {
        state.textContent = 'Try again or use the ad above.';
      }
    } catch {
      state.textContent = 'Try again or use the ad above.';
    } finally {
      button.disabled = false;
    }
  });
}

start().catch(() => { find('brief-context').textContent = 'We couldn’t load the storefront data. Reload and try again.'; });
