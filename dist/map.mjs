import {clamp, scoreSite} from './model.mjs';
import {study, trafficBands} from './config.mjs';

const origin = study.center;
const cosLat = Math.cos(origin[1] * Math.PI / 180);
const step = study.heatStep;
const colors = ['#dcebd5', '#c7e4c5', '#a7d8b0', '#82c6a3', '#5bb493', '#31977e', '#157967'];
const scoreOnly = Object.freeze({collect: false});
const compact = new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1});
const countFormat = new Intl.NumberFormat('en-US');

function trafficPoint(geometry) {
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
  const measure = line => {
    const lengths = [];
    let total = 0;
    for (let i = 1; i < line.length; i++) {
      const [x, y] = line[i];
      const [px, py] = line[i - 1];
      total += Math.hypot((x - px) * cosLat, y - py);
      lengths.push(total);
    }
    return {line, lengths, total};
  };
  const {line, lengths, total} = lines.map(measure).reduce((a, b) => a.total >= b.total ? a : b);
  if (!total) return line[0];
  const index = lengths.findIndex(length => length >= total / 2);
  const elapsed = lengths[index - 1] ?? 0;
  const ratio = (total / 2 - elapsed) / (lengths[index] - elapsed);
  return line[index].map((value, axis) => value + ratio * (line[index + 1][axis] - value));
}

