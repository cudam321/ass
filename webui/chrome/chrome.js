// ass browser chrome (`chrome://ass-chrome/`).
//
// Renders the three host geometries of `AssSidebarView` (sidebar, collapsed,
// top) from the live C++ state pushed on `ass-chrome-state`. Every node is
// built with createElement / createElementNS and textContent: the page runs
// under `trusted-types 'none'`.
//
// Opened without `chrome.send` (loopback preview), it renders a local sample
// state instead, selected with ?mode=sidebar|collapsed|top, ?tone=dark|light,
// ?private=1, ?fullscreen=1, ?insecure=1, ?approval=1, ?download=1,
// ?side=right, ?ext=1 and ?open=menu. With the bridge present it never shows
// sample data.
//
// Space create / edit, site controls and tab memory open in the native
// floating popover (`chrome://ass-popover/`, webui/popover/) through
// `ass.chrome.openPopover`; this page only anchors them.

import { fitCanvas, HEIGHT } from '../dot-art.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_SPACES = 12;
const APPROVAL_DEAD_MS = 500;
const TOAST_MS = 1600;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// --------------------------------------------------------------------------
// Icons. Each entry is a list of [tag, attributes] drawn on a 16 px grid.
// --------------------------------------------------------------------------
// The 36 Space icons. Identical list in webui/popover/popover.js and
// webui/cmdk/cmdk.js: [id, label, parts on a 16 px grid].
const SPACE_ICON_LIST = [
  ['circle', 'Circle', [['circle', { cx: 8, cy: 8, r: 5.2 }]]],
  ['briefcase', 'Briefcase', [
    ['rect', { x: 2.5, y: 5.2, width: 11, height: 7.6, rx: 1.5 }],
    ['path', { d: 'M5.8 5.2V3.8a1 1 0 0 1 1-1h2.4a1 1 0 0 1 1 1v1.4' }],
  ]],
  ['sparkle', 'Sparkle', [['path', { d: 'M8 2.4l1.35 3.65L13 7.4l-3.65 1.35L8 12.4l-1.35-3.65L3 7.4l3.65-1.35Z' }]]],
  ['code', 'Code', [['path', { d: 'M5.5 5 2.5 8l3 3M10.5 5l3 3-3 3M9 3.8 7 12.2' }]]],
  ['book', 'Book', [['path', { d: 'M3 3.8h3.8a1.7 1.7 0 0 1 1.2.5v8.2a1.7 1.7 0 0 0-1.2-.5H3zM13 3.8H9.2a1.7 1.7 0 0 0-1.2.5v8.2a1.7 1.7 0 0 1 1.2-.5H13z' }]]],
  ['globe', 'Globe', [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M2.8 8h10.4M8 2.5a8.2 8.2 0 0 1 0 11M8 2.5a8.2 8.2 0 0 0 0 11' }],
  ]],
  ['layers', 'Layers', [
    ['path', { d: 'M8 2.8 13.2 5.8 8 8.8 2.8 5.8 8 2.8Z' }],
    ['path', { d: 'M2.8 8.4 8 11.4l5.2-3M2.8 10.8 8 13.8l5.2-3' }],
  ]],
  ['terminal', 'Terminal', [
    ['rect', { x: 2.4, y: 3.2, width: 11.2, height: 9.6, rx: 1.8 }],
    ['path', { d: 'M5 6.8 7 8.4 5 10M8.2 10h2.8' }],
  ]],
  ['compass', 'Compass', [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['polygon', { points: '10.2,5.8 8.9,8.9 5.8,10.2 7.1,7.1' }],
  ]],
  ['flame', 'Flame', [['path', { d: 'M8 2.4c.5 2.3 3.9 3.7 3.9 7.1a3.9 3.9 0 0 1-7.8 0c0-1.7.9-2.8 1.9-3.6.1 1.3.7 2.1 1.5 2.4C7.1 6.6 7.3 4.3 8 2.4Z' }]]],
  ['star', 'Star', [['path', { d: 'M8 2.6l1.65 3.4 3.75.52-2.72 2.62.66 3.7L8 11.08l-3.34 1.76.66-3.7L2.6 6.52l3.75-.52Z' }]]],
  ['folder', 'Folder', [['path', { d: 'M2.5 4.9a1.1 1.1 0 0 1 1.1-1.1h2.7l1.5 1.6h4.6a1.1 1.1 0 0 1 1.1 1.1v5.6a1.1 1.1 0 0 1-1.1 1.1H3.6a1.1 1.1 0 0 1-1.1-1.1Z' }]]],
  ['home', 'Home', [['path', { d: 'M2.8 7.4 8 3l5.2 4.4v5.2a.9.9 0 0 1-.9.9H9.6V10H6.4v3.5H3.7a.9.9 0 0 1-.9-.9Z' }]]],
  ['heart', 'Heart', [['path', { d: 'M8 13.3C4.6 11.1 2.5 8.9 2.5 6.4a2.9 2.9 0 0 1 5.5-1.3 2.9 2.9 0 0 1 5.5 1.3c0 2.5-2.1 4.7-5.5 6.9Z' }]]],
  ['bolt', 'Bolt', [['path', { d: 'M9 2.5 3.8 9h4l-.8 4.5L12.2 7h-4Z' }]]],
  ['music', 'Music', [
    ['path', { d: 'M6 12V4.2l6.5-1.4v7.8' }],
    ['circle', { cx: 4.6, cy: 12, r: 1.4 }],
    ['circle', { cx: 11.1, cy: 10.6, r: 1.4 }],
  ]],
  ['camera', 'Camera', [
    ['rect', { x: 2.5, y: 4.8, width: 11, height: 8, rx: 1.6 }],
    ['path', { d: 'M6 4.8l.9-1.6h2.2l.9 1.6' }],
    ['circle', { cx: 8, cy: 8.8, r: 2.2 }],
  ]],
  ['pen', 'Pen', [['path', { d: 'M10.6 2.9l2.5 2.5-7.5 7.5-3 .5.5-3ZM9.3 4.2l2.5 2.5' }]]],
  ['shield', 'Shield', [['path', { d: 'M8 2.25 12.75 4v3.85c0 2.75-1.95 4.95-4.75 5.9-2.8-.95-4.75-3.15-4.75-5.9V4L8 2.25Z' }]]],
  ['rocket', 'Rocket', [
    ['path', { d: 'M8 2.4c2 1.6 2.8 3.8 2.6 6.6H5.4C5.2 6.2 6 4 8 2.4Z' }],
    ['path', { d: 'M5.4 9 3.8 11.2h2.1M10.6 9l1.6 2.2h-2.1M7 11.4l1 2.2 1-2.2' }],
    ['circle', { cx: 8, cy: 6.4, r: 1 }],
  ]],
  ['leaf', 'Leaf', [['path', { d: 'M3 13c0-6 3.8-9.6 10-10 .2 6.4-3.6 10-10 10ZM3 13l5.5-5.5' }]]],
  ['sun', 'Sun', [
    ['circle', { cx: 8, cy: 8, r: 2.6 }],
    ['path', { d: 'M8 1.9v1.4M8 12.7v1.4M1.9 8h1.4M12.7 8h1.4M3.7 3.7l1 1M11.3 11.3l1 1M3.7 12.3l1-1M11.3 4.7l1-1' }],
  ]],
  ['moon', 'Moon', [['path', { d: 'M12.8 9.6A5.2 5.2 0 0 1 6.4 3.2a5.2 5.2 0 1 0 6.4 6.4Z' }]]],
  ['cloud', 'Cloud', [['path', { d: 'M4.8 12.2h6.6a2.7 2.7 0 0 0 .3-5.4 3.8 3.8 0 0 0-7.3 1 2.2 2.2 0 0 0 .4 4.4Z' }]]],
  ['coffee', 'Coffee', [['path', { d: 'M3 6h8v3.6a3.2 3.2 0 0 1-3.2 3.2H6.2A3.2 3.2 0 0 1 3 9.6ZM11 7h.9a1.6 1.6 0 0 1 0 3.2H11M5.5 2.6v1.6M8 2.6v1.6' }]]],
  ['cube', 'Cube', [['path', { d: 'M8 2.4l5.2 2.8v5.6L8 13.6l-5.2-2.8V5.2ZM2.8 5.2 8 8l5.2-2.8M8 8v5.6' }]]],
  ['cpu', 'Chip', [
    ['rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.4 }],
    ['rect', { x: 6.4, y: 6.4, width: 3.2, height: 3.2, rx: 0.5 }],
    ['path', { d: 'M6.4 2.2V4M9.6 2.2V4M6.4 12v1.8M9.6 12v1.8M2.2 6.4H4M2.2 9.6H4M12 6.4h1.8M12 9.6h1.8' }],
  ]],
  ['database', 'Database', [
    ['ellipse', { cx: 8, cy: 4.2, rx: 4.8, ry: 1.8 }],
    ['path', { d: 'M3.2 4.2v7.6c0 1 2.15 1.8 4.8 1.8s4.8-.8 4.8-1.8V4.2M3.2 8c0 1 2.15 1.8 4.8 1.8s4.8-.8 4.8-1.8' }],
  ]],
  ['mail', 'Mail', [
    ['rect', { x: 2.4, y: 3.6, width: 11.2, height: 8.8, rx: 1.6 }],
    ['path', { d: 'M2.8 4.6 8 8.6l5.2-4' }],
  ]],
  ['message', 'Message', [['path', { d: 'M3.6 3h8.8a1.2 1.2 0 0 1 1.2 1.2v5.6a1.2 1.2 0 0 1-1.2 1.2H7.2l-2.8 2.2V11h-.8a1.2 1.2 0 0 1-1.2-1.2V4.2A1.2 1.2 0 0 1 3.6 3Z' }]]],
  ['chart', 'Chart', [['path', { d: 'M2.8 13.2h10.4M4.6 13.2V9M8 13.2V4.6M11.4 13.2V7' }]]],
  ['calendar', 'Calendar', [
    ['rect', { x: 2.5, y: 3.6, width: 11, height: 9.8, rx: 1.6 }],
    ['path', { d: 'M2.5 6.8h11M5.6 2.2v2.6M10.4 2.2v2.6' }],
  ]],
  ['clock', 'Clock', [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 5v3.2l2.2 1.4' }],
  ]],
  ['lock', 'Lock', [
    ['rect', { x: 3.5, y: 7.2, width: 9, height: 6.2, rx: 1.4 }],
    ['path', { d: 'M5.5 7.2V5.3a2.5 2.5 0 0 1 5 0v1.9' }],
  ]],
  ['map', 'Map', [['path', { d: 'M2.6 4.2 6 2.8l4 1.4 3.4-1.4v9L10 13.2l-4-1.4-3.4 1.4ZM6 2.8v9M10 4.2v9' }]]],
  ['wand', 'Wand', [['path', { d: 'M3 13l7.4-7.4M9.2 4.4l2.4 2.4M12.4 1.9v1.8M11.5 2.8h1.8M13.6 7.6V9M12.9 8.3h1.4M6.4 2.3v1.4M5.7 3h1.4' }]]],
];
// Spaces saved before the 36-icon set used `spark`.
const SPACE_ICON_ALIASES = { spark: 'sparkle' };

const ICON = {
  close: [['path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }]],
  plus: [['path', { d: 'M8 3.5v9M3.5 8h9' }]],
  pin: [['path', { d: 'M9.6 2.6 13.4 6.4M10.9 3.9 8.2 6.6 5.4 6.9 9.1 10.6l.3-2.8 2.7-2.7M7.2 8.8 3 13' }]],
  unpin: [['path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }]],
  sound: [['path', { d: 'M3 6.5h2.5L9 3.8v8.4L5.5 9.5H3zM11.5 6a3 3 0 0 1 0 4' }]],
  muted: [['path', { d: 'M3 6.5h2.5L9 3.8v8.4L5.5 9.5H3zM11 6.5l3 3M14 6.5l-3 3' }]],
  // Clockwise arrow: a 300-degree arc of r=5 about (8, 8), from -30 degrees
  // round to the top, with a 45-degree open chevron pointing into the gap.
  // The same paths as the three toolbar buttons in index.html, which draw
  // it; kept here so a script-built control uses the identical glyph.
  reload: [
    ['path', { d: 'M12.33 5.5A5 5 0 1 1 8 3' }],
    ['path', { d: 'M7 1.25 8.75 3 7 4.75' }],
  ],
  swap: [['path', { d: 'M4 5.5h8.5M10 3l2.5 2.5L10 8M12 10.5H3.5M6 8l-2.5 2.5L6 13' }]],
  unsplit: [
    ['rect', { x: 2.5, y: 3, width: 4.5, height: 10, rx: 1.2 }],
    ['rect', { x: 9, y: 3, width: 4.5, height: 10, rx: 1.2 }],
  ],
  more: [
    ['circle', { cx: 4, cy: 8, r: 0.95 }],
    ['circle', { cx: 8, cy: 8, r: 0.95 }],
    ['circle', { cx: 12, cy: 8, r: 0.95 }],
  ],
  orbital: [
    ['circle', { class: 'orb-outer', cx: 8, cy: 8, r: 6.4 }],
    ['circle', { class: 'orb-core', cx: 8, cy: 8, r: 1.8 }],
  ],
  check: [['path', { d: 'M3.6 8.4 6.6 11.3 12.4 4.8' }]],
};

function svg(parts, className) {
  const el = document.createElementNS(SVG_NS, 'svg');
  el.setAttribute('viewBox', '0 0 16 16');
  el.setAttribute('aria-hidden', 'true');
  if (className) el.setAttribute('class', className);
  for (const [tag, attrs] of parts) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, String(v));
    el.append(child);
  }
  return el;
}

function spaceIcon(id, className) {
  const key = SPACE_ICON_ALIASES[id] || id;
  const found = SPACE_ICON_LIST.find((i) => i[0] === key) || SPACE_ICON_LIST[0];
  return svg(found[2], className);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, label, title) {
  const b = el('button', className);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  if (title) b.title = title;
  return b;
}

// --------------------------------------------------------------------------
// Turned ass mark: solid fill for 13-16 px canvases. Same construction as
// `dot-art.js` (bowl p=2.5 over two lobes p=2.4, width = 1.18 x height,
// flipped so the cleft sits at the bottom), with a 19% cleft so both lobes
// still read at small sizes.
// --------------------------------------------------------------------------
function traceMark(ctx, cx, cy, scale) {
  const lobeH = 0.4 * HEIGHT;
  const bowl = HEIGHT - lobeH;
  const pt = 2.4;
  const pb = 2.5;
  const depth = 0.19;
  const ratio = (1 - (1 - depth / 0.4) ** pt) ** (1 / pt);
  const c = ratio / (1 + ratio);
  const a = 1 - c;
  const y0 = lobeH - HEIGHT / 2;
  const pw = (v, p) => Math.sign(v) * Math.abs(v) ** (2 / p);
  const steps = 48;
  ctx.beginPath();
  for (let i = 0; i < steps; i += 1) {
    const u = (i / steps) * Math.PI;
    const x = cx + pw(Math.cos(u), pb) * scale;
    const y = cy - (y0 + bowl * pw(Math.sin(u), pb)) * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  const end = Math.acos(-((c / a) ** (pt / 2)));
  const lobe = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = (i / steps) * end;
    lobe.push([c + a * pw(Math.cos(u), pt), y0 - lobeH * pw(Math.sin(u), pt)]);
  }
  for (const [x, y] of lobe) ctx.lineTo(cx - x * scale, cy - y * scale);
  for (let i = steps - 1; i > 0; i -= 1) ctx.lineTo(cx + lobe[i][0] * scale, cy - lobe[i][1] * scale);
  ctx.closePath();
  ctx.fill();
}

function paintMark(canvas) {
  if (!canvas.isConnected || !canvas.clientWidth) return;
  const [ctx, w, h] = fitCanvas(canvas);
  ctx.fillStyle = getComputedStyle(canvas).color;
  traceMark(ctx, w / 2, h / 2, Math.min(w, h) * 0.46);
}

function paintAllMarks() {
  for (const c of $$('canvas.ass-mark')) paintMark(c);
}

function makeMark() {
  const c = el('canvas', 'ass-mark');
  c.setAttribute('aria-hidden', 'true');
  return c;
}

// --------------------------------------------------------------------------
// Bridge
// --------------------------------------------------------------------------
const hasBridge = typeof chrome !== 'undefined' && typeof chrome.send === 'function';

function send(method, payload) {
  if (hasBridge) {
    chrome.send(method, payload === undefined ? [] : [payload]);
  } else {
    preview.handle(method, payload);
  }
}

// --------------------------------------------------------------------------
// State
// --------------------------------------------------------------------------
const EMPTY_STATE = {
  chromeMode: 'sidebar',
  isPrivate: false,
  isFullscreen: false,
  ramInspector: true,
  totalRamMb: 0,
  recentDownload: null,
  canGoBack: false,
  canGoForward: false,
  isLoading: false,
  isInsecure: false,
  addressDisplay: '',
  addressEdit: '',
  activeAssHost: '',
  spaces: [{ id: 'personal', name: 'Personal', icon: 'circle', profileLabel: 'Personal', themeId: 'inherit' }],
  activeSpaceId: 'personal',
  shieldLevel: 'standard',
  tabs: [],
  pendingApproval: null,
  sidebarSide: 'left',
  pinnedExtensions: [],
};

const PRIVATE_ID = 'private';
// The one pane a private window draws in place of the Space carousel.
const PRIVATE_PANE = { id: PRIVATE_ID, name: 'Private', icon: 'circle' };

let state = EMPTY_STATE;
let lastJson = '';
let pendingState = null;

function normalize(raw) {
  const s = { ...EMPTY_STATE, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!['sidebar', 'collapsed', 'top'].includes(s.chromeMode)) s.chromeMode = 'sidebar';
  s.spaces = (Array.isArray(s.spaces) ? s.spaces : [])
    .filter((x) => x && typeof x.id === 'string' && x.id)
    .map((x) => ({ ...x, name: typeof x.name === 'string' && x.name ? x.name : x.id }));
  s.isPrivate = s.isPrivate === true;
  if (s.isPrivate) {
    // A private window has no Spaces: one ephemeral list, never `Personal`.
    s.spaces = [];
    s.activeSpaceId = PRIVATE_ID;
  } else {
    if (!s.spaces.length) s.spaces = EMPTY_STATE.spaces;
    if (!s.spaces.some((x) => x.id === s.activeSpaceId)) s.activeSpaceId = s.spaces[0].id;
  }
  s.tabs = Array.isArray(s.tabs) ? s.tabs.filter((t) => t && Number.isInteger(t.index)) : [];
  if (!['standard', 'strict', 'off'].includes(s.shieldLevel)) s.shieldLevel = 'standard';
  s.ramInspector = s.ramInspector !== false;
  s.totalRamMb = Number.isFinite(s.totalRamMb) && s.totalRamMb > 0 ? Math.round(s.totalRamMb) : 0;
  const dl = s.recentDownload;
  s.recentDownload = dl && typeof dl === 'object' && Number.isInteger(dl.id) && dl.id >= 0 ? dl : null;
  s.sidebarSide = s.sidebarSide === 'right' ? 'right' : 'left';
  // C++ sends [] today; an item is assumed to carry { id, name, icon }.
  s.pinnedExtensions = (Array.isArray(s.pinnedExtensions) ? s.pinnedExtensions : [])
    .filter((x) => x && typeof x.id === 'string' && x.id)
    .map((x) => ({ ...x, name: typeof x.name === 'string' && x.name ? x.name : x.id }));
  return s;
}

// A Space chosen here is shown at once; a push sent before C++ took the
// choice would still carry the old one and snap the track back. For a short
// while such a push keeps the chosen Space; then the last push wins.
const PENDING_SPACE_MS = 700;
let pendingSpace = null;
let lastPushed = null;

function holdPendingSpace(next) {
  if (!pendingSpace) return next;
  if (next.activeSpaceId === pendingSpace.id || !next.spaces.some((x) => x.id === pendingSpace.id)) {
    clearTimeout(pendingSpace.timer);
    pendingSpace = null;
    return next;
  }
  return { ...next, activeSpaceId: pendingSpace.id };
}

function receiveState(raw) {
  const json = JSON.stringify(raw);
  if (json === lastJson) return;
  lastJson = json;
  lastPushed = normalize(raw);
  const next = holdPendingSpace(lastPushed);
  if (drag) {
    pendingState = next;
    return;
  }
  render(next);
}

const tabsOfSpace = (s, id) => s.tabs.filter((t) => !t.pinned && t.spaceId === id);
// The shared empty Start canvas is a C++ placeholder, not a tab a person
// opened: the sidebar list, the empty state and the RAM pill leave it out.
const realTabs = (s) => s.tabs.filter((t) => !t.isBlankStart && !t.dormant);
const realTabsOfSpace = (s, id) => tabsOfSpace(s, id).filter((t) => !t.isBlankStart);
const pinnedTabs = (s) => s.tabs.filter((t) => t.pinned);
const spaceById = (id) => state.spaces.find((x) => x.id === id);
// What the carousel draws: the Spaces, or the single private list.
const paneSpaces = (s) => (s.isPrivate ? [PRIVATE_PANE] : s.spaces);

// --------------------------------------------------------------------------
// Render
// --------------------------------------------------------------------------
const body = document.body;
const carousel = $('.spaces-carousel');
const track = $('.spaces-track');
const pinnedGrid = $('.pinned-grid');
const spaceStrip = $('.space-strip-icons');
const spaceDots = $('.space-dots');
const topTabs = $('.top-tabs');
const topPinned = $('.top-pinned');
const mediaDock = $('.media-dock');
const approvalCard = $('.approval-card');
const downloadChip = $('.download-chip');
const ramPill = $('[data-ram-pill]');
const toastEl = $('.chrome-toast');

// The compact sidebar's floating hover card loads this page with ?overlay=1.
if (new URLSearchParams(location.search).get('overlay') === '1') body.dataset.compactOverlay = 'true';

// Endless animations (spinning glyphs, the equalizer, loading pulses) pause
// while the page is not shown, so an idle window costs no frames.
function syncDocHidden() {
  document.documentElement.dataset.docHidden = String(document.hidden);
}
document.addEventListener('visibilitychange', syncDocHidden);
syncDocHidden();

function render(next) {
  const prev = state;
  state = next;

  body.dataset.mode = state.chromeMode;
  body.dataset.private = String(Boolean(state.isPrivate));
  body.dataset.fullscreen = state.isFullscreen ? 'true' : 'false';
  body.dataset.agent = state.tabs.some((t) => t.isAgent) ? 'working' : 'idle';
  document.documentElement.dataset.sidebarSide = state.sidebarSide;
  // A tab menu acts on a tab index: any change in the strip's shape voids it.
  if (menu && (state.chromeMode !== 'sidebar' || (menu.shape !== null && stripShape(state) !== menu.shape))) {
    closeMenu(false);
  }

  renderNav();
  renderAddress(prev);
  renderExtensions();
  renderPinned();
  renderCarousel();
  const slideSpace = prev !== EMPTY_STATE && prev.chromeMode === state.chromeMode
    && prev.isPrivate === state.isPrivate && prev.activeSpaceId !== state.activeSpaceId;
  renderSpaceSwitchers(slideSpace);
  renderTopStrip();
  renderMedia();
  renderApproval();
  renderDownload();
  renderRam();
  guardApprovalPosition();

  const addBtn = $('[data-space-new]');
  addBtn.disabled = state.spaces.length >= MAX_SPACES;
  addBtn.title = addBtn.disabled ? 'Up to 12 Spaces' : 'New Space';

  for (const b of $$('[data-open-page]')) {
    if (b.dataset.openPage === state.activeAssHost) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }

  // Slide only when the Space changed within one layout; otherwise jump.
  // A swipe in progress keeps its own position: it settles on its own.
  const slide = prev !== EMPTY_STATE && prev.chromeMode === state.chromeMode
    && prev.isPrivate === state.isPrivate && prev.activeSpaceId !== state.activeSpaceId;
  carousel.classList.toggle('is-single', paneSpaces(state).length <= 1);
  if (wheelSwipe.phase !== 'swiping' && !nativeSwipe.active && (!spaceSpring.raf || slide)) {
    alignCarousel(slide);
  }
  rendered = true;
  requestAnimationFrame(paintAllMarks);
}

// Rows made after the first render play `tab-enter`; the first paint does not.
let rendered = false;

// ---- Pinned extensions row (hidden while there are none) ------------------
const extBar = $('.side-ext-bar');
const extItems = $('.side-ext-items');

function renderExtensions() {
  const list = state.pinnedExtensions;
  extBar.hidden = list.length === 0;
  syncList(extItems, list, createExtButton, (b, ext) => {
    b.setAttribute('aria-label', ext.name);
    b.title = ext.name;
    const icon = typeof ext.icon === 'string' && ext.icon.startsWith('data:image/') ? ext.icon : '';
    const cur = b.firstElementChild;
    if (icon) {
      if (cur && cur.tagName === 'IMG') {
        if (cur.getAttribute('src') !== icon) cur.src = icon;
      } else {
        const img = el('img', 'favicon');
        img.alt = '';
        img.draggable = false;
        img.src = icon;
        b.replaceChildren(img);
      }
    } else {
      const letter = (ext.name.match(/[\p{L}\p{N}]/u) || ['·'])[0].toUpperCase();
      if (cur && cur.classList.contains('monogram')) cur.textContent = letter;
      else b.replaceChildren(el('span', 'monogram', letter));
    }
  });
}

// No per-extension action exists in C++ yet: a pinned item opens the manager.
function createExtButton() {
  const b = button('side-ext-btn');
  b.addEventListener('click', () => send('ass.chrome.openExtensions'));
  return b;
}

function renderNav() {
  for (const b of $$('[data-nav="back"]')) b.disabled = !state.canGoBack;
  for (const b of $$('[data-nav="forward"]')) b.disabled = !state.canGoForward;
  for (const b of $$('[data-nav="reload"]')) {
    b.classList.toggle('is-loading', Boolean(state.isLoading));
    b.setAttribute('aria-label', state.isLoading ? 'Stop' : 'Reload');
    b.title = state.isLoading ? 'Stop loading (Esc)' : 'Reload (⌘R)';
  }
}

// Address field: at rest the display form; on focus the full URL, selected.
let editingInput = null;

function renderAddress(prev) {
  const tabChanged = prev.addressEdit !== state.addressEdit;
  for (const addr of $$('[data-addr]')) {
    addr.dataset.insecure = String(Boolean(state.isInsecure));
    addr.dataset.empty = String(!state.addressEdit);
    const mark = $('canvas.ass-mark', addr);
    mark.classList.toggle('is-loading', Boolean(state.isLoading));
    const input = $('[data-addr-input]', addr);
    if (input !== editingInput) {
      input.value = state.addressDisplay || '';
    } else if (tabChanged) {
      input.value = state.addressEdit || '';
      input.select();
    }
  }
  for (const b of $$('.top-addr .site-ctl-btn, .hbar .site-ctl-btn')) {
    b.title = state.isInsecure ? 'Not secure · Site settings' : 'Site settings';
  }
}

function focusAddress() {
  const scope = state.chromeMode === 'top' ? '.top-chrome' : state.chromeMode === 'collapsed' ? '.hbar' : '.sidebar';
  const input = $(`${scope} [data-addr-input]`);
  if (!input) return;
  input.focus();
  input.select();
}

for (const input of $$('[data-addr-input]')) {
  input.addEventListener('focus', () => {
    editingInput = input;
    input.value = state.addressEdit || '';
    requestAnimationFrame(() => {
      if (document.activeElement === input) input.select();
    });
  });
  input.addEventListener('blur', () => {
    if (editingInput === input) editingInput = null;
    input.value = state.addressDisplay || '';
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const value = input.value.trim();
      if (value) send('ass.chrome.navigate', { input: value });
      input.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (input.value !== (state.addressEdit || '')) {
        input.value = state.addressEdit || '';
        input.select();
      } else {
        input.blur();
      }
    }
  });
}

// A click on the pill opens the floating command bar, as Cmd+L does. The
// inline field stays for Shift+click, the keyboard (Tab, Cmd+L focus push)
// and the bridge-less preview. Buttons inside the pill keep their own action.
function opensCommandBar(e, input) {
  return hasBridge && e.button === 0 && !e.shiftKey && document.activeElement !== input
    && !(e.target.closest && e.target.closest('button'));
}

for (const addr of $$('[data-addr]')) {
  const input = $('[data-addr-input]', addr);
  addr.addEventListener('mousedown', (e) => {
    if (opensCommandBar(e, input)) e.preventDefault();
  });
  addr.addEventListener('click', (e) => {
    if (!opensCommandBar(e, input)) return;
    e.preventDefault();
    send('ass.chrome.openCommandBar', { mode: 'navigate', prefillUrl: true });
  });
}
if (hasBridge) document.documentElement.dataset.cmdbar = 'true';

function openNewTabBar() {
  send('ass.chrome.openCommandBar', { mode: 'new_tab', prefillUrl: false });
}

// The site's icon, best first: the 2x bitmap C++ encodes, then Chromium's
// favicon service at 32 px. A source that failed to load is not tried again
// for that holder; `fallback` draws what shows instead.
const failedIcons = new Set();

function faviconSrc(tab) {
  const candidates = [
    typeof tab.favicon === 'string' && tab.favicon.startsWith('data:image/') ? tab.favicon : '',
    typeof tab.favicon2 === 'string' && tab.favicon2.startsWith('chrome://favicon2/') ? tab.favicon2 : '',
  ];
  return candidates.find((src) => src && !failedIcons.has(src)) || '';
}

function syncIcon(holder, tab, fallback = syncMark) {
  const src = faviconSrc(tab);
  const cur = holder.firstElementChild;
  if (!src) {
    fallback(holder, tab);
    return;
  }
  if (cur && cur.tagName === 'IMG') {
    if (cur.getAttribute('src') !== src) cur.src = src;
    holder._fallback = fallback;
    holder._tab = tab;
    return;
  }
  const img = el('img', 'favicon');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  holder._fallback = fallback;
  holder._tab = tab;
  img.addEventListener('error', () => {
    const bad = img.getAttribute('src');
    if (bad) failedIcons.add(bad);
    if (img.parentNode !== holder) return;
    // Try the next source, or the holder's fallback.
    img.remove();
    syncIcon(holder, holder._tab, holder._fallback);
  });
  img.src = src;
  holder.replaceChildren(img);
}

function syncMark(holder) {
  const cur = holder.firstElementChild;
  if (!cur || cur.tagName !== 'CANVAS') {
    const mark = makeMark();
    holder.replaceChildren(mark);
    requestAnimationFrame(() => paintMark(mark));
  }
}

// Reuses children by position; each node carries its current data in `_d`,
// read at event time so a click never acts on a stale tab index.
function syncList(container, items, create, update, selector) {
  const nodes = selector ? $$(selector, container) : [...container.children];
  for (let i = 0; i < items.length; i += 1) {
    let node = nodes[i];
    if (!node) {
      node = create();
      container.append(node);
    }
    node._d = items[i];
    update(node, items[i], i);
  }
  for (let i = items.length; i < nodes.length; i += 1) nodes[i].remove();
}

// ---- Pinned tabs (sidebar grid + top strip) ------------------------------
wirePinDrag(pinnedGrid);

function renderPinned() {
  const pins = pinnedTabs(state);
  pinnedGrid.hidden = pins.length === 0;
  syncList(pinnedGrid, pins, createPinTile, updatePinTile);
  syncList(topPinned, pins, createTopPin, updateTopPin);
  // Rows of four; the last row's tiles share its whole width (1 to 4 across).
  const tiles = $$('.pin-tile', pinnedGrid);
  const lastRow = tiles.length - (tiles.length % 4 || 4);
  tiles.forEach((tile, i) => {
    tile.dataset.rowCols = String(i < lastRow ? 4 : tiles.length - lastRow);
  });
}

function activatePinOrTab(tab) {
  if (!tab) return;
  if (tab.pinId && (tab.dormant || tab.index < 0)) {
    send('ass.chrome.activatePin', { id: tab.pinId });
  } else if (tab.index >= 0) {
    send('ass.chrome.activateTab', { index: tab.index });
  }
}

function unpinPinOrTab(tab) {
  if (!tab) return;
  if (tab.pinId) send('ass.chrome.unpinPin', { id: tab.pinId, index: tab.index });
  else if (tab.index >= 0) send('ass.chrome.togglePin', { index: tab.index });
}

function unloadPinOrTab(tab) {
  if (!tab || tab.dormant || tab.index < 0) return;
  if (tab.pinId) send('ass.chrome.unloadPin', { id: tab.pinId, index: tab.index });
  else send('ass.chrome.closeTab', { index: tab.index });
}

function createPinTile() {
  const tile = button('pin-tile');
  tile.setAttribute('role', 'tab');
  tile.draggable = true;
  const ico = el('span', 'tab-ico');
  const unpin = el('span', 'pin-unpin');
  unpin.setAttribute('role', 'button');
  unpin.setAttribute('aria-label', 'Unpin tab');
  unpin.title = 'Unpin';
  unpin.append(svg(ICON.unpin));
  unpin.addEventListener('click', (e) => {
    e.stopPropagation();
    unpinPinOrTab(tile._d);
  });
  tile.append(ico, unpin);
  tile.addEventListener('click', () => activatePinOrTab(tile._d));
  tile.addEventListener('auxclick', (e) => {
    if (e.button === 1) unloadPinOrTab(tile._d);
  });
  tile.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });
  return tile;
}

