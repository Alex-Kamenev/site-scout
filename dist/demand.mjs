const storagePrefix = 'site-scout-demand-v1:';
const targetPrefix = 'site-scout-demand-target-v1:';
const fields = {walkIns: 'walk-ins', paidPreorders: 'preorders', deliveryOrders: 'deliveries'};
const channelLabels = {walkIns: 'walk-ins', paidPreorders: 'paid preorders', deliveryOrders: 'delivery orders'};
const channels = Object.keys(fields);
const countLimit = 1_000_000;
const recordLimit = 1_000;
const maxRecordSize = 512;
const number = new Intl.NumberFormat('en-US');
const dateLabel = new Intl.DateTimeFormat('en-US', {dateStyle: 'medium', timeZone: 'UTC'});
const keyFor = ({siteId, date}) => `${storagePrefix}${siteId}:${date}`;

/** Keep only a valid storefront/date pair and the counts actually measured. */
export function validateDemandEntry(value) {
  if (typeof value?.siteId !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value.siteId) ||
      typeof value.date !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value.date)) return null;
  const date = new Date(value.date);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value.date) return null;
  const counts = channels.map(channel => value[channel]);
  if (counts.every(count => count === null) || !counts.every(count =>
    count === null || Number.isInteger(count) && count >= 0 && count <= countLimit)) return null;
  return {siteId: value.siteId, date: value.date, ...Object.fromEntries(channels.map(channel => [channel, value[channel]]))};
}

/** Store each day's counts separately so tabs can save different days independently. */
export function createDemandStore(storage) {
  let durable = Boolean(storage);
  let unreadable = false;
  let saved = new Map();

  function read() {
    if (durable) {
      try {
        const entries = new Map();
        unreadable = false;
        for (let index = 0; index < storage.length; index++) {
          const key = storage.key(index);
          if (!key?.startsWith(storagePrefix)) continue;
          const raw = storage.getItem(key);
          let entry;
          try { entry = raw?.length <= maxRecordSize ? validateDemandEntry(JSON.parse(raw)) : null; }
          catch { entry = null; }
          if (entry && keyFor(entry) === key && entries.size < recordLimit) entries.set(key, entry);
          else unreadable = true;
        }
        saved = entries;
      } catch { durable = false; }
    }
    return {entries: [...saved.values()], durable, unreadable};
  }

  function change(value, previous = null, remove = false) {
    const entry = validateDemandEntry(value);
    if (!entry) return 'invalid';
    read();
    const key = keyFor(entry);
    const current = saved.get(key);
    if (previous ? !current || channels.some(channel => current[channel] !== previous[channel]) : current) {
      return previous ? 'changed' : 'duplicate';
    }
    if (!current && saved.size >= recordLimit) return 'full';
    if (durable) {
      try {
        if (remove) storage.removeItem(key);
        else storage.setItem(key, JSON.stringify(entry));
      } catch { durable = false; }
    }
    if (remove) saved.delete(key);
    else saved.set(key, entry);
    return 'ok';
  }

  return {read, save: (entry, previous) => change(entry, previous), remove: entry => change(entry, entry, true)};
}

/** Keep one editable test target per storefront, separate from observed counts. */
export function createDemandTargetStore(storage) {
  let durable = Boolean(storage);
  const saved = new Map();
  return {
    read(siteId) {
      if (durable) {
        try {
          const raw = storage.getItem(targetPrefix + siteId);
          let target = null;
          try { target = raw?.length <= maxRecordSize ? JSON.parse(raw) : null; }
          catch { /* Invalid saved settings can be replaced. */ }
          saved.set(siteId, validTarget(target) ? target : null);
        } catch { durable = false; }
      }
      return saved.get(siteId) ?? null;
    },
    save(siteId, target) {
      saved.set(siteId, target);
      if (durable) {
        try {
          if (target) storage.setItem(targetPrefix + siteId, JSON.stringify(target));
          else storage.removeItem(targetPrefix + siteId);
        } catch { durable = false; }
      }
      return durable;
    },
  };
}

function validTarget(target) {
  return target && Object.hasOwn(fields, target.channel) && Number.isInteger(target.count) && target.count >= 1 && target.count <= countLimit;
}