function drawGeometry(ctx, geometry, project) {
  if (geometry.type === 'GeometryCollection') {
    for (const part of geometry.geometries) drawGeometry(ctx, part, project);
    return;
  }
  const path = (coordinates, closed = false) => {
    for (let i = 0; i < coordinates.length; i++) {
      const [x, y] = project(...coordinates[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (closed) ctx.closePath();
  };
  if (geometry.type === 'LineString') path(geometry.coordinates);
  else if (geometry.type === 'MultiLineString') geometry.coordinates.forEach(line => path(line));
  else if (geometry.type === 'Polygon') geometry.coordinates.forEach(ring => path(ring, true));
  else if (geometry.type === 'MultiPolygon') geometry.coordinates.forEach(polygon => polygon.forEach(ring => path(ring, true)));
}

/** Draw the pinned map release and keep camera gestures within its coverage. */
export function createMap({map, canvas, overlay, trafficOverlay, base, bounds, traffic, onSelect, onTraffic, onPoint, zoomIn, zoomOut, center, reset, scaleBar}) {
  const ctx = canvas.getContext('2d');
  const major = new Set(['motorway', 'trunk', 'primary']);
  const secondary = new Set(['secondary', 'tertiary']);
  const world = (longitude, latitude) => [(longitude - origin[0]) * cosLat, origin[1] - latitude];
  function traceBasemap(layer) {
    const roadPaths = [new Path2D(), new Path2D(), new Path2D()];
    const water = new Path2D();
    for (const [category, geometry] of layer.roads) drawGeometry(roadPaths[major.has(category) ? 2 : secondary.has(category) ? 1 : 0], geometry, world);
    for (const geometry of layer.water) drawGeometry(water, geometry, world);
    return {roadPaths, water};
  }
  const streets = traceBasemap(base);
  const region = base.context && traceBasemap(base.context);
  const paths = trafficBands.map(() => new Path2D());
  const trafficPins = traffic.map(segment => {
    const band = trafficBands.findIndex(({below}) => segment.aadt < below);
    const [longitude, latitude] = trafficPoint(segment.geometry);
    drawGeometry(paths[band], segment.geometry, world);
    return {...segment, longitude, latitude, band};
  }).sort((a, b) => b.aadt - a.aadt || a.id - b.id);
  const trafficById = new Map(trafficPins.map(item => [item.id, item]));
  let selectedTrafficPath = null;
  const extent = area => [(area[2] - area[0]) * cosLat, area[3] - area[1]];
  const [spanX, spanY] = extent(bounds);
  const [regionX, regionY] = extent(base.context?.bounds ?? bounds);
  let zoom = 1;
  let xOffset = 0;
  let yOffset = 0;
  const pointers = new Map();
  let gestureMoved = false;
  let frame = 0;
  let width = 0;
  let height = 0;
  let scale = 0;
  let view = null;
  let lastPlaces = null;
  let lastRadius = null;
  let heat = [];
  let pins = [];
  const project = (longitude, latitude) => [width / 2 + xOffset + (longitude - origin[0]) * cosLat * scale, height / 2 + yOffset - (latitude - origin[1]) * scale];
  const fit = () => Math.min(width / spanX, height / spanY);
  const minZoom = () => Math.min(width / regionX, height / regionY) / fit();

  function boundCamera() {
    scale = fit() * zoom;
    const limitX = Math.max(0, (regionX * scale - width) / 2 + Math.min(width, 100));
    const limitY = Math.max(0, (regionY * scale - height) / 2 + Math.min(height, 100));
    xOffset = clamp(xOffset, -limitX, limitX);
    yOffset = clamp(yOffset, -limitY, limitY);
  }

  function transformCamera(factor, x, y, newX = x, newY = y) {
    if (!scale) return;
    const next = clamp(zoom * factor, minZoom(), 8);
    const ratio = next / zoom;
    xOffset = newX - width / 2 - (x - width / 2 - xOffset) * ratio;
    yOffset = newY - height / 2 - (y - height / 2 - yOffset) * ratio;
    zoom = next;
    boundCamera();
    queueDraw();
  }

  function computeHeat(places, radius) {
    heat = [];
    for (let longitude = bounds[0] + step; longitude <= bounds[2] - step; longitude += step) {
      for (let latitude = bounds[1] + step; latitude <= bounds[3] - step; latitude += step) {
        const {score} = scoreSite({longitude, latitude}, places, radius, bounds, scoreOnly);
        if (score !== null) heat.push({longitude, latitude, score});
      }
    }
  }

  function pin(item, lease) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = lease ? 'pin lease' : 'pin';
    button.title = item.name;
    button.setAttribute('aria-label', lease ? `Lease at ${item.address}` : `Study area ${item.name}`);
    button.setAttribute('aria-pressed', String(view.selected?.id === item.id));
    if (!lease) {
      const population = view.layer === 'access' ? view.access[item.id]?.walkResidents : undefined;
      button.textContent = population === undefined ? (item.score === null ? '?' : Math.round(item.score)) : compact.format(population);
      if (population !== undefined) button.classList.add('reach-pin');
    }
    button.addEventListener('click', () => onSelect(item.id, lease ? 'lease' : 'zone'));
    return {item, element: button, lease};
  }

  function trafficPin(item) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'pin traffic-pin';
    element.style.setProperty('--traffic-color', trafficBands[item.band].color);
    element.textContent = countFormat.format(item.aadt);
    element.setAttribute('aria-label', `${item.name}: ${element.textContent} vehicles per day`);
    element.setAttribute('aria-pressed', String(item.id === view.trafficId));
    element.title = item.from && item.to ? `${item.name}, ${item.from} to ${item.to}` : item.name;
    element.addEventListener('click', () => onTraffic(item.id));
    return element;
  }

  function drawTrafficPins() {
    const active = trafficById.get(view.trafficId);
    const candidates = active ? [active, ...trafficPins] : trafficPins;
    const visible = new Set();
    const labels = [];
    for (const item of candidates) {
      if (visible.has(item.id)) continue;
      const [x, y] = project(item.longitude, item.latitude);
      if (x < 34 || x > width - 34 || y < 16 || y > height - 24 || x > width - 110 && y < 180 ||
          labels.some(([px, py]) => Math.abs(px - x) < 72 && Math.abs(py - y) < 33)) continue;
      labels.push([x, y]);
      visible.add(item.id);
      item.label ??= trafficPin(item);
      item.label.setAttribute('aria-pressed', String(item.id === view.trafficId));
      item.label.style.left = `${x}px`;
      item.label.style.top = `${y}px`;
      if (item.label.parentNode !== trafficOverlay) trafficOverlay.append(item.label);
    }
    for (const id of visibleTraffic) {
      if (!visible.has(id)) trafficById.get(id).label.remove();
    }
    visibleTraffic = visible;
  }
  let visibleTraffic = new Set();

  function selectTraffic(id) {
    view.trafficId = id;
    const segment = trafficById.get(id);
    selectedTrafficPath = segment ? new Path2D() : null;
    if (segment) drawGeometry(selectedTrafficPath, segment.geometry, world);
    queueDraw();
  }

  function drawBasemap(layer, waterColor, roadColors) {
    ctx.fillStyle = waterColor;
    ctx.fill(layer.water, 'evenodd');
    for (const [index, path] of layer.roadPaths.entries()) {
      ctx.lineWidth = [0.75, 1.2, 2.2][index] / scale;
      ctx.strokeStyle = roadColors[index];
      ctx.stroke(path);
    }
  }

  function drawRegion(studyRect) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.rect(...studyRect);
    ctx.clip('evenodd');
    ctx.translate(width / 2 + xOffset, height / 2 + yOffset);
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawBasemap(region, '#c8dee0', ['#f5f7f3', '#f5f7f3', '#b9c7bd']);
    ctx.restore();
  }

  function draw() {
    frame = 0;
    if (!view || !ctx || !map.clientWidth) return;
    width = map.clientWidth;
    height = map.clientHeight;
    const dpi = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * dpi);
    const pixelHeight = Math.round(height * dpi);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    zoom = Math.max(zoom, minZoom());
    boundCamera();
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    ctx.fillStyle = '#eaf0ea';
    ctx.fillRect(0, 0, width, height);
    const studyRect = [...project(bounds[0], bounds[3]), spanX * scale, spanY * scale];
    if (region) drawRegion(studyRect);
    for (const cell of view.layer === 'fit' ? heat : []) {
      const [x, y] = project(cell.longitude - step / 2, cell.latitude + step / 2);
      ctx.fillStyle = colors[clamp(Math.floor((cell.score - 28) / 8), 0, colors.length - 1)];
      ctx.globalAlpha = 0.57;
      ctx.fillRect(x, y, step * cosLat * scale + 0.6, step * scale + 0.6);
    }
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(width / 2 + xOffset, height / 2 + yOffset);
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawBasemap(streets, '#bad9df', ['#ffffffb8', '#fffef7', '#a7b9ab']);
    if (view.layer === 'traffic') {
      for (const [index, path] of paths.entries()) {
        ctx.lineWidth = (2.3 + index * 0.55) / scale;
        ctx.strokeStyle = trafficBands[index].color;
        ctx.stroke(path);
      }
      if (selectedTrafficPath) {
        ctx.lineWidth = 7 / scale;
        ctx.strokeStyle = '#fff';
        ctx.stroke(selectedTrafficPath);
        ctx.lineWidth = 4.5 / scale;
        ctx.strokeStyle = '#152d37';
        ctx.stroke(selectedTrafficPath);
      }
    }
    ctx.restore();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = '#556e61';
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(...studyRect);
    ctx.setLineDash([]);
    if (view.selected && view.layer !== 'traffic') {
      const [x, y] = project(view.selected.longitude, view.selected.latitude);
      const screenRadius = view.radius * scale / 69.05;
      ctx.beginPath();
      ctx.arc(x, y, screenRadius, 0, 2 * Math.PI);
      ctx.fillStyle = '#14553a12';
      ctx.fill();
      ctx.strokeStyle = '#285a4b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (view.selected.id === 'custom') {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, 2 * Math.PI);
        ctx.fillStyle = '#123938';
        ctx.fill();
      }
    }
    const dots = view.layer === 'fit' ? view.competitors : view.layer === 'competition' ? view.places : view.layer === 'closed' ? view.closed : [];
    ctx.fillStyle = view.layer === 'closed' ? '#963e13' : '#5a3f78';
    ctx.beginPath();
    for (const place of dots) {
      if (!place.competitor) continue;
      const [x, y] = project(place.longitude, place.latitude);
      if (x < 0 || x > width || y < 0 || y > height) continue;
      ctx.moveTo(x + 3.5, y);
      ctx.arc(x, y, 3.5, 0, 2 * Math.PI);
    }
    ctx.fill();
    const miles = [0.1, 0.25, 0.5, 1, 2, 5].findLast(value => value * scale / 69.05 <= 104) ?? 0.1;
    scaleBar.textContent = `${miles} mi`;
    scaleBar.style.width = `${miles * scale / 69.05}px`;
    zoomIn.disabled = zoom >= 8;
    zoomOut.disabled = zoom <= minZoom();
    if (view.layer === 'traffic') drawTrafficPins();
    for (const {item, element, lease} of pins) {
      const [x, y] = project(item.longitude, item.latitude);
      element.style.left = `${x + (lease ? 10 : 0)}px`;
      element.style.top = `${y + (lease ? 10 : 0)}px`;
      element.hidden = x < 7 || x > width - 7 || y < 14 || y > height - 16;
    }
  }

  function queueDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function update(newView) {
    const trafficChanged = newView.trafficId !== view?.trafficId;
    view = newView;
    trafficOverlay.hidden = view.layer !== 'traffic';
    if (trafficChanged) selectTraffic(view.trafficId);
    if (view.layer === 'fit' && (lastPlaces !== view.places || lastRadius !== view.radius)) {
      computeHeat(view.places, view.radius);
      lastPlaces = view.places;
      lastRadius = view.radius;
    }
    const priorFocus = pins.find(item => item.element === document.activeElement);
    pins = view.layer === 'traffic' ? [] : view.zones.map(item => pin(item, false));
    if (view.showLeases) pins.push(...view.leases.map(item => pin(item, true)));
    overlay.replaceChildren(...pins.map(item => item.element));
    if (priorFocus) pins.find(p => p.item.id === priorFocus.item.id)?.element.focus({preventScroll: true});
    queueDraw();
  }

  const local = event => {
    const rectangle = canvas.getBoundingClientRect();
    return [event.clientX - rectangle.left, event.clientY - rectangle.top];
  };
  const selectPoint = ([x, y]) => {
    if (!scale || view?.layer === 'traffic') return;
    const longitude = origin[0] + (x - width / 2 - xOffset) / (scale * cosLat);
    const latitude = origin[1] - (y - height / 2 - yOffset) / scale;
    if (longitude >= bounds[0] && longitude <= bounds[2] && latitude >= bounds[1] && latitude <= bounds[3]) onPoint({longitude, latitude});
  };
  const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    gestureMoved = pointers.size > 0;
    pointers.set(event.pointerId, local(event));
    canvas.focus({preventScroll: true});
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const [x, y] = local(event);
    const next = [x, y];
    if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1];
      transformCamera(distance(next, other) / Math.max(1, distance(previous, other)), ...middle(previous, other), ...middle(next, other));
    } else {
      if (!gestureMoved && distance(previous, next) < 4) return;
      gestureMoved = true;
      transformCamera(1, ...previous, x, y);
    }
    pointers.set(event.pointerId, next);
  });
  canvas.addEventListener('pointerup', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    pointers.delete(event.pointerId);
    const next = local(event);
    if (!gestureMoved && distance(previous, next) < 4) selectPoint(next);
  });
  canvas.addEventListener('pointercancel', event => pointers.delete(event.pointerId));
  canvas.addEventListener('lostpointercapture', event => pointers.delete(event.pointerId));
  canvas.addEventListener('wheel', event => {
    if (document.activeElement !== canvas || event.deltaY === 0) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
    transformCamera(Math.exp(-clamp(delta, -160, 160) * 0.005), ...local(event));
  }, {passive: false});

  const zoomBy = factor => transformCamera(factor, width / 2, height / 2);
  const resetView = () => { zoom = 1; xOffset = 0; yOffset = 0; boundCamera(); queueDraw(); };
  canvas.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const nudge = {ArrowLeft: [64, 0], ArrowRight: [-64, 0], ArrowUp: [0, 64], ArrowDown: [0, -64]};
    if (Object.hasOwn(nudge, event.key)) transformCamera(1, 0, 0, ...nudge[event.key]);
    else if (event.key === '+' || event.key === '=') zoomBy(1.35);
    else if (event.key === '-') zoomBy(1 / 1.35);
    else if (event.key === 'Home') resetView();
    else if (event.key === 'Enter') selectPoint([width / 2, height / 2]);
    else return;
    event.preventDefault();
  });
  zoomIn.addEventListener('click', () => zoomBy(1.35));
  zoomOut.addEventListener('click', () => zoomBy(1 / 1.35));
  center.addEventListener('click', () => {
    if (!view?.selected || !scale) return;
    const target = view.layer === 'traffic' ? trafficById.get(view.trafficId) ?? view.selected : view.selected;
    const [x, y] = project(target.longitude, target.latitude);
    const desiredScale = Math.min(width, height) * 0.32 * 69.05 / view.radius;
    transformCamera(desiredScale / scale, x, y, width / 2, height / 2);
  });
  reset.addEventListener('click', resetView);
  new ResizeObserver(queueDraw).observe(map);
  return {update, selectTraffic};
}