function updatePinTile(tile, tab) {
  tile.classList.toggle('active', Boolean(tab.active));
  tile.classList.toggle('is-dormant', Boolean(tab.dormant));
  tile.setAttribute('aria-selected', String(Boolean(tab.active)));
  tile.setAttribute('aria-label', tab.title || 'Pinned tab');
  tile.title = tab.title || '';
  syncPinIcon(tile.firstElementChild, tab);
}

function syncPinIcon(holder, tab) {
  syncIcon(holder, tab, syncMonogram);
}

function syncMonogram(holder, tab) {
  const letter = monogramLetter(tab);
  const cur = holder.firstElementChild;
  if (cur && cur.classList.contains('monogram')) {
    if (cur.textContent !== letter) cur.textContent = letter;
  } else {
    holder.replaceChildren(el('span', 'monogram', letter));
  }
}

function monogramLetter(tab) {
  const src = (tab.host || tab.title || '').replace(/^www\./, '').trim();
  return (src.match(/[\p{L}\p{N}]/u) || ['·'])[0].toUpperCase();
}

function createTopPin() {
  const b = button('top-pin-btn');
  b.setAttribute('role', 'tab');
  b.append(el('span', 'tab-ico'));
  b.addEventListener('click', () => activatePinOrTab(b._d));
  b.addEventListener('auxclick', (e) => {
    if (e.button === 1) unloadPinOrTab(b._d);
  });
  b.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });
  return b;
}