/** Compare the latest two measured days for the chosen metric. Zero counts as measured. */
export function assessDemandTarget(entries, target) {
  if (!validTarget(target)) return null;
  const days = entries.filter(entry => Number.isInteger(entry[target.channel]))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2)
    .map(entry => ({date: entry.date, count: entry[target.channel]}));
  const hits = days.filter(day => day.count >= target.count).length;
  if (days.length < 2 || hits === 1) return {days, next: 'repeat'};
  return {days, next: hits === 2 ? 'broker' : 'look'};
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Export the counts for every storefront. Blank cells mean unmeasured activity. */
export function demandCsv(entries, listings) {
  const names = new Map(listings.map(({id, name}) => [id, name]));
  const rows = [['Storefront', 'Date', 'Walk-ins', 'Paid preorders', 'Delivery orders']];
  for (const entry of entries) rows.push([names.get(entry.siteId) ?? entry.siteId, entry.date, ...channels.map(channel => entry[channel])]);
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatCount(count) {
  return count === null ? 'Not counted' : number.format(count);
}

/** Attach an observation log to the published storefront catalog. */
export function setupDemandLog(listings) {
  const byId = id => document.getElementById(`demand-${id}`);
  const section = byId('log');
  const site = byId('site');
  const date = byId('date');
  const form = byId('form');
  const save = byId('save');
  const cancel = byId('cancel');
  const feedback = byId('feedback');
  const undo = byId('undo');
  const download = byId('export');
  const targetForm = byId('target-form');
  const targetChannel = byId('target-channel');
  const targetCount = byId('target-count');
  const targetClear = byId('target-clear');
  const targetStatus = byId('target-status');
  const inputs = Object.fromEntries(channels.map(channel => [channel, byId(fields[channel])]));
  let storage;
  try { storage = window.localStorage; } catch { /* Use a page-only log if storage is blocked. */ }
  const store = createDemandStore(storage);
  const targets = createDemandTargetStore(storage);
  let editing = null;
  let deleted = null;
  let dirty = false;
  let manualSelection = false;

  if (!listings.length) return {select: () => false};
  for (const listing of listings) site.add(new Option(listing.name, listing.id));
  for (const input of Object.values(inputs)) input.max = countLimit;
  let selected = site.value;

  function prepareForm(entry = null) {
    editing = entry;
    dirty = false;
    date.max = today();
    date.value = entry?.date ?? date.max;
    date.readOnly = Boolean(entry);
    for (const channel of channels) inputs[channel].value = entry?.[channel] ?? '';
    save.textContent = entry ? 'Save changes' : 'Save results';
    cancel.textContent = 'Cancel edit';
    cancel.hidden = !entry;
  }

  function remove(entry) {
    const result = store.remove(entry);
    if (result === 'ok') {
      deleted = entry;
      if (editing?.date === entry.date) prepareForm();
      feedback.textContent = 'Counts deleted.';
      undo.hidden = false;
    } else feedback.textContent = 'That entry changed in another tab. Use the latest entry below.';
    render();
    if (!undo.hidden) undo.focus();
  }

  function row(entry) {
    const displayDate = dateLabel.format(new Date(entry.date));
    const tr = element('tr');
    const heading = element('th');
    heading.scope = 'row';
    const time = element('time', displayDate);
    time.dateTime = entry.date;
    heading.append(time);
    tr.append(heading, ...channels.map(channel => element('td', formatCount(entry[channel]))));
    const actions = element('td');
    actions.className = 'demand-row-actions';
    const edit = element('button', 'Edit');
    const drop = element('button', 'Delete');
    edit.setAttribute('aria-label', `Edit counts for ${displayDate}`);
    drop.setAttribute('aria-label', `Delete counts for ${displayDate}`);
    edit.addEventListener('click', () => {
      prepareForm(entry);
      feedback.textContent = `Editing ${displayDate}.`;
      inputs.walkIns.focus();
    });
    drop.addEventListener('click', () => remove(entry));
    for (const button of [edit, drop]) {
      button.type = 'button';
      button.className = 'text-btn';
    }
    actions.append(edit, drop);
    tr.append(actions);
    return tr;
  }

  function loadTarget() {
    const target = targets.read(site.value);
    targetChannel.value = target?.channel ?? 'paidPreorders';
    targetCount.value = target?.count ?? '';
    targetStatus.textContent = '';
  }

  function renderDecision(entries) {
    const target = targets.read(site.value);
    const assessment = assessDemandTarget(entries, target);
    targetClear.hidden = !assessment;
    byId('decision').hidden = !assessment;
    if (!assessment) return;

    const {days, next} = assessment;
    const titles = {repeat: days.length ? 'Test again' : 'Ready to test', look: 'Keep looking', broker: 'Talk to the broker'};
    const repeat = [
      'Run the same offer on two days with similar hours and promotion.',
      'Log one more test day with similar hours and promotion.',
      'One day met the target. Repeat the test with similar hours and promotion.',
    ];
    const details = {
      repeat: repeat[days.length],
      look: 'Neither day met the target. Try another location if enough local customers saw the offer. If reach was low, test here again.',
      broker: 'Both days met the target. Ask for the total monthly lease cost in writing.',
    };
    const targetLabel = `Target: ${number.format(target.count)} ${channelLabels[target.channel]} per test day.`;
    const dayCounts = [...days].reverse().map(day => `${dateLabel.format(new Date(day.date))}: ${number.format(day.count)}`);
    byId('decision-title').textContent = titles[next];
    byId('decision-counts').textContent = [targetLabel, dayCounts.join(' · ')].filter(Boolean).join(' ');
    byId('decision-detail').textContent = details[next];
    const source = listings.find(listing => listing.id === site.value)?.url;
    byId('decision-listing').hidden = next !== 'broker' || !source;
    if (source) byId('decision-broker').href = source;
  }

  function render() {
    const {entries, durable, unreadable} = store.read();
    const active = entries.filter(entry => entry.siteId === site.value).sort((a, b) => b.date.localeCompare(a.date));
    renderDecision(active);
    byId('days').textContent = active.length ? `${active.length} ${active.length === 1 ? 'day' : 'days'} recorded` : 'No test results for this storefront yet.';
    for (const channel of channels) {
      const counts = active.map(entry => entry[channel]).filter(count => count !== null);
      byId(`total-${fields[channel]}`).textContent = formatCount(counts.length ? counts.reduce((sum, count) => sum + count, 0) : null);
    }
    byId('totals').hidden = !active.length;
    byId('table').hidden = !active.length;
    byId('rows').replaceChildren(...active.map(row));
    download.hidden = !entries.length;
    const storageStatus = byId('storage');
    storageStatus.hidden = !entries.length && !unreadable;
    const storageNote = durable ? 'Results are saved in this browser.' : 'This browser couldn’t save results. Download a copy before leaving.';
    storageStatus.textContent = unreadable ? `${storageNote} Some stored entries couldn’t be read.` : storageNote;
    return durable;
  }

  function select(id, {follow = false} = {}) {
    if (!listings.some(listing => listing.id === id)) return false;
    if (selected === id) return true;
    if (dirty || editing) {
      if (!follow) feedback.textContent = 'Save or clear this entry before switching storefronts.';
      return false;
    }
    if (follow && manualSelection) return false;
    selected = site.value = id;
    prepareForm();
    loadTarget();
    feedback.textContent = '';
    undo.hidden = true;
    deleted = null;
    render();
    return true;
  }

  site.addEventListener('change', () => {
    if (select(site.value)) manualSelection = true;
    else site.value = selected;
  });
  targetForm.addEventListener('submit', event => {
    event.preventDefault();
    const target = {channel: targetChannel.value, count: targetCount.valueAsNumber};
    if (!validTarget(target)) return;
    const durable = targets.save(site.value, target);
    render();
    targetStatus.textContent = durable ? 'Target saved.' : 'Target set for this page only.';
  });
  targetClear.addEventListener('click', () => {
    const durable = targets.save(site.value, null);
    loadTarget();
    render();
    targetStatus.textContent = durable ? 'Target cleared.' : 'Target cleared for this page only.';
    targetCount.focus();
  });
  form.addEventListener('input', () => {
    dirty = true;
    cancel.textContent = editing ? 'Cancel edit' : 'Clear entry';
    cancel.hidden = false;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const counts = Object.fromEntries(channels.map(channel => [channel, inputs[channel].value === '' ? null : inputs[channel].valueAsNumber]));
    const result = store.save({siteId: site.value, date: date.value, ...counts}, editing);
    if (result === 'ok' || result === 'changed') prepareForm();
    const durable = render();
    feedback.textContent = {
      ok: durable ? 'Counts saved.' : 'Counts recorded for this page. Download a copy before leaving.',
      duplicate: 'This day already has an entry. Edit it below.',
      changed: 'That entry changed in another tab. Use the latest entry below.',
      invalid: 'Enter at least one count. Use 0 if you counted none.',
      full: 'The log holds 1,000 days across all storefronts. Download a copy before deleting older entries.',
    }[result];
  });
  cancel.addEventListener('click', () => {
    prepareForm();
    feedback.textContent = '';
    date.focus();
  });
  undo.addEventListener('click', () => {
    const result = store.save(deleted);
    feedback.textContent = result === 'ok' ? 'Counts restored.' : 'Couldn’t restore the counts. Check the entries below.';
    undo.hidden = true;
    deleted = null;
    render();
    save.focus();
  });
  download.addEventListener('click', () => {
    const {entries} = store.read();
    if (!entries.length) return;
    entries.sort((a, b) => b.date.localeCompare(a.date) || a.siteId.localeCompare(b.siteId));
    const url = URL.createObjectURL(new Blob([demandCsv(entries, listings)], {type: 'text/csv;charset=utf-8'}));
    const link = element('a');
    link.href = url;
    link.download = 'site-scout-storefront-counts.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  });
  window.addEventListener('storage', event => {
    if (event.storageArea !== storage) return;
    const targetChanged = !event.key || event.key === targetPrefix + site.value;
    if (targetChanged) loadTarget();
    if (targetChanged || event.key.startsWith(storagePrefix)) render();
  });
  prepareForm();
  loadTarget();
  render();
  section.hidden = false;
  return {select};
}
