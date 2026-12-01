// ass://theme — Theme studio.
//
// Registered messages on this page: ass.getTheme, ass.setTheme, ass.resetTheme,
// ass.openCommandBar; listener 'ass-theme-changed'. ass.setTheme takes the whole
// theme { colors: {ink, ground} | null, pattern, shape, density, radius } and
// refuses any pair under 7.5 : 1, so a refused pair is never sent.
// Start page: ass.getStartPrefs, ass.setArtPrefs take and return
// { art_style, art_motion, show_clock, show_shortcuts }; a patch may carry any
// of the four.
//
// Every preset pair is at 8 : 1 or more (WCAG relative luminance):
// Ink and Paper 21.0, Blueprint 16.4, Signal 8.6, Moss 15.2, Warm Paper 15.6,
// Graphite 16.4, Espresso 15.6, Cobalt 15.7, Terminal 15.2, Plum 16.3.

import {
  mountDotArtHero,
  fitCanvas,
  drawPatternSwatch,
  parseHex,
  renderArt,
  startLoop,
  ART_STYLES,
  ART_CATALOG,
  ART_BACKDROP,
} from '../dot-art.js';

const live = typeof chrome !== 'undefined' && typeof chrome.send === 'function';
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const FLOOR = assTheme.CONTRAST_FLOOR;
const HEX = /^#[0-9a-f]{6}$/i;

if (!live) {
  const tone = new URLSearchParams(location.search).get('tone');
  if (tone === 'light' || tone === 'dark') assTheme.apply({ ...assTheme.DEFAULT, tone });
}

// The theme in the form ass.setTheme takes.
const wire = (t) => ({
  colors: t.colors ? { ink: t.colors.ink, ground: t.colors.ground } : null,
  pattern: t.pattern,
  shape: t.shape,
  density: t.density,
  radius: t.radius,
});

let saved = wire(assTheme.current);

const hero = mountDotArtHero($('art'), {
  pattern: saved.pattern,
  shape: saved.shape,
  density: saved.density,
  mode: 'idle',
  trackPointer: true,
});

// ---- Status chip --------------------------------------------------------
const status = $('status');
const setStatus = (state, text) => {
  status.dataset.state = state;
  status.textContent = text;
  status.title = text;
};
setStatus(live ? 'saved' : 'preview', live ? 'Saved' : 'Preview only');

// ---- Colors in effect ---------------------------------------------------
const effective = () => {
  const cs = getComputedStyle(root);
  return {
    ink: (parseHex(cs.getPropertyValue('--ink')) || '#000000').toLowerCase(),
    ground: (parseHex(cs.getPropertyValue('--ground')) || '#ffffff').toLowerCase(),
  };
};

const ratioText = (r) => r.toFixed(1) + ' : 1';

function showContrast(ink, ground) {
  const out = $('contrast');
  const r = assTheme.ratio(ink, ground);
  const ok = r >= FLOOR;
  out.dataset.ok = String(ok);
  out.textContent = ok
    ? ratioText(r) + ' · Readable'
    : ratioText(r) + ' · Under 7.5 : 1. Not applied.';
  return ok;
}

// ---- Render -------------------------------------------------------------
const presets = [...document.querySelectorAll('.preset')];
const patterns = [...document.querySelectorAll('.pattern')];
const shapeButtons = [...$('shape').querySelectorAll('button')];

for (const b of presets) {
  const sw = b.querySelector('.sw');
  if (b.dataset.ink) {
    sw.style.setProperty('--sw-ink', b.dataset.ink);
    sw.style.setProperty('--sw-ground', b.dataset.ground);
  }
}

function drawSwatches() {
  const ink = effective().ink;
  for (const b of patterns) {
    const canvas = b.querySelector('canvas');
    const [ctx, w] = fitCanvas(canvas);
    if (!w) continue;
    ctx.fillStyle = ink;
    drawPatternSwatch(ctx, w, b.dataset.pattern, assTheme.current.shape);
  }
}