function updateTopPin(b, tab) {
  b.classList.toggle('active', Boolean(tab.active));
  b.classList.toggle('is-dormant', Boolean(tab.dormant));
  b.setAttribute('aria-selected', String(Boolean(tab.active)));
  b.setAttribute('aria-label', tab.title || 'Pinned tab');
  b.title = tab.title || '';
  syncPinIcon(b.firstElementChild, tab);
}

// ---- Spaces carousel ------------------------------------------------------
function renderCarousel() {
  syncList(track, paneSpaces(state), createPane, updatePane);
}

function createPane() {
  const pane = el('section', 'space-pane');

  const head = el('div', 'space-head');
  const id = el('div', 'space-head-id');
  const icoHolder = el('span', 'space-head-ico-holder');
  const name = el('span', 'space-head-name');
  id.append(icoHolder, name);
  const edit = button('space-edit-btn', 'Edit Space', 'Edit Space');
  edit.setAttribute('aria-haspopup', 'dialog');
  edit.setAttribute('aria-expanded', 'false');
  edit.append(svg(ICON.more));
  edit.addEventListener('click', (e) => {
    e.stopPropagation();
    openPopover('space-edit', pane._d.id, edit);
  });
  head.append(id, edit);

  // Hairline between the Space header and its tabs. Clear sits on its right
  // end and shows on hover. It closes the active Space's unpinned tabs except
  // the current one (C++ acts on the active Space only, so only there).
  const rule = el('div', 'space-rule');
  const clear = button('archive-btn', 'Clear tabs in this Space', 'Close other tabs in this Space');
  clear.textContent = 'Clear';
  clear.addEventListener('click', () => {
    if (pane._d.id !== state.activeSpaceId) return;
    send('ass.chrome.clearSpaceTabs');
  });
  rule.append(clear);

  const scroll = el('div', 'tabs-scroll');
  const list = el('div', 'tab-list');
  list.setAttribute('role', 'tablist');
  const newRow = button('new-tab-row');
  newRow.append(svg(ICON.plus), el('span', '', 'New tab'), el('kbd', '', '⌘T'));
  newRow.addEventListener('click', () => {
    const id = pane._d.id;
    if (id !== state.activeSpaceId) {
      // Selecting an empty Space already opens its first tab in C++.
      const empty = tabsOfSpace(state, id).length === 0;
      requestSpace(id, false);
      if (empty) return;
    }
    openNewTabBar();
  });
  scroll.append(list, newRow);
  wireTabDrag(list, 'y');
  wirePaneDropTarget(pane);

  pane.append(head, rule, scroll);
  return pane;
}

function updatePane(pane, space) {
  pane.setAttribute('aria-label', state.isPrivate ? 'Private tabs' : `${space.name} Space`);
  pane.dataset.spaceId = space.id;
  const holder = $('.space-head-ico-holder', pane);
  if (holder.dataset.icon !== space.icon) {
    holder.dataset.icon = space.icon;
    holder.replaceChildren(spaceIcon(space.icon, 'space-head-ico'));
  }
  $('.space-head-name', pane).textContent = space.name;
  const edit = $('.space-edit-btn', pane);
  edit.setAttribute('aria-label', `Edit ${space.name} Space`);
  const tabs = realTabsOfSpace(state, space.id);
  $('.archive-btn', pane).hidden = state.isPrivate || tabs.length <= 1 || space.id !== state.activeSpaceId;
  const list = $('.tab-list', pane);
  list.setAttribute('aria-label', state.isPrivate ? 'Private tabs' : `${space.name} tabs`);
  syncEntries(list, listEntries(tabs));
}

// ---- Tab list entries: single rows and split pairs -------------------------
// Two tabs of one split that both show in this list draw as one capsule,
// left pane first. A split whose partner is filtered out (pinned, another
// Space, the blank Start canvas) draws as a plain row.
function listEntries(tabs) {
  const bySplit = new Map();
  for (const t of tabs) {
    if (typeof t.splitId === 'string' && t.splitId) {
      if (!bySplit.has(t.splitId)) bySplit.set(t.splitId, []);
      bySplit.get(t.splitId).push(t);
    }
  }
  const out = [];
  const done = new Set();
  for (const t of tabs) {
    const group = t.splitId ? bySplit.get(t.splitId) : null;
    if (group && group.length === 2) {
      if (done.has(t.splitId)) continue;
      done.add(t.splitId);
      const [a, b] = [...group].sort((x, y) => (x.splitIndex || 0) - (y.splitIndex || 0) || x.index - y.index);
      out.push({ kind: 'pair', a, b });
    } else {
      out.push({ kind: 'tab', tab: t });
    }
  }
  return out;
}

// Reuses a node only when it is of the entry's kind; the drop line, while it
// is in the list, is not an entry.
function syncEntries(list, entries) {
  const nodes = [...list.children].filter((n) => n.matches('.tab-row, .split-pair'));
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const want = entry.kind === 'pair' ? 'split-pair' : 'tab-row';
    let node = nodes[i];
    if (!node || !node.classList.contains(want)) {
      const fresh = entry.kind === 'pair' ? createSplitPair() : createTabRow();
      if (node) node.replaceWith(fresh);
      else list.append(fresh);
      nodes[i] = fresh;
      node = fresh;
    }
    if (entry.kind === 'pair') {
      node._d = entry.a;
      node._last = entry.b;
      updateSplitPair(node, entry.a, entry.b);
    } else {
      node._d = entry.tab;
      node._last = null;
      updateTabRow(node, entry.tab);
    }
  }
  for (let i = entries.length; i < nodes.length; i += 1) nodes[i].remove();
}

function createSplitPair() {
  const pair = el('div', 'split-pair');
  pair.setAttribute('role', 'presentation');
  const swap = button('split-swap', 'Swap split panes', 'Swap panes');
  swap.tabIndex = -1;
  swap.append(svg(ICON.swap));
  swap.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.swapSplit', { index: pair._d.index });
  });
  pair.append(createSplitHalf(), createSplitHalf(), swap);
  return pair;
}

function createSplitHalf() {
  const half = el('div', 'split-half');
  half.setAttribute('role', 'tab');
  half.tabIndex = 0;
  half.draggable = true;
  const ico = el('span', 'tab-ico');
  const title = el('span', 'tab-title');
  const actions = el('span', 'split-actions');
  const unsplit = button('tab-act', 'Unsplit tab', 'Unsplit');
  unsplit.append(svg(ICON.unsplit));
  unsplit.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.unsplitTab', { index: half._d.index });
  });
  const close = button('tab-act', 'Close tab', 'Close tab (⌘W)');
  close.append(svg(ICON.close));
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.closeTab', { index: half._d.index });
  });
  for (const b of [unsplit, close]) b.tabIndex = -1;
  actions.append(unsplit, close);
  half.append(ico, title, actions);
  wireTabActivation(half);
  return half;
}

function updateSplitPair(pair, a, b) {
  const [left, right] = $$('.split-half', pair);
  pair.classList.toggle('has-active', Boolean(a.active || b.active));
  for (const [half, tab] of [[left, a], [right, b]]) {
    half._d = tab;
    half.classList.toggle('active', Boolean(tab.active));
    half.classList.toggle('loading', Boolean(tab.isLoading));
    half.setAttribute('aria-selected', String(Boolean(tab.active)));
    const text = tab.title || 'New tab';
    half.title = text;
    syncIcon(half.firstElementChild, tab);
    const title = $('.tab-title', half);
    if (title.textContent !== text) title.textContent = text;
  }
}

function createTabRow() {
  const row = el('div', 'tab-row');
  row.setAttribute('role', 'tab');
  row.tabIndex = 0;
  row.draggable = true;
  if (rendered) {
    row.classList.add('is-entering');
    row.addEventListener('animationend', () => row.classList.remove('is-entering'), { once: true });
  }

  const ico = el('span', 'tab-ico');
  const audio = button('tab-audio');
  audio.append(svg(ICON.sound, 'ico-sound'), svg(ICON.muted, 'ico-muted'));
  audio.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.toggleMuteTab', { index: row._d.index });
  });
  const main = el('span', 'tab-main');
  const title = el('span', 'tab-title');
  const sleep = el('span', 'sleep-dot');
  sleep.setAttribute('aria-hidden', 'true');
  main.append(title, sleep);
  const pill = createAgentPill(row);

  const actions = el('span', 'tab-actions');
  const pin = button('tab-act', 'Pin tab', 'Pin tab');
  pin.append(svg(ICON.pin));
  pin.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.togglePin', { index: row._d.index });
  });
  const close = button('tab-act', 'Close tab', 'Close tab (⌘W)');
  close.append(svg(ICON.close));
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.closeTab', { index: row._d.index });
  });
  actions.append(pin, close);
  for (const b of [audio, pin, close]) b.tabIndex = -1;

  row.append(ico, audio, main, pill, actions);
  wireTabActivation(row);
  return row;
}

// Agent tab: always-visible pill. At rest "Agent"; on hover or focus it
// reads "Take over" and one click hands the tab back. Fixed width, so the
// label swap never moves the title.
function createAgentPill(owner) {
  const pill = button('agent-pill');
  const rest = el('span', 'agent-pill-rest');
  rest.append(svg(ICON.orbital, 'orbital-glyph'), el('span', '', 'Agent'));
  pill.append(rest, el('span', 'agent-pill-act', 'Take over'));
  pill.addEventListener('click', (e) => {
    e.stopPropagation();
    if (Number.isInteger(owner._d.agentTabId)) send('ass.chrome.takeOverTab', { tabId: owner._d.agentTabId });
  });
  return pill;
}

function updateAgentPill(pill, tab) {
  pill.hidden = !tab.isAgent;
  const canTake = Number.isInteger(tab.agentTabId);
  pill.disabled = !canTake;
  pill.setAttribute('aria-label', canTake ? 'Take over from agent' : 'Agent is using this tab');
  pill.title = canTake ? 'Take over from agent' : 'Agent is using this tab';
}

function updateTabRow(row, tab) {
  row.classList.toggle('active', Boolean(tab.active));
  row.classList.toggle('loading', Boolean(tab.isLoading));
  row.classList.toggle('is-agent', Boolean(tab.isAgent));
  const sleeping = Boolean(tab.isDiscarded) && !tab.active;
  row.classList.toggle('sleeping', sleeping);
  row.setAttribute('aria-selected', String(Boolean(tab.active)));
  row.title = sleeping ? `${tab.title || 'New tab'} — sleeping, click to wake` : tab.title || 'New tab';
  syncIcon(row.firstElementChild, tab);
  const title = $('.tab-title', row);
  if (title.textContent !== (tab.title || 'New tab')) title.textContent = tab.title || 'New tab';
  $('.sleep-dot', row).hidden = !sleeping;
  updateAgentPill($('.agent-pill', row), tab);
  syncAudio($('.tab-audio', row), tab);
}

function syncAudio(btn, tab) {
  const show = Boolean(tab.isAudible || tab.isMuted);
  btn.hidden = !show;
  if (!show) return;
  btn.dataset.muted = String(Boolean(tab.isMuted));
  btn.setAttribute('aria-label', tab.isMuted ? 'Unmute tab' : 'Mute tab');
  btn.title = tab.isMuted ? 'Unmute tab' : 'Mute tab';
}

function wireTabActivation(node) {
  node.addEventListener('click', () => send('ass.chrome.activateTab', { index: node._d.index }));
  node.addEventListener('keydown', (e) => {
    if (e.target !== node) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      send('ass.chrome.activateTab', { index: node._d.index });
    }
  });
  node.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });
  node.addEventListener('auxclick', (e) => {
    if (e.button === 1) send('ass.chrome.closeTab', { index: node._d.index });
  });
}

// ---- Drag to reorder (sidebar lists: y axis, top strip: x axis) -----------
let drag = null;
let clearDraggingTimer = 0;
const dropLine = el('div', 'drop-line');

// Shape of the tab strip (count, pinned, identity and Space per item). A drop
// is sent only if this is unchanged since dragstart; titles may tick meanwhile.
function stripShape(s) {
  return s.tabs.map((t) => `${t.pinned ? 1 : 0}:${t.index}:${t.pinId || ''}:${t.spaceId}`).join(',');
}

function startDrag(e, item, list) {
  clearTimeout(clearDraggingTimer);
  clearDraggingTimer = 0;
  drag = {
    from: item._d.index,
    pinId: item._d.pinId || '',
    pinned: Boolean(item._d.pinned),
    dormant: Boolean(item._d.dormant),
    spaceId: item._d.spaceId,
    shape: stripShape(state),
    list,
    item,
  };
  item.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('application/x-ass-tab', item._d.pinId || String(item._d.index));
  // A URL lets the drag reach the web contents' edge drop zones, where
  // Chromium's split drop target takes it; C++ knows which tab it is from
  // setDraggingTab, so the drop moves that tab instead of opening the URL.
  const url = item._d.url || '';
  e.dataTransfer.setData('text/uri-list', /^(https?|file|ass):/i.test(url) ? url : 'ass://start');
  if (item._d.index >= 0) {
    send('ass.chrome.setDraggingTab', { index: item._d.index });
  }
  // Reveal the drop zones a frame later: a layout change inside dragstart
  // can cancel the drag in Chromium.
  const started = drag;
  requestAnimationFrame(() => {
    if (drag === started) body.dataset.drag = drag.pinned ? 'pinned' : 'tab';
  });
  closeMenu(false);
}

