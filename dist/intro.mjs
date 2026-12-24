const flyoverDuration = 3000;
const guideStart = 1450;
const guideDuration = 4250;
const revealDuration = 860;
const narrationLimit = 9500;
const introKey = 'site-scout-city-intro-v11';
const palette = [
  ['#8a9c88', '#546e62', '#53665e'],
  ['#adb29a', '#6f8070', '#526b62'],
  ['#739589', '#456a60', '#396158'],
  ['#c7c1a2', '#83917c', '#68796d'],
];
const storefront = {x: -2.7, z: 2.18, width: 2.15, depth: 2.07, height: 1.54, primary: true};

/** Build illustrative city blocks around the highlighted storefront. */
function cityBlocks() {
  const parcels = [];
  const buildings = [];
  for (let row = -2; row <= 2; row += 1) {
    for (let column = -3; column <= 2; column += 1) {
      const x = column * 6.4 + 1.05;
      const z = row * 5.6 + 1.05;
      const seed = (row + 2) * 6 + column + 3;
      const hasStorefront = column === -1 && row === 0;
      const park = !hasStorefront && seed % 7 === 0;
      parcels.push({x, z, width: 4.9, depth: 4.1, park});
      if (park) continue;
      for (let side = 0; side < 2; side += 1) {
        if (hasStorefront && side === 1) {
          buildings.push(storefront);
          continue;
        }
        if ((seed + side * 3) % 11 === 0) continue;
        const height = .59 + (seed * 13 + side * 7) % 25 * .11;
        buildings.push({
          x: x + .27 + side * 2.36, z: z + .37 + (seed + side) % 3 * .16,
          width: 1.55 + (seed + side) % 3 * .19, depth: 2.55 + (seed + side) % 4 * .27,
          height, colors: palette[(seed + side * 2) % palette.length],
        });
      }
    }
  }
  return {parcels, buildings};
}

const scene = cityBlocks();

function ease(progress) {
  const value = Math.max(0, Math.min(1, progress));
  return value * value * (3 - 2 * value);
}

/** Fly across the blocks first, then zoom toward the example storefront. */
function camera(width, height, progress) {
  const glide = ease(progress / .93);
  const zoom = ease((progress - .31) / .69);
  const yaw = .18 + .35 * glide;
  const pitch = .92 - .17 * zoom;
  const distance = 39 - 9 * zoom;
  const targetX = -9 + (storefront.x + storefront.width / 2 + 9) * glide;
  const targetZ = -4 + (storefront.z + storefront.depth / 2 + 4) * glide;
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  const focal = Math.min(width * 1.4, height * 1.58) * (1 + .72 * zoom);
  return ([worldX, y, worldZ]) => {
    const x = worldX - targetX;
    const z = worldZ - targetZ;
    const forward = x * sinYaw + z * cosYaw;
    const depth = distance - (forward * cosPitch + y * sinPitch);
    const scale = focal / depth;
    return [width * .5 + (x * cosYaw - z * sinYaw) * scale,
      height * .51 + (forward * sinPitch - y * cosPitch) * scale, depth];
  };
}

function plot(context, points, color, outline) {
  context.beginPath();
  context.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) context.lineTo(x, y);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  if (outline) {
    context.strokeStyle = outline;
    context.lineWidth = 1;
    context.stroke();
  }
}

function groundRect(project, x, z, width, depth, elevation = 0) {
  return [[x, elevation, z], [x + width, elevation, z],
    [x + width, elevation, z + depth], [x, elevation, z + depth]].map(project);
}