function render() {
  const t = assTheme.current;
  const { ink, ground } = effective();
  for (const b of presets) {
    const on = b.dataset.preset === 'system'
      ? !t.colors
      : !!t.colors && t.colors.ink === b.dataset.ink && t.colors.ground === b.dataset.ground;
    b.setAttribute('aria-pressed', String(on));
  }
  for (const [role, value] of [['ink', ink], ['ground', ground]]) {
    const pick = $(role + '-pick');
    const hex = $(role + '-hex');
    pick.value = value;
    if (document.activeElement !== hex) {
      hex.value = value;
      hex.removeAttribute('aria-invalid');
    }
  }
  showContrast(ink, ground);
  for (const b of patterns) b.setAttribute('aria-pressed', String(b.dataset.pattern === t.pattern));
  for (const b of shapeButtons) b.setAttribute('aria-pressed', String(b.dataset.value === t.shape));
  $('density').value = String(t.density);
  $('density-out').textContent = t.density + ' across';
  $('radius').value = String(t.radius);
  $('radius-out').textContent = t.radius + ' px';
  $('muted-note').textContent = 'Muted text is mixed at ' + t.muted + '%';
  hero.update({ pattern: t.pattern, shape: t.shape, density: t.density });
  drawSwatches();
  drawArtThumbs();
  drawStartPreview();
}

// Shows a theme without saving it (a drag in progress, or a refusal undone).
function show(t) {
  if (assTheme.apply({ ...t, muted: undefined })) render();
}

// ---- Saving ----------------------------------------------------------------
let seq = 0;
function commit(next) {
  const candidate = wire(next);
  show(candidate);
  if (!live) {
    saved = candidate;
    setStatus('preview', 'Preview only · not saved');
    return;
  }
  const mine = ++seq;
  setStatus('saving', 'Saving…');
  assTheme.sendWithPromise('ass.setTheme', candidate).then(
    (result) => {
      if (mine !== seq) return;
      saved = wire(result);
      if (assTheme.apply(result)) render();
      setStatus('saved', 'Saved');
    },
    (reason) => {
      if (mine !== seq) return;
      show(saved);
      setStatus('error', 'Not saved: ' + String(reason));
    },
  );
}

const withPatch = (patch) => ({ ...wire(assTheme.current), ...patch });

for (const b of presets) {
  b.addEventListener('click', () => {
    commit(withPatch({
      colors: b.dataset.ink ? { ink: b.dataset.ink, ground: b.dataset.ground } : null,
    }));
  });
}

// ---- Ink and ground ---------------------------------------------------------
function pairWith(role, value) {
  const pair = effective();
  pair[role] = value.toLowerCase();
  return pair;
}

for (const role of ['ink', 'ground']) {
  const pick = $(role + '-pick');
  const hex = $(role + '-hex');

  pick.addEventListener('input', () => {
    const pair = pairWith(role, pick.value);
    hex.value = pair[role];
    if (showContrast(pair.ink, pair.ground)) show(withPatch({ colors: pair }));
  });
  pick.addEventListener('change', () => {
    const pair = pairWith(role, pick.value);
    if (showContrast(pair.ink, pair.ground)) {
      commit(withPatch({ colors: pair }));
    } else {
      // The refused pair stays visible in the fields and the readout only.
      show(saved);
      pick.value = pair[role];
      hex.value = pair[role];
      showContrast(pair.ink, pair.ground);
    }
  });

  const submit = () => {
    let v = hex.value.trim().toLowerCase();
    if (v && v[0] !== '#') v = '#' + v;
    if (!HEX.test(v)) {
      hex.setAttribute('aria-invalid', 'true');
      $('contrast').dataset.ok = 'false';
      $('contrast').textContent = 'Enter six hex digits, like #1a1a1a';
      return;
    }
    hex.removeAttribute('aria-invalid');
    hex.value = v;
    const pair = pairWith(role, v);
    if (showContrast(pair.ink, pair.ground)) commit(withPatch({ colors: pair }));
  };
  hex.addEventListener('change', submit);
  hex.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      hex.value = effective()[role];
      hex.removeAttribute('aria-invalid');
      showContrast(effective().ink, effective().ground);
    }
  });
}

