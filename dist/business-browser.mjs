import {searchBusinessCatalog} from './business-catalog.mjs';
import {distanceMiles} from './model.mjs';

const pageSize = 10;
const number = new Intl.NumberFormat('en-US');

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** Browse Overture's mapped business types around the current map selection. */
export function setupBusinessBrowser({root = document.getElementById('business-browser'), catalog, onSelect}) {
  if (!root || !catalog.length) return {update() {}};

  const title = element('h3', `Browse ${number.format(catalog.length)} mapped business types`);
  title.id = 'business-browser-title';
  root.classList.add('business-browser');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-labelledby', title.id);

  const introduction = element('p', 'Pick a type to see similar businesses near the map pin.', 'business-browser-intro');
  const controls = element('div', undefined, 'business-browser-controls');
  const searchLabel = element('label', 'Search all business types');
  const query = element('input');
  query.type = 'search';
  query.maxLength = 120;
  query.placeholder = 'Try nail salon or bakery';
  searchLabel.append(query);
  const groupLabel = element('label', 'Browse by category');
  const group = element('select');
  const groups = [...new Set(catalog.map(idea => idea.group))].sort((a, b) => a.localeCompare(b));
  group.append(new Option('All categories', ''), ...groups.map(name => new Option(name, name)));
  groupLabel.append(group);
  controls.append(searchLabel, groupLabel);

  const around = element('p', '', 'business-browser-location');
  const table = element('table');
  table.setAttribute('aria-label', 'Overture business types near the map selection');
  const head = table.createTHead().insertRow();
  for (const label of ['Business type', 'Mapped nearby']) {
    const cell = element('th', label);
    cell.scope = 'col';
    head.append(cell);
  }
  const rows = table.createTBody();
  const pager = element('div', undefined, 'business-browser-pager');
  const summary = element('p', '', 'row-meta');
  summary.setAttribute('role', 'status');
  const prev = element('button', 'Previous', 'button secondary');
  prev.type = 'button';
  const next = element('button', 'Next', 'button secondary');
  next.type = 'button';
  const clear = element('button', 'Clear search', 'button secondary');
  clear.type = 'button';
  pager.append(summary, clear, prev, next);
  root.replaceChildren(title, introduction, controls, around, table, pager,
    element('p', 'Source: Overture Maps. Counts include places marked open or with unknown status in the map extract.', 'row-meta'));

  let counts = new Map();
  let areaKey;
  let selectedId;
  let page = 0;

  function render() {
    const matches = searchBusinessCatalog(catalog, {query: query.value, group: group.value})
      .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.label.localeCompare(b.label));
    const start = page * pageSize;
    const visible = matches.slice(start, start + pageSize);
    table.hidden = !visible.length;
    rows.replaceChildren(...visible.map(idea => {
      const row = element('tr');
      const name = element('th');
      name.scope = 'row';
      const open = element('button', idea.label, 'text-btn business-browser-type');
      open.type = 'button';
      open.setAttribute('aria-label', `Show ${idea.label} on the map`);
      if (idea.id === selectedId) open.setAttribute('aria-current', 'true');
      open.addEventListener('click', () => onSelect(idea.id));
      name.append(open, element('span', idea.group, 'business-browser-group'));
      const count = counts.get(idea.id);
      row.append(name, element('td', count === undefined ? 'Unavailable' : number.format(count)));
      return row;
    }));
    summary.textContent = visible.length
      ? `Showing ${number.format(start + 1)} to ${number.format(start + visible.length)} of ${number.format(matches.length)}`
      : 'No matches. Try a shorter search.';
    clear.hidden = Boolean(visible.length) || !query.value.trim();
    prev.hidden = next.hidden = matches.length <= pageSize;
    prev.disabled = page === 0;
    next.disabled = start + pageSize >= matches.length;
  }

  function searchAllTypes() {
    group.value = '';
    page = 0;
    render();
  }
  query.addEventListener('input', searchAllTypes);
  group.addEventListener('change', () => {
    query.value = '';
    page = 0;
    render();
  });
  clear.addEventListener('click', () => {
    query.value = '';
    searchAllTypes();
    query.focus();
  });
  prev.addEventListener('click', () => { page -= 1; render(); });
  next.addEventListener('click', () => { page += 1; render(); });
  render();

  return {
    update({site, radius, selectedId: activeId}) {
      around.textContent = site ? `Counts within ${radius} mi of ${site.name}.${site.stats?.complete === false ? ' Map coverage is partial here.' : ''}` :
        'Choose a location on the map to count nearby places.';
      const nextKey = site ? `${site.longitude},${site.latitude},${radius}` : null;
      if (areaKey === nextKey && selectedId === activeId) return;
      if (areaKey !== nextKey) {
        areaKey = nextKey;
        counts = site ? new Map(catalog.map(({id, places}) => [
          id, places.filter(place => distanceMiles(place, site) <= radius).length,
        ])) : new Map();
        page = 0;
      }
      selectedId = activeId;
      render();
    },
  };
}