function drawGround(context, project, width, height) {
  const backdrop = context.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, '#102b2a');
  backdrop.addColorStop(.56, '#1b4140');
  backdrop.addColorStop(1, '#2a5350');
  context.fillStyle = backdrop;
  context.fillRect(0, 0, width, height);
  const rect = (x, z, w, d, color) => plot(context, groundRect(project, x, z, w, d), color);
  for (let row = -2; row <= 3; row += 1) rect(-19, row * 5.6 - .15, 38, 1, '#28504d');
  for (let column = -3; column <= 3; column += 1) rect(column * 6.4 - .15, -11.2, 1, 28, '#28504d');
  const dash = (x, z, endX, endZ) => {
    const [left, top] = project([x, 0, z]);
    const [right, bottom] = project([endX, 0, endZ]);
    context.moveTo(left, top);
    context.lineTo(right, bottom);
  };
  context.beginPath();
  for (let row = -2; row <= 3; row += 1) {
    const z = row * 5.6 + .29;
    for (let x = -19; x < 19; x += 1.15) dash(x, z, x + .36, z);
  }
  for (let column = -3; column <= 3; column += 1) {
    const x = column * 6.4 + .29;
    for (let z = -11.2; z < 16.8; z += 1.15) dash(x, z, x, z + .36);
  }
  context.strokeStyle = '#68867e';
  context.lineWidth = .65;
  context.stroke();
  for (const {x, z, width: w, depth, park} of scene.parcels) {
    plot(context, groundRect(project, x, z, w, depth), park ? '#487769' : '#385d56', '#51766b');
    if (park) {
      rect(x + .21, z + .23, w - .45, .16, '#6e8d72');
      rect(x + w * .4, z + .23, .16, depth - .48, '#6e8d72');
      for (let i = 0; i < 4; i += 1) {
        const [px, py] = project([x + .56 + i * 1.02, 0, z + depth * .74]);
        context.fillStyle = '#7fa487';
        context.beginPath();
        context.arc(px, py, 2, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  plot(context, groundRect(project, storefront.x - .19, storefront.z - .2,
    storefront.width + .38, storefront.depth + .4), '#a08350', '#cfad6e');
}

function drawBuilding(context, project, {x, z, width, depth, height, primary, colors}) {
  const [, b, c, d] = groundRect(project, x, z, width, depth);
  const [topA, topB, topC, topD] = groundRect(project, x, z, width, depth, height);
  const [roof, front, side] = primary ? ['#f6d795', '#b8793f', '#965929'] : colors;
  plot(context, [b, c, topC, topB], side);
  plot(context, [c, d, topD, topC], front);
  if (height >= 1.2) {
    const facade = (start, at, w, h, color) => plot(context, [
      [start, at, z + depth], [start + w, at, z + depth],
      [start + w, at + h, z + depth], [start, at + h, z + depth],
    ].map(project), color);
    for (let left = 0; left < 3; left += 1) {
      facade(x + width * (.12 + left * .265), height * .28, width * .16, height * .32,
        primary ? '#3d574d' : '#9eb3a0');
    }
    if (primary) facade(x, height * .68, width, height * .16, '#f9e5ad');
  }
  plot(context, [topA, topB, topC, topD], roof, primary ? '#ffe9b5' : '#b8c5a950');
  if (height > 2.4) {
    const [tx, tz] = [x + width * .32, z + depth * .3];
    plot(context, groundRect(project, tx, tz, width * .36, depth * .4, height), '#4163576e');
  }
}

function drawPin(context, project, progress, width) {
  const [x, y] = project([storefront.x + storefront.width / 2, storefront.height, storefront.z + storefront.depth / 2]);
  const size = (width < 430 ? 8 : 11) + 3 * ease(progress);
  const top = y - size * (1.65 + .8 * progress);
  context.globalAlpha = ease((progress - .17) / .46);
  context.strokeStyle = '#ffe4a4';
  context.lineWidth = 1.35;
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x, top);
  context.stroke();
  context.beginPath();
  context.arc(x, top, size * 1.38, 0, Math.PI * 2);
  context.fillStyle = '#ffe4a42c';
  context.fill();
  context.beginPath();
  context.arc(x, top, size, 0, Math.PI * 2);
  context.fillStyle = '#f7d893';
  context.fill();
  context.strokeStyle = '#ffeed0';
  context.stroke();
  context.beginPath();
  context.arc(x, top, size * .32, 0, Math.PI * 2);
  context.fillStyle = '#3f5748';
  context.fill();
  context.globalAlpha = 1;
}

function draw(context, width, height, progress) {
  const project = camera(width, height, progress);
  drawGround(context, project, width, height);
  const sorted = scene.buildings.map(building => ({
    building, depth: project([building.x + building.width / 2, 0, building.z + building.depth / 2])[2],
  })).sort((a, b) => b.depth - a.depth);
  for (const {building} of sorted) drawBuilding(context, project, building);
  drawPin(context, project, progress, width);
}

function createGuide(showMascot) {
  const panel = document.createElement('section');
  panel.className = 'city-intro-guide';
  panel.setAttribute('aria-label', 'What Site Scout does');
  panel.hidden = true;
  const stage = document.createElement('div');
  stage.className = 'city-intro-guide-stage';
  const art = document.createElement('div');
  art.className = 'city-intro-guide-art';
  const avatar = document.createElement('img');
  avatar.alt = '';
  avatar.width = 460;
  avatar.height = 380;
  if (showMascot) {
    avatar.addEventListener('error', () => stage.classList.add('city-intro-guide-text-only'));
    avatar.src = new URL('./assets/scout-guide.webp?v=11', import.meta.url).href;
    art.append(avatar);
  } else {
    stage.classList.add('city-intro-guide-text-only');
  }

  const script = document.createElement('div');
  script.className = 'city-intro-guide-script';
  const headline = document.createElement('h2');
  const tagline = document.createElement('span');
  tagline.textContent = 'The edge you need.';
  headline.append('Site Scout. ', tagline);
  const summary = document.createElement('p');
  summary.textContent = 'Compare rents, scout the competition and test demand.';
  const invitation = document.createElement('p');
  invitation.className = 'city-intro-invitation';
  invitation.textContent = 'Find your Storefront!';
  script.append(headline, summary, invitation);
  stage.append(script, art);
  panel.append(stage);
  return panel;
}

/** Carry the storefront artwork into the exact crop used by the landing page. */
function matchHero(screen) {
  const hero = document.querySelector('.storefront-hero .hero-art');
  if (!hero?.complete || !hero.naturalWidth || typeof hero.animate !== 'function') return;
  const view = screen.getBoundingClientRect();
  const box = hero.getBoundingClientRect();
  if (!box.width || !box.height || box.top < view.top || box.bottom > view.bottom) return;
  const left = box.left - view.left;
  const top = box.top - view.top;
  const zoom = Math.min(view.width * .91 / box.width, view.height * .63 / box.height, 2.25);
  const x = (view.width - box.width) / 2 - left;
  const y = (view.height - box.height) / 2 - top;
  const artwork = hero.cloneNode(false);
  artwork.classList.add('city-intro-match');
  artwork.setAttribute('aria-hidden', 'true');
  Object.assign(artwork.style, {
    left: `${left}px`, top: `${top}px`, width: `${box.width}px`, height: `${box.height}px`,
  });
  screen.append(artwork);
  const centered = `translate(${x}px, ${y}px) scale(${zoom})`;
  artwork.animate([
    {opacity: 0, transform: centered, offset: 0},
    {opacity: 1, transform: centered, offset: .24, easing: 'cubic-bezier(.2,.72,.25,1)'},
    {opacity: 1, transform: 'none', offset: .86},
    {opacity: 0, transform: 'none', offset: 1},
  ], {duration: revealDuration, fill: 'both'});
}

/** Play a camera move, then introduce Site Scout before revealing the page. */
export function startCityIntro({replay = false} = {}) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (document.hidden || !/\/(?:index\.html)?$/.test(location.pathname)) return;
  if (!replay) {
    if (motion.matches || location.hash || location.search) return;
    try {
      if (sessionStorage.getItem(introKey)) return;
    } catch {
      return;
    }
  }

  const screen = document.createElement('dialog');
  if (typeof screen.showModal !== 'function') return;
  screen.className = 'city-intro-screen';
  screen.autofocus = true;
  screen.setAttribute('aria-label', 'Site Scout introduction');
  screen.setAttribute('aria-description', 'Press Escape or tap to close.');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d', {alpha: false});
  if (!context) return;

  const title = document.createElement('div');
  title.className = 'city-intro-brand';
  title.setAttribute('aria-hidden', 'true');
  const icon = document.createElement('img');
  icon.src = new URL('./assets/scout-icon.png', import.meta.url).href;
  icon.alt = '';
  title.append(icon, 'Site Scout');
  const panel = createGuide(!motion.matches);
  const narration = replay ? document.createElement('audio') : null;
  screen.append(canvas, title, panel);
  if (narration) {
    narration.hidden = true;
    screen.append(narration);
  }

  let width;
  let height;
  let frame;
  let timeout;
  let started;
  let progress = motion.matches ? 1 : 0;
  let phase = 'flyover';
  let narrating = false;
  const openedAt = performance.now();

  function setDeadline(callback, delay) {
    clearTimeout(timeout);
    timeout = setTimeout(callback, delay);
  }

  function showGuide() {
    phase = 'guide';
    panel.hidden = false;
    screen.classList.add('city-intro-show-guide');
    setRevealDeadline();
  }

  function setRevealDeadline() {
    const elapsed = performance.now() - openedAt;
    setDeadline(reveal, narrating ? Math.max(0, narrationLimit - elapsed) : guideDuration);
  }

  function reveal() {
    if (phase !== 'guide') return;
    phase = 'reveal';
    narration?.pause();
    if (!motion.matches) matchHero(screen);
    screen.classList.add('city-intro-reveal');
    setDeadline(() => finish(true), motion.matches ? 0 : revealDuration);
  }

  function resize() {
    if (phase === 'reveal') {
      finish(true);
      return;
    }
    try {
      const box = screen.getBoundingClientRect();
      width = box.width || innerWidth;
      height = box.height || innerHeight;
      const ratio = Math.min(1.5, devicePixelRatio || 1, Math.sqrt(2_250_000 / (width * height)));
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(context, width, height, progress);
    } catch {
      finish(true);
    }
  }

  function finish(restoreFocus = false) {
    if (phase === 'closed') return;
    phase = 'closed';
    narration?.pause();
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    window.removeEventListener('resize', resize);
    window.removeEventListener('pagehide', onPageHide);
    document.removeEventListener('visibilitychange', onVisibility);
    motion.removeEventListener('change', onMotion);
    const wasOpen = screen.open;
    if (wasOpen) screen.close();
    screen.remove();
    if (restoreFocus && wasOpen && !document.hidden) {
      document.getElementById(replay ? 'replay-intro' : 'main')?.focus({preventScroll: true});
    }
  }

  function onVisibility() {
    if (document.hidden) onPageHide();
  }

  function onPageHide() {
    finish();
  }

  function onMotion(event) {
    if (event.matches) finish(true);
  }

  function tick(time) {
    frame = undefined;
    started ??= time;
    const elapsed = time - started;
    if (phase !== 'reveal' && progress < 1) {
      progress = Math.min(1, elapsed / flyoverDuration);
      try {
        draw(context, width, height, progress);
      } catch {
        finish(true);
        return;
      }
    }
    if (phase === 'flyover' && elapsed >= guideStart) showGuide();
    if (phase !== 'reveal' && progress < 1) {
      frame = requestAnimationFrame(tick);
    }
  }

  screen.addEventListener('cancel', event => {
    event.preventDefault();
    finish(true);
  });
  screen.addEventListener('click', () => finish(true));
  narration?.addEventListener('playing', () => {
    if (phase !== 'flyover' && phase !== 'guide') return;
    narrating = true;
    if (phase === 'guide') setRevealDeadline();
  });
  narration?.addEventListener('ended', reveal);
  narration?.addEventListener('error', () => {
    if (!narrating) return;
    narrating = false;
    if (phase === 'guide') setRevealDeadline();
  });
  resize();
  if (phase === 'closed') return;
  try {
    document.body.append(screen);
    screen.showModal();
    if (!replay) sessionStorage.setItem(introKey, '1');
  } catch {
    finish();
    return;
  }
  window.addEventListener('resize', resize);
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibility);
  motion.addEventListener('change', onMotion);
  if (motion.matches) {
    showGuide();
  } else {
    setDeadline(() => finish(true), 3500);
    frame = requestAnimationFrame(tick);
  }
  if (narration) {
    narration.src = new URL('./assets/scout-guide.mp3?v=12', import.meta.url).href;
    narration.play().catch(() => {});
  }
}