$('swap').addEventListener('click', () => {
  const { ink, ground } = effective();
  commit(withPatch({ colors: { ink: ground, ground: ink } }));
});

// ---- Dots and corners -----------------------------------------------------
for (const b of patterns) {
  b.addEventListener('click', () => commit(withPatch({ pattern: b.dataset.pattern })));
}
for (const b of shapeButtons) {
  b.addEventListener('click', () => commit(withPatch({ shape: b.dataset.value })));
}
for (const [id, key] of [['density', 'density'], ['radius', 'radius']]) {
  const input = $(id);
  input.addEventListener('input', () => show(withPatch({ [key]: Number(input.value) })));
  input.addEventListener('change', () => commit(withPatch({ [key]: Number(input.value) })));
}

$('reset').addEventListener('click', () => {
  if (!live) {
    commit({ ...assTheme.DEFAULT });
    return;
  }
  const mine = ++seq;
  setStatus('saving', 'Resetting…');
  assTheme.sendWithPromise('ass.resetTheme').then(
    (result) => {
      if (mine !== seq) return;
      saved = wire(result);
      if (assTheme.apply(result)) render();
      setStatus('saved', 'Saved');
    },
    (reason) => {
      if (mine !== seq) return;
      setStatus('error', 'Not reset: ' + String(reason));
    },
  );
});

// ---- Start page -------------------------------------------------------------
const DEFAULT_ART = Object.freeze({
  art_style: 'mark',
  art_motion: 'gentle',
  show_clock: false,
  show_shortcuts: true,
});
const checkedArt = (p) => ({
  art_style: ART_STYLES.includes(p && p.art_style) ? p.art_style : DEFAULT_ART.art_style,
  art_motion: p && p.art_motion === 'still' ? 'still' : 'gentle',
  show_clock: p && typeof p.show_clock === 'boolean' ? p.show_clock : DEFAULT_ART.show_clock,
  show_shortcuts:
    p && typeof p.show_shortcuts === 'boolean' ? p.show_shortcuts : DEFAULT_ART.show_shortcuts,
});

let art = { ...DEFAULT_ART };
// The gallery: one button per artwork, a still miniature over its name.
$('arts').replaceChildren(
  ...ART_CATALOG.map(({ id, label }) => {
    const b = document.createElement('button');
    b.className = 'art';
    b.type = 'button';
    b.dataset.art = id;
    b.setAttribute('aria-pressed', 'false');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.textContent = label;
    b.append(canvas, name);
    return b;
  }),
);
const arts = [...document.querySelectorAll('.art')];
const motionButtons = [...$('art-motion').querySelectorAll('button')];

// One still frame each, in the theme in effect. A miniature is drawn again only
// when what it shows changed (ink, dots, its size or the screen's scale), a few
// per animation frame, so opening the page never waits on sixteen drawings.
// With the bridge, the first pass waits for ass.getTheme: the theme cached
// before it may differ, and drawing twice is what made the page stutter open.
let thumbsReady = !live;
let thumbsFrame = 0;
const THUMB_BUDGET_MS = 6;

function thumbKey(b, t, ink) {
  const c = b.querySelector('canvas');
  const art = b.dataset.art;
  return [ink, t.shape, t.pattern, art === 'mark' ? t.density : '',
    c.clientWidth, c.clientHeight, devicePixelRatio].join('|');
}

function drawArtThumbs() {
  if (!thumbsReady || thumbsFrame) return;
  thumbsFrame = requestAnimationFrame(function paint() {
    thumbsFrame = 0;
    const t = assTheme.current;
    const ink = effective().ink;
    const start = performance.now();
    for (const b of arts) {
      const key = thumbKey(b, t, ink);
      if (b._thumb === key) continue;
      if (performance.now() - start > THUMB_BUDGET_MS) {
        thumbsFrame = requestAnimationFrame(paint);
        return;
      }
      renderArt(b.querySelector('canvas'), b.dataset.art, {
        ink,
        pattern: t.pattern,
        shape: t.shape,
        density: t.density,
        alpha: b.dataset.art === 'mark' ? 1 : 0.72,
      });
      b._thumb = key;
    }
  });
}