// A drop onto a Space or the pin zone acts while the dragged item still
// holds its same Space and pin state (a Space opened mid-drag can add a tab).
function dragIsLive() {
  if (!drag) return false;
  const live = pendingState || state;
  const t = drag.pinId
    ? live.tabs.find((x) => x.pinId === drag.pinId)
    : live.tabs.find((x) => x.index === drag.from);
  return Boolean(t) && Boolean(t.pinned) === drag.pinned && t.spaceId === drag.spaceId;
}

// Highlights a drop target while the pointer is over it; any child counts.
function wireDropTarget(node, accepts, onDrop) {
  node.addEventListener('dragover', (e) => {
    if (!drag || !accepts()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    node.classList.add('is-drop-target');
  });
  node.addEventListener('dragleave', (e) => {
    if (!node.contains(e.relatedTarget)) node.classList.remove('is-drop-target');
  });
  node.addEventListener('drop', (e) => {
    if (!drag || !accepts()) return;
    e.preventDefault();
    e.stopPropagation();
    const live = dragIsLive();
    const d = drag;
    endDrag();
    if (live) onDrop(d);
  });
}

// Unpinned tab onto the drop zone or the pinned grid: pin it.
for (const node of [$('.pin-drop'), pinnedGrid]) {
  wireDropTarget(node, () => !drag.pinned, (d) => {
    send('ass.chrome.setTabPinned', { index: d.from, pinned: true });
    toast('Tab pinned');
  });
}

// A Space's tab area takes a pinned tile (unpin it here) or a tab from
// another Space (move it here). Pinned tiles show in every Space but belong
// to one: a tile from another Space is unpinned into this one (C++ unpins
// and re-homes in one call).
function wirePaneDropTarget(pane) {
  wireDropTarget(pane, () => Boolean(pane._d) && (drag.pinned || drag.spaceId !== pane._d.id), (d) => {
    if (d.pinned && d.spaceId === pane._d.id && d.from >= 0) {
      send('ass.chrome.setTabPinned', { id: d.pinId || '', index: d.from, pinned: false });
      toast('Tab unpinned');
      return;
    }
    const payload = { index: d.from, spaceId: pane._d.id };
    if (d.pinId) payload.pinId = d.pinId;
    send('ass.chrome.moveTabToSpace', payload);
    toast(d.pinned && d.spaceId === pane._d.id ? 'Tab unpinned' : `Moved to ${pane._d.name}`);
  });
}

// Hovering a dragged tab on another Space's button, or on the carousel's
// edge, switches to that Space after a short dwell. Renders stay deferred
// while dragging, so the drag survives and can drop into the new Space.
const SPACE_DWELL_MS = 280;
const EDGE_DWELL_MS = 320;
const EDGE_ZONE_PX = 16;
const dragSwitch = { timer: 0, key: '' };

function armDragSwitch(key, ms, fn) {
  if (dragSwitch.key === key) return;
  clearTimeout(dragSwitch.timer);
  dragSwitch.key = key;
  dragSwitch.timer = setTimeout(() => {
    dragSwitch.key = '';
    dragSwitch.timer = 0;
    if (drag) fn();
  }, ms);
}

function cancelDragSwitch(key) {
  if (key && dragSwitch.key !== key) return;
  clearTimeout(dragSwitch.timer);
  dragSwitch.timer = 0;
  dragSwitch.key = '';
}

carousel.addEventListener('dragover', (e) => {
  if (!drag || state.isPrivate || body.dataset.mode !== 'sidebar') return;
  const r = carousel.getBoundingClientRect();
  const dir = e.clientX < r.left + EDGE_ZONE_PX ? -1 : e.clientX > r.right - EDGE_ZONE_PX ? 1 : 0;
  if (!dir) {
    // A drag that starts in the edge zone arms it only once it has left it.
    drag.edgeReady = true;
    if (dragSwitch.key.startsWith('edge:')) cancelDragSwitch();
    return;
  }
  if (!drag.edgeReady) return;
  armDragSwitch(`edge:${dir}`, EDGE_DWELL_MS, () => {
    const list = paneSpaces(state);
    const next = list[list.findIndex((s) => s.id === state.activeSpaceId) + dir];
    if (next) requestSpace(next.id, true);
  });
});
carousel.addEventListener('dragleave', (e) => {
  if (!carousel.contains(e.relatedTarget) && dragSwitch.key.startsWith('edge:')) cancelDragSwitch();
});

function clearPinReorderMarks(grid) {
  for (const n of $$('.is-reorder-before, .is-reorder-after', grid)) {
    n.classList.remove('is-reorder-before', 'is-reorder-after');
  }
}

function wirePinDrag(grid) {
  let pendingPinReorder = null;
  grid.addEventListener('dragstart', (e) => {
    const item = e.target.closest && e.target.closest('.pin-tile');
    if (item && item._d) startDrag(e, item, grid);
  });
  grid.addEventListener('dragover', (e) => {
    if (!drag || !drag.pinned || !drag.pinId) return;
    const target = e.target.closest && e.target.closest('.pin-tile');
    if (!target || !grid.contains(target) || !target._d || target._d.pinId === drag.pinId) {
      clearPinReorderMarks(grid);
      pendingPinReorder = null;
      if (drag.pinned) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = target.getBoundingClientRect();
    const after = e.clientX > r.left + r.width / 2;
    clearPinReorderMarks(grid);
    target.classList.add(after ? 'is-reorder-after' : 'is-reorder-before');
    const pins = pinnedTabs(pendingState || state);
    const fromIdx = pins.findIndex((p) => p.pinId === drag.pinId);
    const overIdx = pins.findIndex((p) => p.pinId === target._d.pinId);
    if (fromIdx >= 0 && overIdx >= 0) {
      let toIdx = overIdx + (after ? 1 : 0);
      if (toIdx > fromIdx) toIdx -= 1;
      pendingPinReorder = { id: drag.pinId, toIndex: Math.max(0, toIdx) };
    }
  });
  grid.addEventListener('dragleave', (e) => {
    if (!grid.contains(e.relatedTarget)) {
      clearPinReorderMarks(grid);
      pendingPinReorder = null;
    }
  });
  grid.addEventListener('drop', (e) => {
    if (!drag || !drag.pinned || !drag.pinId) return;
    e.preventDefault();
    e.stopPropagation();
    const move = pendingPinReorder;
    pendingPinReorder = null;
    clearPinReorderMarks(grid);
    endDrag();
    if (move && move.id) send('ass.chrome.reorderPin', move);
  });
}

// A row dragged onto the middle of another row splits the two; the top and
// bottom bands reorder. Shift anywhere on the row splits.
const SPLIT_BAND = [0.24, 0.76];
function splitTargetAt(e, list) {
  if (!drag || drag.pinned) return null;
  const row = e.target.closest && e.target.closest('.tab-row');
  if (!row || !list.contains(row) || row === drag.item || !row._d) return null;
  const a = row._d;
  const b = (pendingState || state).tabs.find((t) => t.index === drag.from);
  if (!b || a.pinned || b.pinned || a.isBlankStart || b.isBlankStart || a.splitId || b.splitId) return null;
  if (e.shiftKey) return row;
  const r = row.getBoundingClientRect();
  const ratio = (e.clientY - r.top) / Math.max(1, r.height);
  return ratio >= SPLIT_BAND[0] && ratio <= SPLIT_BAND[1] ? row : null;
}

function clearSplitTarget(list) {
  for (const n of $$('.is-split-target', list)) n.classList.remove('is-split-target');
}

function wireTabDrag(list, axis) {
  // A split pair moves as one unit; its halves drag only onto a Space or
  // the pin zone, not within the list.
  const itemSel = axis === 'y' ? '.tab-row, .split-pair' : '.top-tab';
  list.addEventListener('dragstart', (e) => {
    const item = e.target.closest && e.target.closest(axis === 'y' ? '.tab-row, .split-half' : '.top-tab');
    if (!item || !item._d) return;
    startDrag(e, item, list);
    drag.reorder = !item.classList.contains('split-half');
    dropLine.classList.toggle('is-vertical', axis === 'x');
  });
  list.addEventListener('dragover', (e) => {
    if (!drag || drag.list !== list || !drag.reorder) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (axis === 'y') {
      const target = splitTargetAt(e, list);
      clearSplitTarget(list);
      if (target) {
        target.classList.add('is-split-target');
        dropLine.remove();
        return;
      }
    }
    const items = $$(itemSel, list).filter((it) => !it.classList.contains('dragging'));
    let before = null;
    for (const it of items) {
      const r = it.getBoundingClientRect();
      const mid = axis === 'y' ? r.top + r.height / 2 : r.left + r.width / 2;
      if ((axis === 'y' ? e.clientY : e.clientX) < mid) {
        before = it;
        break;
      }
    }
    if (dropLine.parentNode !== list || dropLine.nextSibling !== before) list.insertBefore(dropLine, before);
  });
  list.addEventListener('dragleave', (e) => {
    if (!drag || list.contains(e.relatedTarget)) return;
    if (axis === 'y') clearSplitTarget(list);
    if (dropLine.parentNode === list) dropLine.remove();
  });
  list.addEventListener('drop', (e) => {
    if (!drag || drag.list !== list || !drag.reorder) return;
    e.preventDefault();
    e.stopPropagation();
    const live = pendingState || state;
    const ok = stripShape(live) === drag.shape;
    const splitWith = axis === 'y' ? splitTargetAt(e, list) : null;
    if (splitWith) {
      const indexA = splitWith._d.index;
      const indexB = drag.from;
      endDrag();
      if (ok) send('ass.chrome.splitTabs', { indexA, indexB });
      return;
    }
    const items = $$(itemSel, list).filter((it) => it !== drag.item);
    let next = dropLine.nextElementSibling;
    while (next && !next.matches(itemSel)) next = next.nextElementSibling;
    if (next === drag.item) next = drag.item.nextElementSibling;
    while (next && !next.matches(itemSel)) next = next.nextElementSibling;
    const from = drag.from;
    let to = -1;
    if (next && next._d) {
      to = next._d.index > from ? next._d.index - 1 : next._d.index;
    } else if (items.length) {
      const tail = items[items.length - 1];
      // A pair ends at its right half.
      const last = tail._last ? Math.max(tail._d.index, tail._last.index) : tail._d.index;
      to = last > from ? last : last + 1;
    }
    endDrag();
    if (ok && to >= 0 && to !== from && to < live.tabs.length) {
      send('ass.chrome.moveTab', { fromIndex: from, toIndex: to });
    }
  });
}

// One listener for every source: a drop outside any target, or a drag that
// leaves the window, still ends here, so renders never stay deferred.
document.addEventListener('dragend', endDrag);

function endDrag() {
  cancelDragSwitch();
  if (!drag) return;
  clearTimeout(clearDraggingTimer);
  // Delay clearing ass_dragging_tab_index so macOS Cocoa dragend doesn't race PerformDrop.
  clearDraggingTimer = setTimeout(() => {
    clearDraggingTimer = 0;
    if (!drag) send('ass.chrome.setDraggingTab', { index: -1 });
  }, 250);
  drag.item.classList.remove('dragging');
  dropLine.remove();
  for (const n of $$('.is-drop-target, .is-split-target, .is-reorder-before, .is-reorder-after')) {
    n.classList.remove('is-drop-target', 'is-split-target', 'is-reorder-before', 'is-reorder-after');
  }
  delete body.dataset.drag;
  drag = null;
  if (pendingState) {
    const next = pendingState;
    pendingState = null;
    render(next);
  }
}

// ---- Space switching (Zen 1:1 finger-tracked scrub, color blend bridge,
//      native macOS gesture phases, 120 Hz spring, Library slide-in, Ctrl+1..9) ----
const SWIPE_SCROLL_GAIN = 0.85;
const SWIPE_SUCCESS_THRESHOLD = 0.20;
const SWIPE_VELOCITY_WEIGHT = 0.50;
const SPACE_SPRING_STIFFNESS = 1200;
const SPACE_SPRING_DAMPING = 80;
const SPACE_SPRING_MASS = 1.0;
const RUBBER_STRENGTH = 0.35;
const RUBBER_MAX_PX = 56;
const WHEEL_START_PX = 6;
const WHEEL_COMMIT_PX = 42;
const WHEEL_PREVIEW_MAX_PX = 76;
const WHEEL_IDLE_RESET_MS = 90;
const WHEEL_LATCH_QUIET_MS = 220;
const WHEEL_LATCH_MIN_MS = 280;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const wheelSwipe = {
  phase: 'idle', // 'idle' | 'swiping' | 'locked'
  accX: 0,
  idleTimer: 0,
  lockTimer: 0,
  commitTs: 0,
};
const nativeSwipe = {
  active: false,
  mode: 'undecided', // 'undecided' | 'vertical' | 'spaces' | 'library'
  rawX: 0,
  rawY: 0,
  velX: 0,
  lastTs: 0,
  lastNativeTs: 0,
  changedCount: 0,
  syntheticEndTimer: 0,
  syntheticLatchUntil: 0,
  libraryStarted: false,
  lastThemeBlend: null, // { from, to, t }
};
let canonicalTheme = null;
let blendRaf = 0;
let blendAnimRaf = 0;
let pendingChromeBlendHex = null;

function parseHexRgb(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}
function lerpHex(aHex, bHex, t) {
  const a = parseHexRgb(aHex);
  const b = parseHexRgb(bHex);
  if (!a || !b) return bHex || aHex || '';
  const k = Math.max(0, Math.min(1, t));
  return rgbToHex(
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  );
}
function relativeLuma(hex) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const lin = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function computeChromeHex(inkHex, groundHex) {
  const isDark = relativeLuma(groundHex) < 0.5;
  // Matches tokens.css `--chrome` mix share (6.7% dark / 4.3% light).
  return lerpHex(groundHex, inkHex, isDark ? 0.067 : 0.043);
}
function rubberBand(offset, dimension, constant = 0.45) {
  if (!offset || !dimension) return 0;
  return dimension * (1 - Math.exp(-(Math.abs(offset) * constant) / dimension)) * Math.sign(offset);
}
function flushChromeBlendIpc() {
  blendRaf = 0;
  if (pendingChromeBlendHex === null) return;
  const payload = pendingChromeBlendHex === '' ? { clear: true } : { chrome: pendingChromeBlendHex };
  pendingChromeBlendHex = null;
  send('ass.chrome.previewChromeBlend', payload);
}
function scheduleChromeBlendIpc(hexOrEmpty) {
  pendingChromeBlendHex = hexOrEmpty;
  if (!blendRaf) blendRaf = requestAnimationFrame(flushChromeBlendIpc);
}
function applyLiveColorBlend(fromSpace, toSpace, t) {
  if (!fromSpace || !toSpace) return;
  if (!fromSpace.ink || !fromSpace.ground || !toSpace.ink || !toSpace.ground) return;
  if (fromSpace.ink === toSpace.ink && fromSpace.ground === toSpace.ground) return;
  const k = Math.max(0, Math.min(1, t));
  const ground = lerpHex(fromSpace.ground, toSpace.ground, k);
  const fromDark = relativeLuma(fromSpace.ground) < 0.5;
  const toDark = relativeLuma(toSpace.ground) < 0.5;
  // Same-polarity Spaces blend ink smoothly; opposite-polarity (Light <-> Dark)
  // keeps ink crisp at high contrast rather than crossing through mid-grey.
  const ink = (fromDark === toDark)
    ? lerpHex(fromSpace.ink, toSpace.ink, k)
    : (relativeLuma(ground) < 0.35 ? (fromDark ? fromSpace.ink : toSpace.ink)
                                   : (fromDark ? toSpace.ink : fromSpace.ink));
  const root = document.documentElement;
  root.style.setProperty('--ink', ink);
  root.style.setProperty('--ground', ground);
  root.dataset.tone = relativeLuma(ground) < 0.35 ? 'dark' : 'light';
  nativeSwipe.lastThemeBlend = { from: fromSpace, to: toSpace, t: k };
  scheduleChromeBlendIpc(computeChromeHex(ink, ground));
}
function clearLiveColorBlend(restoreCanonical = true) {
  if (blendAnimRaf) {
    cancelAnimationFrame(blendAnimRaf);
    blendAnimRaf = 0;
  }
  nativeSwipe.lastThemeBlend = null;
  scheduleChromeBlendIpc('');
  if (restoreCanonical && canonicalTheme && window.assTheme) {
    window.assTheme.apply(canonicalTheme);
    requestAnimationFrame(paintAllMarks);
  }
}
function animateColorBlendTo(targetT, restoreOnEnd) {
  const b = nativeSwipe.lastThemeBlend;
  if (!b || reducedMotion.matches) {
    clearLiveColorBlend(restoreOnEnd);
    return;
  }
  if (blendAnimRaf) cancelAnimationFrame(blendAnimRaf);
  const startT = b.t;
  const startTs = performance.now();
  const dur = 210;
  const step = (now) => {
    const u = Math.min(1, (now - startTs) / dur);
    const eased = 1 - (1 - u) ** 3;
    const curT = startT + (targetT - startT) * eased;
    applyLiveColorBlend(b.from, b.to, curT);
    if (u < 1) {
      blendAnimRaf = requestAnimationFrame(step);
    } else {
      blendAnimRaf = 0;
      nativeSwipe.lastThemeBlend = null;
      scheduleChromeBlendIpc('');
      if (restoreOnEnd && canonicalTheme && window.assTheme) {
        window.assTheme.apply(canonicalTheme);
        requestAnimationFrame(paintAllMarks);
      }
    }
  };
  blendAnimRaf = requestAnimationFrame(step);
}
const currentSpaceId = () => state.activeSpaceId;

function spaceIndex(id) {
  return Math.max(0, paneSpaces(state).findIndex((s) => s.id === id));
}

const spaceSpring = {
  pos: 0,
  vel: 0,
  target: 0,
  raf: 0,
  lastTs: 0,
};

function renderCarouselAtPos(pos) {
  track.style.setProperty('--carousel-index', String(pos));
  track.style.setProperty('--carousel-drag-x', '0px');
}

function positionStripAtFloat(posFloat) {
  const btns = $$('.space-strip-btn', spaceStrip);
  if (!btns.length) return;
  const clamped = Math.max(0, Math.min(btns.length - 1, posFloat));
  const lo = Math.floor(clamped);
  const hi = Math.min(btns.length - 1, lo + 1);
  const frac = clamped - lo;
  updateSpaceStripSwipe(lo, hi, frac);
}

function stopSpaceSpring() {
  if (spaceSpring.raf) {
    cancelAnimationFrame(spaceSpring.raf);
    spaceSpring.raf = 0;
  }
}

function stepSpaceSpring(now) {
  const dt = Math.max(0.001, Math.min(0.032, (now - spaceSpring.lastTs) / 1000));
  spaceSpring.lastTs = now;
  const disp = spaceSpring.pos - spaceSpring.target;
  if (Math.abs(disp) <= 0.0008 && Math.abs(spaceSpring.vel) <= 0.005) {
    spaceSpring.pos = spaceSpring.target;
    spaceSpring.vel = 0;
    spaceSpring.raf = 0;
    track.classList.remove('is-swiping');
    spaceStrip.classList.remove('is-swiping');
    renderCarouselAtPos(spaceSpring.pos);
    syncSpaceStrip(false);
    return;
  }
  const accel =
    (-SPACE_SPRING_STIFFNESS * disp - SPACE_SPRING_DAMPING * spaceSpring.vel) /
    SPACE_SPRING_MASS;
  spaceSpring.vel += accel * dt;
  spaceSpring.pos += spaceSpring.vel * dt;
  renderCarouselAtPos(spaceSpring.pos);
  positionStripAtFloat(spaceSpring.pos);
  spaceSpring.raf = requestAnimationFrame(stepSpaceSpring);
}

function animateSpaceSpringTo(targetIdx, initialVel = 0) {
  spaceSpring.target = targetIdx;
  if (reducedMotion.matches) {
    stopSpaceSpring();
    spaceSpring.pos = targetIdx;
    spaceSpring.vel = 0;
    track.classList.remove('is-swiping');
    spaceStrip.classList.remove('is-swiping');
    renderCarouselAtPos(targetIdx);
    syncSpaceStrip(false);
    return;
  }
  spaceSpring.vel = Math.max(-8, Math.min(8, initialVel));
  track.classList.add('is-swiping');
  spaceStrip.classList.add('is-swiping');
  if (!spaceSpring.raf) {
    spaceSpring.lastTs = performance.now();
    spaceSpring.raf = requestAnimationFrame(stepSpaceSpring);
  }
}

function alignCarousel(smooth, initialVel = null) {
  const i = spaceIndex(state.activeSpaceId);
  if (!smooth || reducedMotion.matches) {
    stopSpaceSpring();
    spaceSpring.pos = i;
    spaceSpring.target = i;
    spaceSpring.vel = 0;
    track.classList.add('is-instant');
    renderCarouselAtPos(i);
    void track.offsetWidth;
    track.classList.remove('is-instant');
    return;
  }
  track.classList.remove('is-instant');
  animateSpaceSpringTo(i, initialVel !== null ? initialVel : spaceSpring.vel);
}

function unlockWheelSwipe() {
  clearTimeout(wheelSwipe.lockTimer);
  wheelSwipe.lockTimer = 0;
  wheelSwipe.phase = 'idle';
  wheelSwipe.accX = 0;
}

function resetWheelSwipePreview() {
  clearTimeout(wheelSwipe.idleTimer);
  wheelSwipe.idleTimer = 0;
  if (wheelSwipe.phase === 'locked') return;
  wheelSwipe.phase = 'idle';
  wheelSwipe.accX = 0;
  track.classList.remove('is-swiping');
  track.style.setProperty('--carousel-drag-x', '0px');
}

function commitWheelSwipe(dir) {
  clearTimeout(wheelSwipe.idleTimer);
  wheelSwipe.idleTimer = 0;
  wheelSwipe.accX = 0;
  wheelSwipe.phase = 'locked';
  wheelSwipe.commitTs = performance.now();
  clearTimeout(wheelSwipe.lockTimer);
  wheelSwipe.lockTimer = setTimeout(unlockWheelSwipe, WHEEL_LATCH_MIN_MS);
  track.classList.remove('is-swiping');

  const list = paneSpaces(state);
  const curIdx = spaceIndex(state.activeSpaceId);
  if (curIdx === 0 && dir === -1 && !state.isPrivate) {
    alignCarousel(false);
    send('ass.chrome.openPage', { page: 'library', query: 'tab=spaces&fromSwipe=1' });
    return;
  }
  const target = list[curIdx + dir];
  if (target) {
    requestSpace(target.id, true);
  } else {
    track.style.setProperty('--carousel-drag-x', '0px');
  }
}

function requestSpace(id, slide = true, initialVel = null) {
  if (!spaceById(id)) return;
  if (id === state.activeSpaceId) {
    alignCarousel(slide, initialVel);
    return;
  }
  clearTimeout(pendingSpace && pendingSpace.timer);
  pendingSpace = {
    id,
    timer: setTimeout(() => {
      pendingSpace = null;
      if (lastPushed && lastPushed.activeSpaceId !== state.activeSpaceId) {
        if (drag) pendingState = lastPushed;
        else render(lastPushed);
      }
    }, PENDING_SPACE_MS),
  };
  state = { ...state, activeSpaceId: id };
  lastJson = '';
  alignCarousel(slide, initialVel);
  renderSpaceSwitchers(slide);
  send('ass.chrome.selectSpace', { id });
}

function handleDiscreteWheel(dx) {
  if (wheelSwipe.phase === 'locked') {
    clearTimeout(wheelSwipe.lockTimer);
    const remain = Math.max(0, wheelSwipe.commitTs + WHEEL_LATCH_MIN_MS - performance.now());
    wheelSwipe.lockTimer = setTimeout(unlockWheelSwipe, Math.max(WHEEL_LATCH_QUIET_MS, remain));
    return;
  }

  wheelSwipe.accX += dx;
  clearTimeout(wheelSwipe.idleTimer);
  wheelSwipe.idleTimer = setTimeout(resetWheelSwipePreview, WHEEL_IDLE_RESET_MS);

  if (wheelSwipe.phase === 'idle' && Math.abs(wheelSwipe.accX) >= WHEEL_START_PX) {
    wheelSwipe.phase = 'swiping';
    track.classList.add('is-swiping');
  }

  if (wheelSwipe.phase === 'swiping') {
    const list = paneSpaces(state);
    const curIdx = spaceIndex(state.activeSpaceId);
    let dragPx = -wheelSwipe.accX;
    if (curIdx === 0 && wheelSwipe.accX < 0) {
      dragPx = Math.min(54, -wheelSwipe.accX * 0.65);
    } else if (curIdx >= list.length - 1 && wheelSwipe.accX > 0) {
      dragPx = Math.max(-28, -wheelSwipe.accX * 0.3);
    } else {
      dragPx = Math.max(-WHEEL_PREVIEW_MAX_PX, Math.min(WHEEL_PREVIEW_MAX_PX, dragPx));
    }
    track.style.setProperty('--carousel-drag-x', `${Math.round(dragPx)}px`);

    if (Math.abs(wheelSwipe.accX) >= WHEEL_COMMIT_PX) {
      commitWheelSwipe(wheelSwipe.accX > 0 ? 1 : -1);
    }
  }
}

function isPointInCarousel(x, y) {
  const r = carousel.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function onNativeWheelPhase(ev) {
  if (!ev || body.dataset.mode !== 'sidebar') return;
  nativeSwipe.lastNativeTs = performance.now();

  if (ev.phase === 'lib_progress') {
    const libBtn = $('[data-open-library]');
    if (libBtn) libBtn.dataset.swipeTarget = String(Number(ev.progress) > 0.05);
    return;
  }

  // Strictly ignore macOS momentum tail: 1 finger gesture = at most 1 Space,
  // zero inertia bleed, zero artificial cooldown blocking your next gesture.
  if (ev.momentumPhase && ev.momentumPhase !== 'none') {
    return;
  }

  const phase = ev.phase || 'none';
  if (phase === 'may_begin') {
    // Finger contact only: never lock, never skip hit-testing, never arm timers.
    return;
  }

  const dx = Number(ev.dx) || 0;
  const dy = Number(ev.dy) || 0;
  const ts = Number(ev.ts) || performance.now();
  const hasNativeRaw = Number.isFinite(ev.rawX);
  const hasNativeVel = Number.isFinite(ev.velX);
  const stripW = Math.max(180, carousel.clientWidth || 256);
  const list = paneSpaces(state);
  const curIdx = spaceIndex(state.activeSpaceId);

  if (phase === 'began') {
    if (!hasNativeRaw && !isPointInCarousel(Number(ev.x) || 0, Number(ev.y) || 0)) {
      nativeSwipe.active = false;
      nativeSwipe.mode = 'vertical';
      return;
    }
    stopSpaceSpring();
    if (blendAnimRaf) {
      cancelAnimationFrame(blendAnimRaf);
      blendAnimRaf = 0;
    }
    nativeSwipe.active = true;
    nativeSwipe.mode = hasNativeRaw ? 'spaces' : 'undecided';
    nativeSwipe.rawX = hasNativeRaw ? Number(ev.rawX) : 0;
    nativeSwipe.rawY = 0;
    nativeSwipe.velX = hasNativeVel ? Number(ev.velX) : 0;
    nativeSwipe.lastTs = ts;
    nativeSwipe.changedCount = 0;
    nativeSwipe.libraryStarted = false;
    if (hasNativeRaw) {
      track.classList.add('is-swiping');
      spaceStrip.classList.add('is-swiping');
    }
  }

  if (!nativeSwipe.active) return;

  if (phase === 'began' || phase === 'changed' || phase === 'stationary') {
    const dtMs = ts - nativeSwipe.lastTs;
    nativeSwipe.lastTs = ts;
    if (hasNativeRaw) {
      nativeSwipe.rawX = Number(ev.rawX);
    } else {
      nativeSwipe.rawX += dx;
      nativeSwipe.rawY += dy;
    }
    if (hasNativeVel) {
      nativeSwipe.velX = Number(ev.velX);
      if (phase === 'changed') nativeSwipe.changedCount += 1;
    } else if (phase === 'changed') {
      nativeSwipe.changedCount += 1;
      if (dx !== 0 && nativeSwipe.velX !== 0 && Math.sign(dx) !== Math.sign(nativeSwipe.velX)) {
        nativeSwipe.velX = 0;
      }
      const dtSec = Math.max(0.008, Math.min(0.08, Math.max(dtMs, 8) / 1000));
      nativeSwipe.velX = nativeSwipe.velX * 0.55 + (dx / dtSec) * 0.45;
    }

    if (nativeSwipe.mode === 'undecided') {
      if (Math.hypot(nativeSwipe.rawX, nativeSwipe.rawY) < 4) return;
      if (Math.abs(nativeSwipe.rawY) > Math.abs(nativeSwipe.rawX) * 1.1) {
        nativeSwipe.mode = 'vertical';
        return;
      }
      if (curIdx === 0 && nativeSwipe.rawX < 0 && !state.isPrivate) {
        nativeSwipe.mode = 'library';
        nativeSwipe.libraryStarted = true;
        send('ass.chrome.librarySwipe', { action: 'start', progress: 0, velocity: 0 });
      } else {
        nativeSwipe.mode = 'spaces';
        track.classList.add('is-swiping');
        spaceStrip.classList.add('is-swiping');
      }
    }

    if (nativeSwipe.mode === 'vertical') return;

    if (nativeSwipe.mode === 'library') {
      const libProgress = -nativeSwipe.rawX / (stripW * 0.85);
      send('ass.chrome.librarySwipe', {
        action: 'progress',
        progress: libProgress,
        velocity: 0,
      });
      return;
    }

    // Legacy JS-only fallback handoff into Library when AssWheelMonitorMac didn't claim it.
    if (!hasNativeRaw && curIdx === 0 && nativeSwipe.rawX < -4 && !state.isPrivate) {
      track.classList.remove('is-swiping');
      spaceStrip.classList.remove('is-swiping');
      track.style.setProperty('--carousel-drag-x', '0px');
      clearLiveColorBlend(true);
      syncSpaceStrip(false);
      nativeSwipe.mode = 'library';
      nativeSwipe.libraryStarted = true;
      send('ass.chrome.librarySwipe', { action: 'start', progress: 0, velocity: 0 });
      send('ass.chrome.librarySwipe', {
        action: 'progress',
        progress: -nativeSwipe.rawX / (stripW * 0.85),
        velocity: 0,
      });
      return;
    }

    const canPrev = curIdx > 0;
    const canNext = curIdx < list.length - 1;
    let clampedScrollX = nativeSwipe.rawX * SWIPE_SCROLL_GAIN;
    if (clampedScrollX < 0 && !canPrev) {
      clampedScrollX = rubberBand(clampedScrollX, RUBBER_MAX_PX, RUBBER_STRENGTH);
    } else if (clampedScrollX > 0 && !canNext) {
      clampedScrollX = rubberBand(clampedScrollX, RUBBER_MAX_PX, RUBBER_STRENGTH);
    } else {
      clampedScrollX = Math.max(-stripW, Math.min(stripW, clampedScrollX));
    }
    spaceSpring.pos = curIdx + clampedScrollX / stripW;
    spaceSpring.target = spaceSpring.pos;
    spaceSpring.vel = 0;
    renderCarouselAtPos(spaceSpring.pos);

    // Live per-Space color blend bridge + 1:1 bottom Space icon strip tracking!
    const dir = clampedScrollX > 0 ? 1 : (clampedScrollX < 0 ? -1 : 0);
    const curSpace = list[curIdx];
    const targetIdx = dir ? curIdx + dir : -1;
    const targetSpace = targetIdx >= 0 && targetIdx < list.length ? list[targetIdx] : null;
    if (curSpace && targetSpace) {
      const t = Math.min(1, Math.abs(clampedScrollX) / stripW);
      applyLiveColorBlend(curSpace, targetSpace, t);
      updateSpaceStripSwipe(curIdx, targetIdx, t);
    } else {
      if (nativeSwipe.lastThemeBlend) clearLiveColorBlend(true);
      updateSpaceStripSwipe(curIdx, curIdx, 0);
    }
    return;
  }

  if (phase === 'ended' || phase === 'cancelled') {
    const mode = nativeSwipe.mode;
    const finalRawX = hasNativeRaw ? Number(ev.rawX) : nativeSwipe.rawX;
    const idleMs = ts - nativeSwipe.lastTs;
    const finalVelX = phase === 'cancelled'
      ? 0
      : (hasNativeVel ? Number(ev.velX) : (idleMs > 60 ? 0 : nativeSwipe.velX));
    const wasZeroDurationPulse =
      !hasNativeRaw && phase === 'ended' && nativeSwipe.changedCount === 0 && Math.abs(idleMs) < 1;
    nativeSwipe.active = false;
    nativeSwipe.mode = 'undecided';
    nativeSwipe.rawX = 0;
    nativeSwipe.rawY = 0;
    nativeSwipe.velX = 0;
    nativeSwipe.changedCount = 0;

    if (wasZeroDurationPulse && (mode === 'spaces' || mode === 'library')) {
      track.classList.remove('is-swiping');
      spaceStrip.classList.remove('is-swiping');
      if (mode === 'library' && nativeSwipe.libraryStarted) {
        nativeSwipe.libraryStarted = false;
        send('ass.chrome.librarySwipe', { action: 'cancel', progress: 0, velocity: 0 });
      }
      clearLiveColorBlend(true);
      syncSpaceStrip(false);
      handleDiscreteWheel(finalRawX);
      return;
    }

    if (mode === 'library' && nativeSwipe.libraryStarted) {
      nativeSwipe.libraryStarted = false;
      const libProgress = -finalRawX / (stripW * 0.85);
      const libVel = -finalVelX / (stripW * 0.85);
      send('ass.chrome.librarySwipe', {
        action: phase === 'cancelled' ? 'cancel' : 'end',
        progress: libProgress,
        velocity: libVel,
      });
      return;
    }

    if (mode === 'spaces') {
      const effRawX = finalRawX * SWIPE_SCROLL_GAIN;
      const effVelX = finalVelX * SWIPE_SCROLL_GAIN;
      const amount = Math.max(-1, Math.min(1, effRawX / stripW));
      const velNorm = Math.max(-6, Math.min(6, effVelX / stripW));
      const score = phase === 'cancelled' ? 0 : (amount + velNorm * SWIPE_VELOCITY_WEIGHT);
      let dir = 0;
      if (effRawX > 0 && score >= SWIPE_SUCCESS_THRESHOLD && curIdx < list.length - 1) {
        dir = 1;
      } else if (effRawX < 0 && score <= -SWIPE_SUCCESS_THRESHOLD && curIdx > 0) {
        dir = -1;
      }

      if (dir !== 0 && list[curIdx + dir]) {
        animateColorBlendTo(1, false);
        requestSpace(list[curIdx + dir].id, true, velNorm);
      } else {
        animateColorBlendTo(0, true);
        alignCarousel(true, velNorm);
      }
    }
  }
}

carousel.addEventListener('wheel', (e) => {
  if (body.dataset.mode !== 'sidebar') return;
  // When native macOS wheel phases are driving this gesture, suppress DOM
  // horizontal/diagonal scroll drift and let onNativeWheelPhase own physics.
  if (performance.now() - nativeSwipe.lastNativeTs < 400) {
    if (nativeSwipe.active && (nativeSwipe.mode === 'spaces' || nativeSwipe.mode === 'library')) {
      e.preventDefault();
    } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.9 && Math.abs(e.deltaX) > 1) {
      e.preventDefault();
    }
    return;
  }

  // Fallback for discrete mouse tilt-wheels & synthetic CDP wheel events.
  const dx = e.deltaX;
  const dy = e.deltaY;
  if (Math.abs(dy) > Math.abs(dx) * 1.25) {
    if (wheelSwipe.phase === 'swiping' && Math.abs(dy) > 8) resetWheelSwipePreview();
    return;
  }
  if (Math.abs(dx) < 1.5 && wheelSwipe.phase !== 'swiping') return;
  e.preventDefault();
  handleDiscreteWheel(dx);
}, { passive: false });

new ResizeObserver(() => {
  if (carousel.clientWidth > 0) {
    alignCarousel(false);
    paintAllMarks();
    return;
  }
  resetWheelSwipePreview();
  unlockWheelSwipe();
}).observe(carousel);

const spaceStripIndicator = el('span', 'space-strip-indicator');
spaceStripIndicator.setAttribute('aria-hidden', 'true');
spaceStrip.append(spaceStripIndicator);

function updateSpaceStripOverflow() {
  const maxScroll = Math.max(0, spaceStrip.scrollWidth - spaceStrip.clientWidth);
  spaceStrip.dataset.overflowLeft = String(maxScroll > 2 && spaceStrip.scrollLeft > 2);
  spaceStrip.dataset.overflowRight = String(maxScroll > 2 && spaceStrip.scrollLeft < maxScroll - 2);
}

function centerScrollForSpaceBtn(btn) {
  if (!btn) return 0;
  const maxScroll = Math.max(0, spaceStrip.scrollWidth - spaceStrip.clientWidth);
  if (maxScroll <= 0) return 0;
  const ideal = btn.offsetLeft + btn.offsetWidth / 2 - spaceStrip.clientWidth / 2;
  return Math.max(0, Math.min(maxScroll, ideal));
}

function syncSpaceStrip(smooth) {
  const btns = $$('.space-strip-btn', spaceStrip);
  if (!btns.length) {
    spaceStripIndicator.style.opacity = '0';
    updateSpaceStripOverflow();
    return;
  }
  const active = btns.find((b) => b.getAttribute('aria-selected') === 'true') || btns[0];
  spaceStripIndicator.style.opacity = '1';
  if (!smooth || reducedMotion.matches) {
    spaceStrip.classList.add('is-instant');
    spaceStripIndicator.style.setProperty('--indicator-x', `${active.offsetLeft}px`);
    void spaceStripIndicator.offsetWidth;
    spaceStrip.classList.remove('is-instant');
  } else {
    spaceStrip.classList.remove('is-instant');
    spaceStripIndicator.style.setProperty('--indicator-x', `${active.offsetLeft}px`);
  }
  const targetLeft = centerScrollForSpaceBtn(active);
  if (Math.abs(spaceStrip.scrollLeft - targetLeft) > 1) {
    if (smooth && !reducedMotion.matches) {
      spaceStrip.scrollTo({ left: targetLeft, behavior: 'smooth' });
    } else {
      spaceStrip.scrollLeft = targetLeft;
    }
  }
  updateSpaceStripOverflow();
}

function updateSpaceStripSwipe(fromIdx, toIdx, t) {
  const btns = $$('.space-strip-btn', spaceStrip);
  const fromBtn = btns[fromIdx];
  const toBtn = btns[toIdx] || fromBtn;
  if (!fromBtn || !toBtn) return;
  const k = Math.max(0, Math.min(1, t));
  const x = fromBtn.offsetLeft + (toBtn.offsetLeft - fromBtn.offsetLeft) * k;
  spaceStripIndicator.style.opacity = '1';
  spaceStripIndicator.style.setProperty('--indicator-x', `${x.toFixed(1)}px`);
  const fromScroll = centerScrollForSpaceBtn(fromBtn);
  const toScroll = centerScrollForSpaceBtn(toBtn);
  spaceStrip.scrollLeft = fromScroll + (toScroll - fromScroll) * k;
  updateSpaceStripOverflow();
}

spaceStrip.addEventListener('scroll', updateSpaceStripOverflow, { passive: true });
spaceStrip.addEventListener('mouseover', (e) => {
  if (drag || nativeSwipe.active) return;
  const btn = e.target.closest && e.target.closest('.space-strip-btn');
  if (btn && spaceStrip.scrollWidth > spaceStrip.clientWidth + 2) {
    btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }
});
new ResizeObserver(() => {
  if (!nativeSwipe.active) syncSpaceStrip(false);
  else updateSpaceStripOverflow();
}).observe(spaceStrip);

function renderSpaceSwitchers(smoothStrip = false) {
  const shown = currentSpaceId();
  for (const pane of track.children) {
    const current = Boolean(pane._d) && pane._d.id === shown;
    pane.classList.toggle('is-current', current);
    if (!drag) pane.inert = !current;
  }
  syncList(spaceStrip, state.spaces, () => createSpaceButton('space-strip-btn'), updateSpaceButton, '.space-strip-btn');
  syncList(spaceDots, state.spaces, () => createSpaceButton('space-dot-btn'), updateSpaceButton);
  if (!nativeSwipe.active && !spaceSpring.raf) {
    syncSpaceStrip(smoothStrip);
  }
  const cur = spaceById(shown) || state.spaces[0];
  const name = cur ? cur.name : 'Private';
  $('[data-space-avatar]').textContent = (name.match(/[\p{L}\p{N}]/u) || ['·'])[0].toUpperCase();
  const prof = cur && cur.profileLabel && cur.profileLabel !== cur.name ? ` · ${cur.profileLabel}` : '';
  $('[data-space-chip]').textContent = name + prof;
}

function createSpaceButton(className) {
  const b = button(className);
  b.setAttribute('role', 'tab');
  b.addEventListener('click', () => requestSpace(b._d.id));
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (b._d) openPopover('space-edit', b._d.id, b);
  });
  // Any dragged tab onto another Space moves it there (C++ unpins a pinned one).
  wireDropTarget(b, () => b._d && (drag.pinned || drag.spaceId !== b._d.id), (d) => {
    const payload = { index: d.from, spaceId: b._d.id };
    if (d.pinId) payload.pinId = d.pinId;
    send('ass.chrome.moveTabToSpace', payload);
    toast(`Moved to ${b._d.name}`);
  });
  // Resting on another Space's button mid-drag opens that Space, so the tab
  // can be dropped at a place in its list.
  b.addEventListener('dragover', () => {
    if (!drag || !b._d || b._d.id === state.activeSpaceId) return;
    const id = b._d.id;
    b.classList.add('is-drop-target');
    armDragSwitch(`space:${id}`, SPACE_DWELL_MS, () => requestSpace(id, true));
  });
  b.addEventListener('dragleave', (e) => {
    if (b._d && !b.contains(e.relatedTarget)) cancelDragSwitch(`space:${b._d.id}`);
  });
  return b;
}

function updateSpaceButton(b, space, i) {
  const current = space.id === currentSpaceId();
  b.setAttribute('aria-selected', String(current));
  b.setAttribute('aria-label', `${space.name} Space`);
  b.title = i < 9 ? `${space.name} (Ctrl ${i + 1})` : space.name;
  if (b.dataset.icon !== space.icon) {
    b.dataset.icon = space.icon;
    b.replaceChildren(spaceIcon(space.icon));
  }
}

// ---- Top tab strip ---------------------------------------------------------
wireTabDrag(topTabs, 'x');

function renderTopStrip() {
  const tabs = tabsOfSpace(state, state.activeSpaceId);
  syncList(topTabs, tabs, createTopTab, updateTopTab, '.top-tab');
  // Two neighbours of one split read as one joined pill.
  const nodes = $$('.top-tab', topTabs);
  nodes.forEach((n, i) => {
    const id = n._d.splitId;
    const prevSame = Boolean(id) && i > 0 && nodes[i - 1]._d.splitId === id;
    const nextSame = Boolean(id) && i < nodes.length - 1 && nodes[i + 1]._d.splitId === id;
    n.classList.toggle('split-l', nextSame && !prevSame);
    n.classList.toggle('split-r', prevSame);
  });
  const active = topTabs.querySelector('.top-tab.active');
  if (active && body.dataset.mode === 'top') active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function createTopTab() {
  const t = el('div', 'top-tab');
  t.setAttribute('role', 'tab');
  t.tabIndex = 0;
  t.draggable = true;
  const ico = el('span', 'tab-ico');
  const title = el('span', 'tab-title');
  const pill = createAgentPill(t);
  const audio = button('tab-audio');
  audio.tabIndex = -1;
  audio.append(svg(ICON.sound, 'ico-sound'), svg(ICON.muted, 'ico-muted'));
  audio.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.toggleMuteTab', { index: t._d.index });
  });
  const close = button('top-tab-close', 'Close tab', 'Close tab (⌘W)');
  close.tabIndex = -1;
  close.append(svg(ICON.close));
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    send('ass.chrome.closeTab', { index: t._d.index });
  });
  t.append(ico, title, pill, audio, close);
  wireTabActivation(t);
  return t;
}