// The preview runs the chosen style as the start page does, in miniature.
// It restarts only when what it draws changed, so a slider drag for the corner
// radius leaves its motion running.
let stopPreview = () => {};
let previewKey = '';
function drawStartPreview() {
  const style = art.art_style;
  const t = assTheme.current;
  const opts = { motion: art.art_motion, pattern: t.pattern, shape: t.shape, density: t.density };
  const key = JSON.stringify([style, opts, effective().ink]);
  if (key === previewKey) return;
  previewKey = key;
  stopPreview();
  stopPreview = () => {};
  const heroCanvas = $('start-hero');
  const field = $('start-field');
  heroCanvas.hidden = style !== 'mark';
  field.hidden = style === 'mark' || style === 'none';
  if (style === 'mark') stopPreview = startLoop(heroCanvas, 'mark', opts);
  else if (style !== 'none') stopPreview = startLoop(field, style, { ...opts, ...ART_BACKDROP });
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
function showMiniTime() {
  const parts = timeFormat.formatToParts(new Date());
  const part = (type) => (parts.find((p) => p.type === type) || { value: '' }).value;
  $('mini-clock').textContent = part('hour') + ':' + part('minute');
}

function renderArtControls() {
  for (const b of arts) b.setAttribute('aria-pressed', String(b.dataset.art === art.art_style));
  for (const b of motionButtons) {
    b.setAttribute('aria-pressed', String(b.dataset.value === art.art_motion));
  }
  $('show-clock').setAttribute('aria-checked', String(art.show_clock));
  $('show-shortcuts').setAttribute('aria-checked', String(art.show_shortcuts));
  $('mini-clock').hidden = !art.show_clock;
  $('mini-links').hidden = !art.show_shortcuts;
  if (art.show_clock) showMiniTime();
}

function adoptArt(next) {
  const p = checkedArt(next);
  const redraw = p.art_style !== art.art_style || p.art_motion !== art.art_motion;
  art = p;
  renderArtControls();
  if (redraw) drawStartPreview();
}

// What ass.setArtPrefs returns is what is stored, and is what is shown.
let artSeq = 0;
function saveArt(patch) {
  const before = art;
  adoptArt({ ...art, ...patch });
  if (!live) {
    setStatus('preview', 'Preview only · not saved');
    return;
  }
  const mine = ++artSeq;
  setStatus('saving', 'Saving…');
  assTheme.sendWithPromise('ass.setArtPrefs', patch).then(
    (result) => {
      if (mine !== artSeq) return;
      adoptArt(result);
      setStatus('saved', 'Saved');
    },
    (reason) => {
      if (mine !== artSeq) return;
      adoptArt(before);
      setStatus('error', 'Not saved: ' + String(reason));
    },
  );
}

for (const b of arts) b.addEventListener('click', () => saveArt({ art_style: b.dataset.art }));
for (const b of motionButtons) {
  b.addEventListener('click', () => saveArt({ art_motion: b.dataset.value }));
}
$('show-clock').addEventListener('click', () => saveArt({ show_clock: !art.show_clock }));
$('show-shortcuts').addEventListener('click', () => {
  saveArt({ show_shortcuts: !art.show_shortcuts });
});

// ---- Live sync ------------------------------------------------------------
const adopt = (t) => {
  if (!assTheme.apply(t)) return;
  saved = wire(assTheme.current);
  render();
};

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
addEventListener('resize', () => {
  drawSwatches();
  drawArtThumbs();
});
assTheme.addWebUIListener('ass-theme-changed', adopt);
renderArtControls();
render();
assTheme.sendWithPromise('ass.getTheme').then(adopt, () => {}).then(() => {
  thumbsReady = true;
  drawArtThumbs();
});
assTheme.sendWithPromise('ass.getStartPrefs').then(adoptArt, () => {});