function updateTopTab(t, tab) {
  t.classList.toggle('active', Boolean(tab.active));
  t.classList.toggle('loading', Boolean(tab.isLoading));
  t.classList.toggle('sleeping', Boolean(tab.isDiscarded) && !tab.active);
  t.setAttribute('aria-selected', String(Boolean(tab.active)));
  t.title = tab.title || 'New tab';
  syncIcon(t.firstElementChild, tab);
  const title = $('.tab-title', t);
  if (title.textContent !== (tab.title || 'New tab')) title.textContent = tab.title || 'New tab';
  updateAgentPill($('.agent-pill', t), tab);
  syncAudio($('.tab-audio', t), tab);
}

// ---- Media dock (real audible or muted tab only) ---------------------------
function renderMedia() {
  const tab = state.tabs.find((t) => t.isAudible && !t.isMuted)
    || state.tabs.find((t) => t.isAudible)
    || state.tabs.find((t) => t.isMuted);
  mediaDock.hidden = !tab;
  mediaDock._d = tab || null;
  if (!tab) return;
  const playing = Boolean(tab.isAudible) && !tab.isMuted;
  mediaDock.dataset.playing = String(playing);
  mediaDock.dataset.muted = String(Boolean(tab.isMuted));
  $('[data-media-title]').textContent = tab.title || tab.host || 'Audio';
  const host = (tab.host || '').replace(/^www\./, '');
  $('[data-media-sub]').textContent = [host, tab.isMuted ? 'Muted' : 'Playing'].filter(Boolean).join(' · ');
  const mute = $('[data-media-mute]');
  mute.setAttribute('aria-label', tab.isMuted ? 'Unmute tab' : 'Mute tab');
  mute.title = tab.isMuted ? 'Unmute tab' : 'Mute tab';
}

$('[data-media-mute]').addEventListener('click', () => {
  if (mediaDock._d) send('ass.chrome.toggleMuteTab', { index: mediaDock._d.index });
});
$('[data-media-jump]').addEventListener('click', () => {
  if (mediaDock._d) send('ass.chrome.activateTab', { index: mediaDock._d.index });
});

// ---- Agent approval card ---------------------------------------------------
// Armed only when 500 ms have passed since it appeared AND the pointer has
// freshly entered a button after arming (a pointer already resting on a button
// when the card appears must leave and come back). Keyboard activation needs
// only the dead time. C++ enforces its own 500 ms + active-window gate.
let approval = { id: null, shownAt: 0, timer: 0 };

function renderApproval() {
  const p = state.pendingApproval;
  if (!p || !p.agentId) {
    approvalCard.hidden = true;
    clearTimeout(approval.timer);
    approval = { id: null, shownAt: 0, timer: 0 };
    return;
  }
  $('.approval-title', approvalCard).textContent = `${p.clientName || 'An agent'} wants to control this browser`;
  $('.approval-peer', approvalCard).textContent = p.peerSummary || '';
  if (approval.id === p.agentId) return;
  clearTimeout(approval.timer);
  approval = { id: p.agentId, shownAt: performance.now(), timer: 0 };
  approvalCard.hidden = false;
  for (const b of $$('[data-approve]', approvalCard)) b._freshEnter = false;
  setArmed(false);
  approval.timer = setTimeout(() => setArmed(true), APPROVAL_DEAD_MS);
}

function deadTimePassed() {
  return approval.id !== null && performance.now() - approval.shownAt >= APPROVAL_DEAD_MS;
}

// The download chip, RAM pill and Space strip sit below the card, so a page
// that starts a download can move Deny / Allow under a resting pointer. Any
// move of the card restarts the dead time and asks for a fresh pointer entry.
function guardApprovalPosition() {
  if (approval.id === null || approvalCard.hidden) return;
  const r = approvalCard.getBoundingClientRect();
  const at = `${Math.round(r.top)}:${Math.round(r.left)}:${Math.round(r.width)}`;
  if (approval.at !== undefined && approval.at !== at) {
    clearTimeout(approval.timer);
    approval.shownAt = performance.now();
    for (const b of $$('[data-approve]', approvalCard)) b._freshEnter = false;
    setArmed(false);
    approval.timer = setTimeout(() => setArmed(true), APPROVAL_DEAD_MS);
  }
  approval.at = at;
}

// ---- Download chip (most recent completed or running download) -----------
function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${i === 0 || v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function renderDownload() {
  const dl = state.recentDownload;
  downloadChip.hidden = !dl;
  downloadChip._d = dl;
  if (!dl) return;
  const name = typeof dl.filename === 'string' && dl.filename ? dl.filename : 'Download';
  const size = formatBytes(dl.bytes);
  $('[data-dl-name]').textContent = name;
  $('[data-dl-size]').textContent = dl.inProgress
    ? [size, 'Downloading…'].filter(Boolean).join(' · ')
    : [size, 'Show in Finder'].filter(Boolean).join(' · ');
  const open = $('[data-dl-open]');
  open.setAttribute('aria-label', `${name}, show in Finder`);
  open.title = `Show ${name} in Finder`;
}

$('[data-dl-open]').addEventListener('click', () => {
  if (downloadChip._d) send('ass.chrome.openDownload', { id: downloadChip._d.id });
});
$('[data-dl-dismiss]').addEventListener('click', () => {
  if (downloadChip._d) send('ass.chrome.dismissDownload', { id: downloadChip._d.id });
});

// ---- RAM pill (the list opens in the native popover) ----------------------
// Counts only real tabs: the shared empty Start canvas is not one, so an
// empty Space reads 0 MB · 0 tabs.
function realRamMb() {
  const real = realTabs(state);
  if (!real.length) return 0;
  return Math.max(0, Math.round(state.totalRamMb));
}

// 842 MB; from 1000 MB on, 1.2 GB (1024 MB to the GB).
function formatRamMb(mb) {
  return mb < 1000 ? `${mb} MB` : `${(mb / 1024).toFixed(1)} GB`;
}

function renderRam() {
  const on = state.ramInspector;
  const total = formatRamMb(realRamMb());
  const count = realTabs(state).length;
  const noun = count === 1 ? 'tab' : 'tabs';
  ramPill.hidden = !on;
  $('[data-ram-summary]').textContent = `${total} · ${count} ${noun}`;
  ramPill.setAttribute('aria-label', `Tab memory: ${total} across ${count} ${noun}`);
  const readout = $('[data-ram-readout]');
  readout.hidden = !on;
  readout.textContent = total;
  const top = realTabs(state)
    .filter((t) => !t.isDiscarded && Number.isFinite(t.ramMb) && t.ramMb > 0)
    .sort((a, b) => b.ramMb - a.ramMb);
  readout.title = top.slice(0, 3).map((t) => `${t.title || t.host} · ${t.ramMb} MB`).join('\n') || 'Tab memory';
}

ramPill.addEventListener('click', () => openPopover('ram', '', ramPill));

function setArmed(on) {
  approvalCard.dataset.armed = String(on);
  for (const b of $$('[data-approve]', approvalCard)) b.setAttribute('aria-disabled', String(!on));
}

for (const b of $$('[data-approve]', approvalCard)) {
  b.addEventListener('pointerenter', () => {
    if (deadTimePassed()) b._freshEnter = true;
  });
  b.addEventListener('pointerleave', () => {
    b._freshEnter = false;
  });
  b.addEventListener('click', (e) => {
    if (!deadTimePassed()) return;
    const byPointer = e.detail > 0;
    if (byPointer && !b._freshEnter) return;
    send('ass.chrome.decideApproval', { agentId: approval.id, approve: b.dataset.approve === 'true' });
  });
}

// --------------------------------------------------------------------------
// Popovers. Each opens in a native floating widget over the web content
// (`chrome://ass-popover/?kind=…&param=…`), anchored at the trigger's top
// right corner; C++ places it and closes it. Nothing is drawn in this page.
// --------------------------------------------------------------------------
function openPopover(kind, param, trigger) {
  const r = trigger.getBoundingClientRect();
  openPopoverAt(kind, param, r.right, r.top);
}

function openPopoverAt(kind, param, x, y) {
  send('ass.chrome.openPopover', {
    kind,
    param: param || '',
    anchorX: Math.round(x),
    anchorY: Math.round(y),
  });
}

function openLibrary() {
  send('ass.chrome.openPage', { page: 'library', query: state.isPrivate ? 'tab=history' : 'tab=spaces' });
}
for (const b of $$('[data-open-library]')) b.addEventListener('click', openLibrary);

for (const b of $$('[data-site-controls]')) {
  b.addEventListener('click', () => openPopover('site', '', b));
}
$('[data-space-new]').addEventListener('click', (e) => {
  if (state.spaces.length >= MAX_SPACES) return;
  openPopover('space-new', '', e.currentTarget);
});
for (const b of $$('[data-open-extensions]')) {
  b.addEventListener('click', () => send('ass.chrome.openExtensions'));
}

// --------------------------------------------------------------------------
// Context menus. One serializable spec per menu, built here from the live
// state: the tab menu, the sidebar's own menu and the toolbar menu. In
// sidebar mode it is drawn in this page (instant, clamped inside the
// sidebar). The 38 px and 74 px bars are too short to hold it, so there the
// same spec opens in the native popover (`kind=menu`, webui/popover/), which
// maps each item's method through its own allowlist. A tab menu carries the
// strip's shape and is voided by any change of it before a pick.
// --------------------------------------------------------------------------
const tabMenu = $('.tab-menu');
const MENU_EDGE = 6;
let menu = null;

const SEP = { type: 'sep' };
const mItem = (label, method, payload, opts = {}) => ({ type: 'item', label, method, payload, ...opts });
const cmd = (label, command, opts = {}) => {
  const payload = opts.arg ? { command, arg: opts.arg } : { command };
  return mItem(label, 'ass.chrome.runCommand', payload, opts);
};
const isWebUrl = (url) => /^https?:\/\//i.test(url || '');

function tabMenuSpec(tab) {
  const i = tab.index;
  if (tab.pinned && (tab.dormant || i < 0)) {
    const items = [
      mItem('Open Pinned Tab', 'ass.chrome.activatePin', { id: tab.pinId || '' }),
      mItem('Unpin Tab', 'ass.chrome.unpinPin', { id: tab.pinId || '', index: -1 }, { toast: 'Tab unpinned' }),
    ];
    const targets = state.isPrivate ? [] : state.spaces;
    if (targets.length) {
      items.push(SEP, { type: 'head', label: 'Move to Space' });
      for (const s of targets) {
        items.push(mItem(s.name, 'ass.chrome.moveTabToSpace', { pinId: tab.pinId || '', index: -1, spaceId: s.id }, { toast: `Moved to ${s.name}` }));
      }
    }
    return { shape: stripShape(state), items };
  }
  const items = [
    mItem('Peek', 'ass.chrome.peekTab', { index: i }, { disabled: tab.isBlankStart || !isWebUrl(tab.url) }),
  ];
  const active = state.tabs.find((t) => t.active);
  if (active && active.index !== i && !active.isBlankStart && !tab.isBlankStart && !tab.splitId && !active.splitId) {
    items.push(mItem('Split with Active Tab', 'ass.chrome.splitTabs', { indexA: active.index, indexB: i }));
  }
  if (tab.splitId) {
    items.push(
      mItem('Swap Split Panes', 'ass.chrome.swapSplit', { index: i }),
      mItem('Unsplit Tab', 'ass.chrome.unsplitTab', { index: i }),
    );
  }
  items.push(
    SEP,
    tab.pinned
      ? mItem('Unload Pin', 'ass.chrome.unloadPin', { id: tab.pinId || '', index: i }, { toast: 'Pin unloaded' })
      : null,
    mItem(tab.pinned ? 'Unpin Tab' : 'Pin Tab', 'ass.chrome.setTabPinned', { id: tab.pinId || '', index: i, pinned: !tab.pinned },
      { toast: tab.pinned ? 'Tab unpinned' : 'Tab pinned' }),
    mItem('Duplicate Tab', 'ass.chrome.duplicateTab', { index: i }),
    mItem(tab.isMuted ? 'Unmute Tab' : 'Mute Tab', 'ass.chrome.toggleMuteTab', { index: i }),
    mItem('Copy Clean URL', 'ass.chrome.copyCleanUrl', { index: i },
      { disabled: tab.isBlankStart || !tab.url, toast: 'Clean URL copied' }),
    mItem('Copy for AI', 'ass.chrome.copyForAi', { index: i },
      { disabled: tab.isBlankStart || !tab.url, toast: 'Copied for AI' }),
  );
  const filteredItems = items.filter(Boolean);
  const targets = state.isPrivate ? [] : state.spaces.filter((s) => tab.pinned || s.id !== tab.spaceId);
  if (targets.length) {
    filteredItems.push(SEP, { type: 'head', label: 'Move to Space' });
    for (const s of targets) {
      filteredItems.push(mItem(s.name, 'ass.chrome.moveTabToSpace', { index: i, spaceId: s.id }, { toast: `Moved to ${s.name}` }));
    }
  }
  const others = state.tabs.some((t) => !t.pinned && !t.isBlankStart && t.index !== i && t.spaceId === tab.spaceId);
  if (!tab.pinned) {
    filteredItems.push(
      SEP,
      mItem('Close Tab', 'ass.chrome.closeTab', { index: i }),
      mItem('Close Other Tabs', 'ass.chrome.closeOtherTabs', { index: i }, { disabled: !others }),
    );
  }
  return { shape: stripShape(state), items: filteredItems };
}

const libraryArg = () => (state.isPrivate ? 'history' : 'spaces');

function sidebarMenuSpec(spaceId) {
  const right = state.sidebarSide === 'right';
  const items = [
    cmd('New Tab', 'new_tab'),
    cmd('Reopen Closed Tab', 'reopen_closed_tab'),
    SEP,
    cmd('Compact Mode', 'toggle_compact', { checked: Boolean(state.isCompactHover) }),
    cmd('Switch to Top Bar', 'layout_top'),
    cmd(right ? 'Move Sidebar to Left' : 'Move Sidebar to Right', 'flip_sidebar_side'),
    SEP,
  ];
  if (!state.isPrivate && spaceById(spaceId)) {
    items.push({ type: 'item', label: 'Edit Space…', local: 'editSpace', spaceId });
  }
  items.push(
    cmd('Theme…', 'open_theme'),
    cmd('Library…', 'open_library', { arg: libraryArg() }),
    cmd('Settings…', 'open_settings'),
    SEP,
    cmd('New Private Window', 'new_private_window'),
    cmd('Toggle Full Screen', 'toggle_fullscreen'),
  );
  return { shape: null, items };
}

function barMenuSpec() {
  const top = state.chromeMode === 'top';
  return {
    shape: null,
    items: [
      cmd('New Tab', 'new_tab'),
      cmd('Reopen Closed Tab', 'reopen_closed_tab'),
      SEP,
      top ? cmd('Switch to Sidebar', 'layout_sidebar') : cmd('Show Sidebar', 'toggle_collapse'),
      cmd('Theme…', 'open_theme'),
      cmd('Library…', 'open_library', { arg: libraryArg() }),
      cmd('Settings…', 'open_settings'),
      SEP,
      cmd('New Private Window', 'new_private_window'),
      cmd('Toggle Full Screen', 'toggle_fullscreen'),
    ],
  };
}

// Draws a spec into the in-page menu. Every pick re-checks the shape.
function renderMenu(spec, at) {
  const checks = spec.items.some((x) => x.type === 'item' && x.checked !== undefined);
  tabMenu.classList.toggle('has-checks', checks);
  const nodes = spec.items.map((x) => {
    if (x.type === 'sep') {
      const s = el('div', 'tab-menu-sep');
      s.setAttribute('role', 'separator');
      return s;
    }
    if (x.type === 'head') return el('div', 'tab-menu-head', x.label);
    const b = el('button', 'tab-menu-item');
    b.type = 'button';
    b.tabIndex = -1;
    b.setAttribute('role', x.checked !== undefined ? 'menuitemcheckbox' : 'menuitem');
    if (x.checked !== undefined) b.setAttribute('aria-checked', String(Boolean(x.checked)));
    if (checks) {
      const mark = el('span', 'tab-menu-check');
      if (x.checked) mark.append(svg(ICON.check));
      b.append(mark);
    }
    b.append(el('span', 'tab-menu-text', x.label));
    if (x.disabled) b.disabled = true;
    b.addEventListener('click', () => {
      const live = menu && (spec.shape === null || stripShape(state) === spec.shape);
      closeMenu(false);
      if (!live) return;
      if (x.local === 'editSpace') {
        // Anchored as the … button is, so the popover opens beside the sidebar.
        const pane = [...track.children].find((p) => p._d && p._d.id === x.spaceId);
        const btn = pane && $('.space-edit-btn', pane);
        if (btn) openPopover('space-edit', x.spaceId, btn);
        else openPopoverAt('space-edit', x.spaceId, at.x, at.y);
        return;
      }
      send(x.method, x.payload);
      if (x.toast) toast(x.toast);
    });
    return b;
  });
  tabMenu.replaceChildren(...nodes);
}

// In the bars the spec goes to the native popover; local items stay here.
function openNativeMenu(spec, x, y) {
  const items = spec.items
    .filter((it) => !it.local)
    .map(({ toast: _t, ...rest }) => rest);
  openPopoverAt('menu', JSON.stringify({ shape: spec.shape, items }), x, y);
}

function menuItems() {
  return $$('.tab-menu-item:not(:disabled)', tabMenu);
}

function openMenu(spec, trigger, x, y, byKeyboard) {
  if (state.chromeMode !== 'sidebar') {
    openNativeMenu(spec, x, y);
    return;
  }
  clearTimeout(tabMenu._hideTimer);
  menu = { shape: spec.shape, trigger };
  renderMenu(spec, { x, y });
  tabMenu.hidden = false;
  // Measure, then clamp inside the sidebar viewport; flip at the edges.
  const w = tabMenu.offsetWidth;
  const h = tabMenu.offsetHeight;
  const flipX = x + w > innerWidth - MENU_EDGE;
  const flipY = y + h > innerHeight - MENU_EDGE;
  const left = Math.max(MENU_EDGE, Math.min(flipX ? x - w : x, innerWidth - w - MENU_EDGE));
  const top = Math.max(MENU_EDGE, Math.min(flipY ? y - h : y, innerHeight - h - MENU_EDGE));
  tabMenu.style.setProperty('--menu-x', `${Math.round(left)}px`);
  tabMenu.style.setProperty('--menu-y', `${Math.round(top)}px`);
  tabMenu.style.setProperty('--menu-origin', `${flipY ? 'bottom' : 'top'} ${flipX ? 'right' : 'left'}`);
  void tabMenu.offsetWidth;
  tabMenu.classList.add('open');
  const first = menuItems()[0];
  if (byKeyboard && first) first.focus();
  else tabMenu.focus({ preventScroll: true });
}

function closeMenu(restoreFocus) {
  if (!menu) return;
  const trigger = menu.trigger;
  menu = null;
  tabMenu.classList.remove('open');
  tabMenu._hideTimer = setTimeout(() => {
    tabMenu.hidden = true;
    tabMenu.replaceChildren();
  }, 150);
  if (restoreFocus && trigger && trigger.isConnected) trigger.focus();
}

// One handler for every surface. A text field keeps its own editing menu;
// a Space button keeps its edit popover (it handles the event first).
document.addEventListener('contextmenu', (e) => {
  const t = e.target;
  if (e.defaultPrevented || !(t instanceof Element)) return;
  if (t.closest('input, textarea, [contenteditable="true"]')) return;
  if (tabMenu.contains(t)) {
    e.preventDefault();
    return;
  }
  const tabNode = t.closest('.tab-row, .pin-tile, .split-half, .top-tab, .top-pin-btn');
  let spec = null;
  let anchor = tabNode;
  if (tabNode && tabNode._d) {
    spec = tabMenuSpec(tabNode._d);
  } else if (t.closest('.sidebar')) {
    const pane = t.closest('.space-pane');
    spec = sidebarMenuSpec(pane && pane._d ? pane._d.id : state.activeSpaceId);
    anchor = t.closest('button, .space-pane, .sidebar');
  } else if (t.closest('.top-chrome, .hbar')) {
    spec = barMenuSpec();
    anchor = t.closest('button, .top-chrome, .hbar');
  }
  if (!spec) return;
  e.preventDefault();
  // Ctrl+click on macOS arrives as button 0 with ctrlKey; the menu key does not.
  const byKeyboard = (e.button !== 2 && !e.ctrlKey) || (e.clientX === 0 && e.clientY === 0);
  if (byKeyboard && anchor) {
    const r = anchor.getBoundingClientRect();
    openMenu(spec, anchor, r.left + 12, Math.min(r.bottom - 4, innerHeight - 4), true);
  } else {
    openMenu(spec, anchor, e.clientX, e.clientY, false);
  }
});

tabMenu.addEventListener('keydown', (e) => {
  const items = menuItems();
  const at = items.indexOf(document.activeElement);
  let next = -1;
  if (e.key === 'ArrowDown') next = (at + 1) % items.length;
  else if (e.key === 'ArrowUp') next = at <= 0 ? items.length - 1 : at - 1;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = items.length - 1;
  else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeMenu(true);
    return;
  } else if (e.key === 'Tab') {
    e.preventDefault();
    closeMenu(true);
    return;
  }
  if (next >= 0 && items[next]) {
    e.preventDefault();
    items[next].focus();
  }
});
tabMenu.addEventListener('pointermove', (e) => {
  const item = e.target.closest && e.target.closest('.tab-menu-item');
  if (item && !item.disabled && document.activeElement !== item) item.focus({ preventScroll: true });
});
document.addEventListener('pointerdown', (e) => {
  if (menu && !tabMenu.contains(e.target)) closeMenu(false);
}, true);
window.addEventListener('blur', () => closeMenu(false));
window.addEventListener('resize', () => closeMenu(false));
document.addEventListener('scroll', (e) => {
  if (e.target !== tabMenu) closeMenu(false);
}, { capture: true, passive: true });

// --------------------------------------------------------------------------
// Toast
// --------------------------------------------------------------------------
let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), TOAST_MS);
}

// --------------------------------------------------------------------------
// Static controls
// --------------------------------------------------------------------------
for (const b of $$('[data-nav]')) {
  b.addEventListener('click', () => send('ass.chrome.nav', { action: b.dataset.nav }));
}
for (const b of $$('[data-toggle-sidebar]')) b.addEventListener('click', () => send('ass.chrome.toggleSidebar'));
for (const b of $$('[data-use-sidebar]')) b.addEventListener('click', () => send('ass.chrome.setLayout', { layout: 'sidebar' }));
for (const b of $$('[data-new-tab]')) b.addEventListener('click', openNewTabBar);
for (const b of $$('[data-open-page]')) {
  b.addEventListener('click', () => send('ass.chrome.openPage', { page: b.dataset.openPage }));
}
// Pill copy buttons cross-fade their icon to a check for a moment.
for (const b of $$('.addr-actions [data-copy-clean], .addr-actions [data-copy-ai]')) {
  b.firstElementChild.classList.add('ico-main');
  b.append(svg(ICON.check, 'ico-check'));
}
function flashDone(b) {
  if (!b.closest('.addr-actions')) return;
  b.classList.add('is-done');
  clearTimeout(b._doneTimer);
  b._doneTimer = setTimeout(() => b.classList.remove('is-done'), 1200);
}
for (const b of $$('[data-copy-clean]')) {
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.addressEdit) return;
    send('ass.chrome.copyCleanUrl');
    flashDone(b);
    toast('Clean URL copied');
  });
}
for (const b of $$('[data-copy-ai]')) {
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.addressEdit) return;
    send('ass.chrome.copyForAi');
    flashDone(b);
    toast('Copied for AI');
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu) {
    e.preventDefault();
    closeMenu(true);
    return;
  }
  if (e.ctrlKey && !e.metaKey && !e.altKey && /^[1-9]$/.test(e.key)) {
    const sp = state.spaces[Number(e.key) - 1];
    if (sp) {
      e.preventDefault();
      requestSpace(sp.id);
    }
  }
});

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => requestAnimationFrame(paintAllMarks));
matchMedia('(resolution: 2dppx)').addEventListener('change', () => requestAnimationFrame(paintAllMarks));

// --------------------------------------------------------------------------
// Preview (no bridge): a local sample state for headless rendering only.
// --------------------------------------------------------------------------
const preview = {
  state: null,
  handle(method, p = {}) {
    const s = this.state;
    if (!s) return;
    console.debug(`preview ${method} ${JSON.stringify(p)}`);
    const tab = (i) => s.tabs.find((t) => t.index === i);
    const reindex = () => s.tabs.forEach((t, i) => { t.index = i; });
    const activate = (i) => s.tabs.forEach((t) => { t.active = t.index === i; });
    switch (method) {
      case 'ass.chrome.activateTab': activate(p.index); break;
      case 'ass.chrome.closeTab': s.tabs = s.tabs.filter((t) => t.index !== p.index); reindex(); break;
      case 'ass.chrome.togglePin': if (tab(p.index)) tab(p.index).pinned = !tab(p.index).pinned; break;
      case 'ass.chrome.setTabPinned': if (tab(p.index)) tab(p.index).pinned = p.pinned; break;
      case 'ass.chrome.moveTabToSpace':
        if (tab(p.index)) Object.assign(tab(p.index), { pinned: false, spaceId: p.spaceId });
        break;
      case 'ass.chrome.duplicateTab': {
        const src = tab(p.index);
        if (!src) return;
        s.tabs.splice(p.index + 1, 0, { ...src, pinned: false });
        reindex();
        activate(p.index + 1);
        break;
      }
      case 'ass.chrome.closeOtherTabs': {
        const keep = tab(p.index);
        if (!keep) return;
        s.tabs = s.tabs.filter((t) => t === keep || t.pinned || t.spaceId !== keep.spaceId);
        reindex();
        break;
      }
      case 'ass.chrome.openCommandBar':
        if (p.mode === 'new_tab') this.handle('ass.chrome.newTab');
        else focusAddress();
        return;
      case 'ass.chrome.toggleMuteTab': if (tab(p.index)) tab(p.index).isMuted = !tab(p.index).isMuted; break;
      case 'ass.chrome.moveTab': {
        const [m] = s.tabs.splice(p.fromIndex, 1);
        s.tabs.splice(p.toIndex, 0, m);
        reindex();
        break;
      }
      case 'ass.chrome.newTab':
        s.tabs.push({ index: 0, spaceId: s.activeSpaceId, title: 'New tab', url: 'ass://start', host: '', pinned: false, active: false });
        reindex();
        activate(s.tabs.length - 1);
        break;
      case 'ass.chrome.selectSpace': s.activeSpaceId = p.id; break;
      case 'ass.chrome.createSpace': {
        const id = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        s.spaces.push({ id, ...p });
        s.activeSpaceId = id;
        break;
      }
      case 'ass.chrome.updateSpace': Object.assign(s.spaces.find((x) => x.id === p.id) || {}, p); break;
      case 'ass.chrome.deleteSpace':
        s.spaces = s.spaces.filter((x) => x.id !== p.id);
        s.tabs.forEach((t) => { if (t.spaceId === p.id) t.spaceId = 'personal'; });
        if (s.activeSpaceId === p.id) s.activeSpaceId = 'personal';
        break;
      case 'ass.chrome.splitTabs': {
        const a = tab(p.indexA);
        const b = tab(p.indexB);
        if (!a || !b) return;
        Object.assign(a, { splitId: `s${p.indexA}`, splitIndex: 0 });
        Object.assign(b, { splitId: `s${p.indexA}`, splitIndex: 1, spaceId: a.spaceId, pinned: false });
        s.tabs.splice(s.tabs.indexOf(b), 1);
        s.tabs.splice(s.tabs.indexOf(a) + 1, 0, b);
        reindex();
        break;
      }
      case 'ass.chrome.unsplitTab': {
        const a = tab(p.index);
        if (!a || !a.splitId) return;
        for (const x of s.tabs.filter((y) => y.splitId === a.splitId)) {
          delete x.splitId;
          delete x.splitIndex;
        }
        break;
      }
      case 'ass.chrome.swapSplit': {
        const a = tab(p.index);
        if (!a || !a.splitId) return;
        for (const x of s.tabs.filter((y) => y.splitId === a.splitId)) x.splitIndex = x.splitIndex ? 0 : 1;
        break;
      }
      case 'ass.chrome.runCommand':
        if (p.command === 'layout_top') s.chromeMode = 'top';
        else if (p.command === 'layout_sidebar') s.chromeMode = 'sidebar';
        else if (p.command === 'toggle_collapse') s.chromeMode = s.chromeMode === 'sidebar' ? 'collapsed' : 'sidebar';
        else if (p.command === 'toggle_compact') s.isCompactHover = !s.isCompactHover;
        else if (p.command === 'flip_sidebar_side') s.sidebarSide = s.sidebarSide === 'right' ? 'left' : 'right';
        else return;
        break;
      case 'ass.chrome.toggleSidebar': s.chromeMode = s.chromeMode === 'sidebar' ? 'collapsed' : 'sidebar'; break;
      case 'ass.chrome.setLayout': s.chromeMode = p.layout; break;
      case 'ass.chrome.setShieldLevel': s.shieldLevel = p.level; break;
      case 'ass.chrome.decideApproval': s.pendingApproval = null; break;
      case 'ass.chrome.dismissDownload': s.recentDownload = null; break;
      case 'ass.chrome.clearSpaceTabs':
        s.tabs = s.tabs.filter((t) => t.pinned || t.active || t.spaceId !== s.activeSpaceId);
        reindex();
        break;
      default: return;
    }
    receiveState(JSON.parse(JSON.stringify(s)));
  },
  start() {
    const q = new URLSearchParams(location.search);
    const tone = q.get('tone');
    if (window.assTheme && (tone === 'light' || tone === 'dark')) {
      window.assTheme.apply({ ...window.assTheme.DEFAULT, tone });
    }
    const mode = ['sidebar', 'collapsed', 'top'].includes(q.get('mode')) ? q.get('mode') : 'sidebar';
    const t = (spaceId, title, host, ramMb, extra = {}) => ({
      index: 0, spaceId, title, host, url: `https://${host}/`, pinned: false, active: false,
      isLoading: false, isAudible: false, isMuted: false, isDiscarded: false, isAgent: false, ramMb, ...extra,
    });
    const priv = q.get('private') === '1';
    const split = q.get('split') === '1';
    const tabs = priv
      ? [
        t('private', 'Chromium Code Search', 'source.chromium.org', 142, { active: true }),
        t('private', 'Weekend reading list', 'reader.example', 61),
      ]
      : [
        t('personal', 'GitHub', 'github.com', 96, { pinned: true }),
        t('personal', 'Calendar', 'calendar.example', 61, { pinned: true }),
        t('personal', 'Mail', 'mail.example', 74, { pinned: true }),
        t('personal', 'Chromium Code Search', 'source.chromium.org', 142, { active: true }),
        t('personal', 'Lo-fi radio — live', 'www.youtube.com', 238, { isAudible: true }),
        ...(split
          ? [
            t('personal', 'Notion — Degen Mode', 'notion.so', 120, { splitId: 's1', splitIndex: 0 }),
            t('personal', 'Bullet on X', 'x.com', 98, { splitId: 's1', splitIndex: 1 }),
          ]
          : []),
        t('personal', 'Pricing — Acme Compute with a long title that truncates', 'acme.dev', 118, { isAgent: true, agentTabId: 7 }),
        t('personal', 'Rust reference: ownership', 'doc.rust-lang.org', 54, { isLoading: true }),
        t('personal', 'Weekend reading list', 'reader.example', 0, { isDiscarded: true }),
        t('work', 'Quarterly plan', 'docs.example', 88),
        t('work', 'Design review notes', 'notes.example', 67, { isMuted: true }),
        t('research', 'Scroll snap — MDN', 'developer.mozilla.org', 79),
      ];
    tabs.forEach((x, i) => { x.index = i; });
    this.state = {
      chromeMode: mode,
      isPrivate: q.get('private') === '1',
      isFullscreen: q.get('fullscreen') === '1',
      ramInspector: true,
      totalRamMb: tabs.reduce((n, x) => n + x.ramMb, 0),
      recentDownload: q.get('download') === '1'
        ? { id: 3, filename: 'ass-chromium-156-arm64.dmg', bytes: 84200000, inProgress: false }
        : null,
      canGoBack: true,
      canGoForward: false,
      isLoading: false,
      isInsecure: q.get('insecure') === '1',
      addressDisplay: q.get('insecure') === '1' ? 'Not secure · source.chromium.org' : 'source.chromium.org/chromium',
      addressEdit: `${q.get('insecure') === '1' ? 'http' : 'https'}://source.chromium.org/chromium/chromium/src`,
      activeAssHost: '',
      // A private window's wire shape: no Spaces, every tab in 'private'.
      spaces: priv ? [] : [
        { id: 'personal', name: 'Personal', icon: 'circle', profileLabel: 'Personal', themeId: 'inherit' },
        { id: 'work', name: 'Work', icon: 'briefcase', profileLabel: 'Work', themeId: 'inherit' },
        { id: 'research', name: 'Research', icon: 'spark', profileLabel: 'Personal', themeId: 'inherit' },
      ],
      profiles: priv ? [] : ['Personal', 'Work'],
      activeSpaceId: priv ? 'private' : 'personal',
      isCompactHover: q.get('compact') === '1',
      shieldLevel: 'standard',
      tabs,
      pendingApproval: q.get('approval') === '1'
        ? { agentId: '42', clientName: 'Agent CLI', peerSummary: 'agent-cli · PID 4242' }
        : null,
      sidebarSide: q.get('side') === 'right' ? 'right' : 'left',
      pinnedExtensions: q.get('ext') === '1'
        ? [{ id: 'blocker', name: 'Content blocker' }, { id: 'notes', name: 'Notes' }]
        : [],
    };
    receiveState(JSON.parse(JSON.stringify(this.state)));
    const open = q.get('open');
    requestAnimationFrame(() => {
      if (open === 'menu') {
        const row = $('.space-pane.is-current .tab-row.active');
        if (row) {
          const r = row.getBoundingClientRect();
          openMenu(tabMenuSpec(row._d), row, r.left + 40, r.top + r.height / 2, false);
        }
      } else if (open === 'sidemenu') {
        const pane = $('.space-pane.is-current');
        if (pane) {
          const r = pane.getBoundingClientRect();
          openMenu(sidebarMenuSpec(pane._d.id), pane, r.left + 24, r.bottom - 140, false);
        }
      }
    });
  },
};

// --------------------------------------------------------------------------
// Start
// --------------------------------------------------------------------------
if (hasBridge) {
  // Live app: never sample data. Without the theme bridge nothing renders.
  const api = window.assTheme;
  if (!api) throw new Error('ass-chrome: apply.js bridge missing');
  api.addWebUIListener('ass-theme-changed', (theme) => {
    canonicalTheme = theme;
    if (!nativeSwipe.active && !blendAnimRaf) {
      api.apply(theme);
      requestAnimationFrame(paintAllMarks);
    }
  });
  api.addWebUIListener('ass-chrome-state', receiveState);
  api.addWebUIListener('ass-chrome-focus-address', () => requestAnimationFrame(focusAddress));
  api.addWebUIListener('ass-wheel-phase', onNativeWheelPhase);
  // Native ⌘⇧C / ⌘⇧A confirm here with the same toast as the pill buttons.
  api.addWebUIListener('ass-chrome-toast', (msg) => {
    if (typeof msg === 'string' && msg) toast(msg);
  });
  api.sendWithPromise('ass.getTheme').then((theme) => {
    canonicalTheme = theme;
    api.apply(theme);
    requestAnimationFrame(paintAllMarks);
  }).catch(() => {});
  api.sendWithPromise('ass.chrome.getState').then(receiveState).catch(() => {});
} else {
  preview.start();
}
