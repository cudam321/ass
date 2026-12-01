// ass floating popover (`chrome://ass-popover/?kind=<kind>&param=<param>`).
//
// Loaded in a native TYPE_POPUP widget that floats over the web content,
// anchored to the sidebar or toolbar control that opened it. Kinds:
//   space-new, space-edit (param: Space id)   384 x 560
//   site                                      328 x fitted to its content
//   ram                                       324 x 360
//   menu (param: JSON menu spec)              228 x fitted to its items
// The widget closes on Esc and when it loses focus; this page asks it to
// close with `ass.popover.close` after every Cancel, Save, Delete, close
// button and action.
//
// Every node is built with createElement / createElementNS and textContent:
// the page runs under `trusted-types 'none'`. Opened without `chrome.send`
// (loopback preview), it renders a local sample state.

(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const api = window.assTheme;
  const hasBridge = typeof chrome !== 'undefined' && typeof chrome.send === 'function';
  const query = new URLSearchParams(location.search);
  const kind = query.get('kind') || '';
  const param = query.get('param') || '';
  const root = document.querySelector('.pop');
  const MAX_SPACES = 12;
  const CONTRAST_FLOOR = (api && api.CONTRAST_FLOOR) || 7.5;

  // ------------------------------------------------------------------ icons
  // The 36 Space icons. Identical list in webui/chrome/chrome.js and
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
  const SPACE_ICON_IDS = SPACE_ICON_LIST.map((i) => i[0]);
  const iconId = (id) => {
    const key = SPACE_ICON_ALIASES[id] || id;
    return SPACE_ICON_IDS.includes(key) ? key : 'circle';
  };

  const ICON = {
    close: [['path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }]],
    plus: [['path', { d: 'M8 3.5v9M3.5 8h9' }]],
    bookmark: [['path', { d: 'M4.2 2.8h7.6a1 1 0 0 1 1 1v9.8L8 10.6l-4.8 3V3.8a1 1 0 0 1 1-1Z' }]],
    reader: [['path', { d: 'M3 4.2h10M3 7.4h10M3 10.6h6.5' }]],
    link: [['path', { d: 'M6.5 9.5 9.5 6.5M5.2 7.5 4 8.7a2.5 2.5 0 0 0 3.5 3.5l1.2-1.2M10.8 8.5 12 7.3A2.5 2.5 0 0 0 8.5 3.8L7.3 5' }]],
    copyAi: [
      ['path', { d: 'M7.25 3.25H3.75A1.25 1.25 0 0 0 2.5 4.5v7.75a1.25 1.25 0 0 0 1.25 1.25h6.5a1.25 1.25 0 0 0 1.25-1.25V8.5' }],
      ['path', { d: 'M5 8.25h3.5M5 10.75h4' }],
      ['path', { class: 'ai-dot', d: 'M11.5 1.4c.35 1.8.8 2.25 2.6 2.6-1.8.35-2.25.8-2.6 2.6-.35-1.8-.8-2.25-2.6-2.6 1.8-.35 2.25-.8 2.6-2.6Z' }],
    ],
    check: [['path', { d: 'M3.6 8.4 6.6 11.3 12.4 4.8' }]],
    find: [
      ['circle', { cx: 7, cy: 7, r: 4.2 }],
      ['path', { d: 'm10.2 10.2 3.3 3.3' }],
    ],
    shield: [['path', { d: 'M8 2.25 12.75 4v3.85c0 2.75-1.95 4.95-4.75 5.9-2.8-.95-4.75-3.15-4.75-5.9V4L8 2.25Z' }]],
    lock: [
      ['rect', { x: 3.5, y: 7.2, width: 9, height: 6.2, rx: 1.4 }],
      ['path', { d: 'M5.5 7.2V5.3a2.5 2.5 0 0 1 5 0v1.9' }],
    ],
    warn: [
      ['path', { d: 'M8 2.8 13.6 12.6H2.4Z' }],
      ['path', { d: 'M8 6.6v2.6' }],
      ['circle', { cx: 8, cy: 10.9, r: 0.45 }],
    ],
    internal: [
      ['rect', { x: 2.5, y: 3, width: 11, height: 10, rx: 1.8 }],
      ['path', { d: 'M2.5 6h11' }],
    ],
    swap: [['path', { d: 'M4 5.5h8.5M10 3l2.5 2.5L10 8M12 10.5H3.5M6 8l-2.5 2.5L6 13' }]],
    theme: [
      ['circle', { cx: 8, cy: 8, r: 5.25 }],
      ['path', { class: 'fill', d: 'M8 2.75a5.25 5.25 0 0 1 0 10.5Z' }],
    ],
    agents: [['path', { d: 'M8 2.5c.55 2.9 2.6 4.95 5.5 5.5-2.9.55-4.95 2.6-5.5 5.5-.55-2.9-2.6-4.95-5.5-5.5 2.9-.55 4.95-2.6 5.5-5.5Z' }]],
    settings: [
      ['path', { d: 'M2.75 5h6M12.25 5h1M2.75 11h1M7.25 11h6' }],
      ['circle', { cx: 10.5, cy: 5, r: 1.6 }],
      ['circle', { cx: 5.5, cy: 11, r: 1.6 }],
    ],
    toggles: [
      ['rect', { x: 2, y: 4.5, width: 12, height: 7, rx: 3.5 }],
      ['circle', { cx: 10.5, cy: 8, r: 1.6 }],
    ],
    chevron: [['path', { d: 'M4.5 6.5 8 10l3.5-3.5' }]],
    more: [
      ['circle', { class: 'fill', cx: 3.75, cy: 8, r: 1.2 }],
      ['circle', { class: 'fill', cx: 8, cy: 8, r: 1.2 }],
      ['circle', { class: 'fill', cx: 12.25, cy: 8, r: 1.2 }],
    ],
  };

  // Curated Custom pairs, [ink, ground], each well above the contrast floor.
  const CUSTOM_PICKS = [
    ['#fef3c7', '#1c1917'],
    ['#e0f2fe', '#082f49'],
    ['#fce7f3', '#2a0a18'],
    ['#ecfccb', '#111c08'],
    ['#1e1b4b', '#eef2ff'],
    ['#450a0a', '#fef2f2'],
  ];

  // Theme presets as C++ stores them (`ass_webui_controller.cc`), with their
  // ink and ground for the swatch only. `inherit` follows the browser theme.
  const THEMES = [
    ['inherit', 'Inherit', null],
    ['mono-dark', 'Ink', ['#ffffff', '#000000']],
    ['mono-light', 'Paper', ['#000000', '#ffffff']],
    ['blueprint', 'Blueprint', ['#eef4ff', '#0a1628']],
    ['signal', 'Signal', ['#ff8a6a', '#09090b']],
    ['moss', 'Moss', ['#ddf3e4', '#0d1b14']],
    ['paper', 'Warm Paper', ['#1a1714', '#f5efe6']],
    ['graphite', 'Graphite', ['#f2f2f3', '#141416']],
    ['espresso', 'Espresso', ['#f5e9dc', '#17110d']],
    ['cobalt', 'Cobalt', ['#0a1933', '#edf3ff']],
    ['terminal', 'Terminal', ['#7cff9b', '#07110a']],
    ['plum', 'Plum', ['#f7ebf9', '#180e1c']],
    ['custom', 'Custom', null],
  ];
  const THEME_IDS = THEMES.map((t) => t[0]);

  const SHIELD_SUB = {
    standard: 'Blocks ads & trackers',
    strict: 'Maximum tracker & script blocking',
    off: 'Shield paused',
  };

  // The five site permissions `HostContentSettingsMap` reports for the page
  // in front: [state key, label, settings it takes, its usual value]. Pop-ups
  // take no Ask, as in Chrome's own site panel.
  const SITE_PERMISSIONS = [
    ['camera', 'Camera', ['allow', 'ask', 'block'], 'ask'],
    ['mic', 'Microphone', ['allow', 'ask', 'block'], 'ask'],
    ['location', 'Location', ['allow', 'ask', 'block'], 'ask'],
    ['notifications', 'Notifications', ['allow', 'ask', 'block'], 'ask'],
    ['popups', 'Pop-ups', ['allow', 'block'], 'block'],
  ];
  const SETTING_LABEL = { allow: 'Allow', ask: 'Ask', block: 'Block' };
  // An extension id: 32 letters from a to p.
  const EXT_ID_RE = /^[a-p]{32}$/;

  // ------------------------------------------------------------------ DOM
  function svg(parts, className) {
    const node = document.createElementNS(SVG_NS, 'svg');
    node.setAttribute('viewBox', '0 0 16 16');
    node.setAttribute('aria-hidden', 'true');
    if (className) node.setAttribute('class', className);
    for (const [tag, attrs] of parts) {
      const child = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, String(v));
      node.append(child);
    }
    return node;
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

  const monogram = (text) => {
    const letter = (String(text || '').replace(/^www\./, '').match(/[\p{L}\p{N}]/u) || ['·'])[0].toUpperCase();
    const a = el('span', 'avatar', letter);
    a.setAttribute('aria-hidden', 'true');
    return a;
  };

  function favicon(src, fallbackText) {
    if (typeof src === 'string' && src.startsWith('data:image/')) {
      const img = el('img', 'favicon');
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      img.src = src;
      return img;
    }
    return monogram(fallbackText);
  }

  const setPair = (node, ink, ground) => {
    node.style.setProperty('--swatch-ink', ink);
    node.style.setProperty('--swatch-ground', ground);
  };

  // ------------------------------------------------------------------ bridge
  function send(method, payload) {
    if (hasBridge) chrome.send(method, payload === undefined ? [] : [payload]);
  }
  function close() {
    send('ass.popover.close');
  }
  function act(method, payload) {
    send(method, payload);
    close();
  }

  // ------------------------------------------------------------------ state
  let state = null;

  function normalize(raw) {
    const s = raw && typeof raw === 'object' ? { ...raw } : {};
    s.spaces = (Array.isArray(s.spaces) ? s.spaces : []).filter((x) => x && typeof x.id === 'string' && x.id);
    // C++ sends plain labels today; `{ name }` objects are accepted as well.
    s.profiles = (Array.isArray(s.profiles) ? s.profiles : [])
      .map((p) => (typeof p === 'string' ? p : p && typeof p.name === 'string' ? p.name : ''))
      .map((p) => p.trim())
      .filter(Boolean);
    s.tabs = (Array.isArray(s.tabs) ? s.tabs : []).filter((t) => t && Number.isInteger(t.index));
    const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    s.extensions = (Array.isArray(s.extensions) ? s.extensions : [])
      .filter((x) => x && typeof x.id === 'string' && x.id)
      .slice(0, 16)
      .map((x) => ({ id: x.id, name: text(x.name, 48), shortName: text(x.shortName, 20), pinned: x.pinned === true }));
    // C++ sends `{}` for a page that is not http(s); `origin` is then empty.
    const sp = s.sitePermissions && typeof s.sitePermissions === 'object' ? s.sitePermissions : {};
    const perms = { origin: text(sp.origin, 256), host: text(sp.host, 96) };
    for (const [key, , options, usual] of SITE_PERMISSIONS) {
      perms[key] = options.includes(sp[key]) ? sp[key] : usual;
    }
    s.sitePermissions = perms;
    if (!['standard', 'strict', 'off'].includes(s.shieldLevel)) s.shieldLevel = 'standard';
    s.shieldBlockedCount = Number.isInteger(s.shieldBlockedCount) && s.shieldBlockedCount > 0 ? s.shieldBlockedCount : 0;
    s.totalRamMb = Number.isFinite(s.totalRamMb) && s.totalRamMb > 0 ? Math.round(s.totalRamMb) : 0;
    return s;
  }

  const realTabs = () => state.tabs.filter((t) => !t.isBlankStart);

  // Same as the sidebar's RAM pill: the shared empty Start canvas is not a
  // tab, so its memory is not counted.
  function realRamMb() {
    if (!realTabs().length) return 0;
    return Math.max(0, Math.round(state.totalRamMb));
  }

  // ------------------------------------------------------------------ keys
  // Esc closes the popover unless an inline row inside took it first. An
  // open site menu closes on its own first.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
    e.preventDefault();
    if (site && site.menuOpen) {
      setSiteMenu(false, true);
      return;
    }
    close();
  });

  // ====================================================================
  // Space create / edit
  // ====================================================================
  let form = null;

  function buildSpaceForm() {
    const editing = kind === 'space-edit' ? state.spaces.find((s) => s.id === param) : null;
    const isNew = !editing;
    const full = isNew && state.spaces.length >= MAX_SPACES;
    const used = new Set(state.spaces.map((s) => iconId(s.icon)));
    const custom = editing && /^#[0-9a-f]{6}$/i.test(editing.customInk || '') && /^#[0-9a-f]{6}$/i.test(editing.customGround || '')
      ? { ink: editing.customInk.toLowerCase(), ground: editing.customGround.toLowerCase() }
      : { ink: '#000000', ground: '#ffffff' };

    form = {
      id: editing ? editing.id : null,
      icon: editing ? iconId(editing.icon) : SPACE_ICON_IDS.find((i) => !used.has(i)) || 'circle',
      themeId: editing && THEME_IDS.includes(editing.themeId) ? editing.themeId : 'inherit',
      ink: custom.ink,
      ground: custom.ground,
      profile: (editing && editing.profileLabel) || state.profiles[0] || 'Personal',
      deleteArmed: false,
      deleteTimer: 0,
      full,
    };

    const f = el('form', 'pop');
    f.noValidate = true;
    f.autocomplete = 'off';
    f.setAttribute('aria-labelledby', 'pop-title');

    // Header
    const head = el('header', 'pop-head');
    const title = el('h1', 'pop-title', isNew ? 'New Space' : 'Edit Space');
    title.id = 'pop-title';
    const x = button('icon-btn', 'Close', 'Close (Esc)');
    x.append(svg(ICON.close));
    x.addEventListener('click', close);
    head.append(title, x);

    // Body
    const bodyEl = el('div', 'pop-body');

    // Name
    const nameField = el('div', 'field');
    const nameLab = el('label', 'field-lab', 'Name');
    nameLab.htmlFor = 'space-name';
    const name = el('input', 'text-input');
    name.id = 'space-name';
    name.type = 'text';
    name.maxLength = 24;
    name.placeholder = 'Design, Travel, Side project';
    name.spellcheck = false;
    name.value = editing ? editing.name || '' : '';
    nameField.append(nameLab, name);
    form.name = name;

    // Icon
    const iconField = el('div', 'field');
    const iconLab = el('div', 'field-lab', 'Icon');
    iconLab.id = 'space-icon-lab';
    const grid = el('div', 'icon-grid');
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-labelledby', 'space-icon-lab');
    for (const [id, label, parts] of SPACE_ICON_LIST) {
      const b = button('icon-choice', label, label);
      b.setAttribute('role', 'radio');
      b.dataset.icon = id;
      b.append(svg(parts));
      b.addEventListener('click', () => setIcon(id));
      b.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 6, ArrowLeft: -1, ArrowUp: -6 }[e.key];
        if (!step) return;
        e.preventDefault();
        const n = SPACE_ICON_IDS.length;
        const next = SPACE_ICON_IDS[(SPACE_ICON_IDS.indexOf(id) + step + n) % n];
        setIcon(next);
        grid.querySelector(`[data-icon="${next}"]`).focus();
      });
      grid.append(b);
    }
    iconField.append(iconLab, grid);
    form.grid = grid;

    // Theme
    const themeField = el('div', 'field');
    const themeLab = el('div', 'field-lab', 'Theme');
    themeLab.id = 'space-theme-lab';
    const themeGrid = el('div', 'theme-grid');
    themeGrid.setAttribute('role', 'group');
    themeGrid.setAttribute('aria-labelledby', 'space-theme-lab');
    for (const [id, label, pair] of THEMES) {
      const b = button('theme-chip');
      b.dataset.theme = id;
      const sw = el('span', 'swatch');
      sw.setAttribute('aria-hidden', 'true');
      if (pair) setPair(sw, pair[0], pair[1]);
      if (id === 'custom') form.customSwatch = sw;
      b.append(sw, el('span', '', label));
      b.addEventListener('click', () => setTheme(id, true));
      themeGrid.append(b);
    }
    const customEl = buildCustomEditor();
    themeField.append(themeLab, themeGrid, customEl);
    form.themeGrid = themeGrid;
    form.customEl = customEl;

    // Profile
    const profField = el('div', 'field');
    const profLab = el('div', 'field-lab', 'Profile');
    profLab.id = 'space-prof-lab';
    const pills = el('div', 'pills');
    pills.setAttribute('role', 'group');
    pills.setAttribute('aria-labelledby', 'space-prof-lab');
    const newRow = el('div', 'prof-new');
    newRow.hidden = true;
    const newName = el('input', 'text-input');
    newName.type = 'text';
    newName.maxLength = 24;
    newName.placeholder = 'Profile name';
    newName.setAttribute('aria-label', 'Profile name');
    newName.spellcheck = false;
    const addBtn = button('btn solid');
    addBtn.textContent = 'Add';
    newRow.append(newName, addBtn);
    profField.append(profLab, pills, newRow);
    form.pills = pills;
    form.newRow = newRow;
    form.newName = newName;

    bodyEl.append(nameField, iconField, themeField, profField);

    // Footer
    const foot = el('footer', 'pop-foot');
    const del = button('btn ghost');
    del.textContent = 'Delete';
    del.hidden = isNew || editing.id === 'personal';
    const hint = el('span', 'foot-hint');
    hint.setAttribute('role', 'status');
    hint.setAttribute('aria-live', 'polite');
    const end = el('div', 'pop-foot-end');
    const cancel = button('btn ghost');
    cancel.textContent = 'Cancel';
    const save = el('button', 'btn solid');
    save.type = 'submit';
    save.textContent = 'Save';
    end.append(cancel, save);
    foot.append(del, hint, end);
    form.save = save;
    form.hint = hint;
    form.del = del;

    f.append(head, bodyEl, foot);
    root.replaceWith(f);

    // Behaviour
    name.addEventListener('input', refresh);
    cancel.addEventListener('click', close);
    del.addEventListener('click', onDelete);
    newName.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        // Adds the profile; it must not save the Space.
        e.preventDefault();
        e.stopPropagation();
        addProfile();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        toggleNewProfile(false);
      }
    });
    addBtn.addEventListener('click', addProfile);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });

    setIcon(form.icon);
    setTheme(form.themeId, false);
    renderProfiles();
    refresh();
    requestAnimationFrame(() => {
      name.focus();
      name.select();
    });
  }

  function buildCustomEditor() {
    const box = el('div', 'custom');
    box.hidden = true;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Custom colors');

    const row = (label, key) => {
      const r = el('div', 'custom-row');
      const lab = el('label', 'custom-lab', label);
      const well = el('input', 'color-well');
      well.type = 'color';
      well.value = form[key];
      well.setAttribute('aria-label', `${label} color`);
      const hex = el('input', 'text-input');
      hex.type = 'text';
      hex.maxLength = 7;
      hex.spellcheck = false;
      hex.autocapitalize = 'off';
      hex.value = form[key];
      hex.id = `custom-${key}`;
      lab.htmlFor = hex.id;
      well.addEventListener('input', () => setColor(key, well.value));
      hex.addEventListener('input', () => {
        let v = hex.value.trim().toLowerCase();
        if (/^[0-9a-f]{6}$/.test(v)) v = '#' + v;
        const ok = /^#[0-9a-f]{6}$/.test(v);
        hex.setAttribute('aria-invalid', String(!ok));
        if (ok) setColor(key, v, hex);
        else refresh();
      });
      hex.addEventListener('keydown', (e) => {
        // Enter settles the field; it does not save the Space.
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          hex.blur();
        }
      });
      hex.addEventListener('blur', () => {
        hex.value = form[key];
        hex.setAttribute('aria-invalid', 'false');
        refresh();
      });
      r.append(lab, well, hex);
      form[`${key}Well`] = well;
      form[`${key}Hex`] = hex;
      return r;
    };

    const foot = el('div', 'custom-foot');
    const preview = el('span', 'custom-preview', 'Aa');
    preview.setAttribute('aria-hidden', 'true');
    const contrast = el('span', 'contrast');
    contrast.setAttribute('role', 'status');
    contrast.setAttribute('aria-live', 'polite');
    const swap = button('btn small', 'Swap ink and ground', 'Swap ink and ground');
    swap.append(svg(ICON.swap), document.createTextNode('Swap'));
    swap.addEventListener('click', () => {
      const { ink, ground } = form;
      form.ink = ground;
      form.ground = ink;
      syncColorFields();
      refresh();
    });
    foot.append(preview, contrast, swap);
    form.preview = preview;
    form.contrast = contrast;

    const picks = el('div', 'custom-picks');
    picks.setAttribute('role', 'group');
    picks.setAttribute('aria-label', 'Suggested pairs');
    for (const [ink, ground] of CUSTOM_PICKS) {
      const b = button('custom-pick', `Ink ${ink} on ${ground}`, `${ink} on ${ground}`);
      const sw = el('span', 'swatch');
      setPair(sw, ink, ground);
      b.append(sw);
      b.addEventListener('click', () => {
        form.ink = ink;
        form.ground = ground;
        syncColorFields();
        refresh();
      });
      picks.append(b);
    }

    box.append(picks, row('Ink', 'ink'), row('Ground', 'ground'), foot);
    return box;
  }

  function setColor(key, value, from) {
    form[key] = value.toLowerCase();
    if (from !== form[`${key}Hex`]) form[`${key}Hex`].value = form[key];
    if (form[`${key}Well`].value !== form[key]) form[`${key}Well`].value = form[key];
    refresh();
  }

  function syncColorFields() {
    for (const key of ['ink', 'ground']) {
      form[`${key}Hex`].value = form[key];
      form[`${key}Hex`].setAttribute('aria-invalid', 'false');
      form[`${key}Well`].value = form[key];
    }
  }

  function setIcon(id) {
    form.icon = iconId(id);
    for (const b of form.grid.children) {
      const on = b.dataset.icon === form.icon;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }

  function setTheme(id, fromClick) {
    form.themeId = THEME_IDS.includes(id) ? id : 'inherit';
    for (const b of form.themeGrid.children) {
      b.setAttribute('aria-pressed', String(b.dataset.theme === form.themeId));
    }
    const showCustom = form.themeId === 'custom';
    form.customEl.hidden = !showCustom;
    if (showCustom && fromClick) {
      requestAnimationFrame(() => form.customEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }
    refresh();
  }

  const contrastRatio = () => (api && typeof api.ratio === 'function' ? api.ratio(form.ink, form.ground) : 21);

  // One place decides what Save may do and what the footer says.
  function refresh() {
    const isCustom = form.themeId === 'custom';
    const hexOk = ['ink', 'ground'].every((k) => form[`${k}Hex`].getAttribute('aria-invalid') !== 'true');
    const ratio = contrastRatio();
    const contrastOk = !isCustom || (hexOk && ratio >= CONTRAST_FLOOR);

    // Live preview and the Custom chip's own swatch.
    setPair(form.preview, form.ink, form.ground);
    setPair(form.customSwatch, form.ink, form.ground);
    form.customSwatch.classList.toggle('is-open', !isCustom);
    const level = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'Low';
    form.contrast.textContent = `${ratio.toFixed(1)} : 1 · ${ratio >= CONTRAST_FLOOR ? level : 'Too low'}`;
    form.contrast.dataset.ok = String(ratio >= CONTRAST_FLOOR);

    const named = form.name.value.trim().length > 0;
    form.save.disabled = form.full || !named || !contrastOk;
    form.hint.textContent = form.full
      ? 'Up to 12 Spaces'
      : !contrastOk && hexOk
        ? `Needs ≥ ${CONTRAST_FLOOR} : 1 contrast`
        : !contrastOk
          ? 'Colors are written #rrggbb'
          : '';
  }

  function renderProfiles() {
    const labels = [...state.profiles];
    if (form.profile && !labels.includes(form.profile)) labels.push(form.profile);
    if (!labels.length) labels.push('Personal');
    if (!labels.includes(form.profile)) form.profile = labels[0];
    const nodes = labels.map((label) => {
      const b = button('pill');
      b.setAttribute('aria-pressed', String(label === form.profile));
      b.append(monogram(label), el('span', '', label));
      b.addEventListener('click', () => {
        form.profile = label;
        renderProfiles();
      });
      return b;
    });
    const add = button('pill add');
    add.setAttribute('aria-expanded', String(!form.newRow.hidden));
    add.append(svg(ICON.plus), el('span', '', 'New profile'));
    add.addEventListener('click', () => toggleNewProfile(form.newRow.hidden));
    form.pills.replaceChildren(...nodes, add);
  }

  function toggleNewProfile(open) {
    form.newRow.hidden = !open;
    form.newName.value = '';
    renderProfiles();
    if (open) requestAnimationFrame(() => form.newName.focus());
  }

  function addProfile() {
    const label = form.newName.value.trim().slice(0, 24);
    if (!label) {
      form.newName.focus();
      return;
    }
    if (!state.profiles.includes(label)) {
      state.profiles = [...state.profiles, label];
      send('ass.chrome.createProfile', { name: label });
    }
    form.profile = label;
    toggleNewProfile(false);
  }

  function onDelete() {
    if (!form.id || form.id === 'personal') return;
    if (!form.deleteArmed) {
      form.deleteArmed = true;
      form.del.textContent = 'Confirm delete';
      form.del.classList.add('is-armed');
      form.deleteTimer = setTimeout(() => {
        form.deleteArmed = false;
        form.del.textContent = 'Delete';
        form.del.classList.remove('is-armed');
      }, 3000);
      return;
    }
    clearTimeout(form.deleteTimer);
    act('ass.chrome.deleteSpace', { id: form.id });
  }

  function submit() {
    refresh();
    if (form.save.disabled) return;
    const payload = {
      name: form.name.value.trim().slice(0, 24),
      icon: form.icon,
      profileLabel: form.profile,
      themeId: form.themeId,
    };
    if (form.themeId === 'custom') {
      payload.customInk = form.ink;
      payload.customGround = form.ground;
    }
    if (form.id) act('ass.chrome.updateSpace', { id: form.id, ...payload });
    else act('ass.chrome.createSpace', payload);
  }

  // ====================================================================
  // Site controls
  // ====================================================================
  let site = null;

  function tlsStatus() {
    const url = state.addressEdit || '';
    if (state.isInsecure) return ['insecure', 'Not secure', ICON.warn];
    if (/^https:/i.test(url)) return ['secure', 'Secure', ICON.lock];
    if (/^file:/i.test(url)) return ['internal', 'Local file', ICON.internal];
    return ['internal', 'ass page', ICON.internal];
  }

  function siteHost() {
    if (state.activeAssHost) return `ass://${state.activeAssHost}`;
    try {
      const u = new URL(state.addressEdit);
      return u.host || u.href;
    } catch {
      return state.addressDisplay || 'Start';
    }
  }

  // An extension's own icon, drawn by Chromium from its id; its initial if
  // the icon cannot be loaded. The box keeps its size either way.
  function extIcon(ext, label) {
    const box = el('span', 'ext-ico');
    box.setAttribute('aria-hidden', 'true');
    if (EXT_ID_RE.test(ext.id)) {
      const img = el('img');
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      img.addEventListener('error', () => img.replaceWith(monogram(label)), { once: true });
      img.src = `chrome://extension-icon/${ext.id}/32/0`;
      box.append(img);
    } else {
      box.append(monogram(label));
    }
    return box;
  }

  function siteSection(title, id) {
    const sec = el('section', 'site-sec');
    sec.setAttribute('aria-labelledby', id);
    const head = el('div', 'site-sec-head');
    const h = el('h2', 'site-sec-title', title);
    h.id = id;
    head.append(h);
    sec.append(head);
    return { sec, head };
  }

  const SETTING_WORD = { allow: 'allowed', ask: 'asks first', block: 'blocked' };

  // What differs from the usual setting, in a few words.
  function permSummary(sp) {
    const changed = SITE_PERMISSIONS.filter(([key, , , usual]) => sp[key] !== usual);
    if (!changed.length) return `Usual settings for ${sp.host || 'this site'}`;
    const [key, label] = changed[0];
    const first = `${label} ${SETTING_WORD[sp[key]]}`;
    return changed.length === 1 ? first : `${first}, ${changed.length - 1} more`;
  }

  function buildSite() {
    // The page's height follows its content so the widget can be fitted to it.
    document.documentElement.classList.add('is-site');
    const wrap = el('div', 'pop site');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', 'Site controls');

    // Page actions: four icon tiles, named by their tooltips.
    const tiles = el('div', 'tiles');
    tiles.setAttribute('role', 'group');
    tiles.setAttribute('aria-label', 'Page actions');
    const tile = (label, icon, method, title) => {
      const b = button('tile', label, title);
      b.append(svg(icon));
      b.addEventListener('click', () => act(method));
      tiles.append(b);
      return b;
    };
    const pageTiles = [
      tile('Bookmark', ICON.bookmark, 'ass.chrome.bookmarkPage', 'Bookmark this page (⌘D)'),
      tile('Reader', ICON.reader, 'ass.chrome.toggleReader', 'Toggle Reader view'),
      tile('Copy link', ICON.link, 'ass.chrome.copyCleanUrl', 'Copy clean link'),
      tile('Copy for AI', ICON.copyAi, 'ass.chrome.copyForAi', 'Copy page for AI'),
    ];

    // Extensions: drawn by renderSiteExtensions.
    const ext = siteSection('Extensions', 'site-ext-title');
    const extCount = el('span', 'site-sec-count num');
    ext.head.append(extCount);
    const extBody = el('div', 'site-ext');
    ext.sec.append(extBody);

    // Settings: Tracking Protection, then Site Permissions.
    const set = siteSection('Settings', 'site-set-title');
    const card = el('div', 'card site-card');

    const shield = el('div', 'site-shield');
    const sHead = el('div', 'site-row');
    const sBadge = el('span', 'site-badge');
    sBadge.append(svg(ICON.shield));
    const sText = el('div', 'row-text');
    const sTitle = el('div', 'row-title', 'Tracking Protection');
    sTitle.id = 'shield-title';
    const sSub = el('div', 'row-sub');
    sText.append(sTitle, sSub);
    sHead.append(sBadge, sText);
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-labelledby', 'shield-title');
    const levels = [['standard', 'Standard'], ['strict', 'Strict'], ['off', 'Off']].map(([level, label]) => {
      const b = button('');
      b.textContent = label;
      b.dataset.level = level;
      b.addEventListener('click', () => {
        if (level === state.shieldLevel) return;
        state.shieldLevel = level;
        renderSite();
        send('ass.chrome.setShieldLevel', { level });
      });
      seg.append(b);
      return b;
    });
    shield.append(sHead, seg);

    const permToggle = button('site-row perm-toggle');
    permToggle.setAttribute('aria-controls', 'site-perms');
    const pBadge = el('span', 'site-badge soft');
    pBadge.append(svg(ICON.toggles));
    const pText = el('span', 'row-text');
    const pSub = el('span', 'row-sub');
    pText.append(el('span', 'row-title', 'Site Permissions'), pSub);
    const chev = svg(ICON.chevron, 'chev');
    permToggle.append(pBadge, pText, chev);
    permToggle.addEventListener('click', () => {
      site.permOpen = !site.permOpen;
      renderSite();
    });

    const permList = el('div', 'perm-list');
    permList.id = 'site-perms';
    permList.setAttribute('role', 'group');
    permList.setAttribute('aria-label', 'Site permissions');
    const permRows = SITE_PERMISSIONS.map(([key, label, options, usual]) => {
      const row = el('div', 'perm-item');
      const lab = el('span', 'perm-label', label);
      lab.id = `perm-${key}`;
      const ps = el('div', 'perm-seg');
      ps.setAttribute('role', 'group');
      ps.setAttribute('aria-labelledby', lab.id);
      const buttons = options.map((setting) => {
        const b = button('');
        b.textContent = SETTING_LABEL[setting];
        b.dataset.setting = setting;
        b.addEventListener('click', () => {
          const sp = state.sitePermissions;
          if (!sp.origin || sp[key] === setting) return;
          sp[key] = setting;
          renderSite();
          send('ass.chrome.setSitePermission', { permission: key, setting });
        });
        ps.append(b);
        return b;
      });
      row.append(lab, ps);
      permList.append(row);
      return { key, usual, buttons };
    });
    card.append(shield, permToggle, permList);
    set.sec.append(card);

    // Browser pages: Theme, AI Agents, Settings.
    const pages = el('nav', 'shortcuts');
    pages.setAttribute('aria-label', 'Browser pages');
    for (const [label, icon, page] of [
      ['Theme', ICON.theme, 'theme'],
      ['AI Agents', ICON.agents, 'agents'],
      ['Settings', ICON.settings, 'settings'],
    ]) {
      const b = button('shortcut', undefined, `Open ${label}`);
      b.append(svg(icon), el('span', '', label));
      b.addEventListener('click', () => act('ass.chrome.openPage', { page }));
      pages.append(b);
    }

    // Footer: connection, host, Find, and the … menu.
    const foot = el('footer', 'site-foot');
    const status = el('div', 'status');
    const chip = el('span', 'status-chip');
    const statusIco = el('span', 'status-ico');
    statusIco.setAttribute('aria-hidden', 'true');
    const statusLabel = el('span', 'status-label');
    chip.append(statusIco, statusLabel);
    const statusHost = el('span', 'status-host');
    status.append(chip, statusHost);
    const find = button('icon-btn', 'Find in page', 'Find in page (⌘F)');
    find.append(svg(ICON.find));
    find.addEventListener('click', () => act('ass.chrome.findInPage'));
    const more = button('icon-btn more-btn', 'More site actions', 'More');
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-controls', 'site-menu');
    more.append(svg(ICON.more));
    // A click from the keyboard (detail 0) puts the keyboard on the first item.
    more.addEventListener('click', (e) => setSiteMenu(!site.menuOpen, false, e.detail === 0));

    const menu = el('div', 'site-menu');
    menu.id = 'site-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'More site actions');
    menu.tabIndex = -1;
    menu.hidden = true;
    const menuItem = (label, onPick) => {
      const b = el('button', 'site-menu-item', label);
      b.type = 'button';
      b.tabIndex = -1;
      b.setAttribute('role', 'menuitem');
      b.addEventListener('click', onPick);
      menu.append(b);
      return b;
    };
    const menuSep = () => {
      const s = el('div', 'site-menu-sep');
      s.setAttribute('role', 'separator');
      menu.append(s);
    };
    const clearData = menuItem('Clear cookies and site data…', () => act('ass.chrome.clearSiteData'));
    menuSep();
    menuItem('Manage Extensions', () => act('ass.chrome.openExtensions'));
    menuItem('Add Extensions', () => act('ass.chrome.openWebStore'));
    menuSep();
    menuItem('All Site Settings', () => act('ass.chrome.openPage', { page: 'settings', query: '#privacy' }));

    menu.addEventListener('keydown', (e) => {
      const list = [...menu.querySelectorAll('.site-menu-item:not(:disabled)')];
      if (e.key === 'Tab') {
        setSiteMenu(false, false);
        return;
      }
      const at = list.indexOf(document.activeElement);
      let next = -1;
      if (e.key === 'ArrowDown') next = (at + 1) % list.length;
      else if (e.key === 'ArrowUp') next = at <= 0 ? list.length - 1 : at - 1;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      if (next >= 0 && list[next]) {
        e.preventDefault();
        list[next].focus();
      }
    });
    menu.addEventListener('pointermove', (e) => {
      const item = e.target.closest && e.target.closest('.site-menu-item');
      if (item && !item.disabled && document.activeElement !== item) item.focus({ preventScroll: true });
    });
    menu.addEventListener('pointerleave', () => {
      if (site.menuOpen) menu.focus({ preventScroll: true });
    });
    // A press anywhere else closes the menu, not the popover.
    document.addEventListener('pointerdown', (e) => {
      if (site.menuOpen && !menu.contains(e.target) && !more.contains(e.target)) setSiteMenu(false, false);
    });

    const footEnd = el('div', 'site-foot-end');
    footEnd.append(find, more);
    foot.append(status, footEnd, menu);

    wrap.append(tiles, ext.sec, set.sec, pages, foot);
    root.replaceWith(wrap);
    site = {
      wrap, pageTiles, extBody, extCount, extKey: null, sBadge, sSub, levels,
      permToggle, pSub, permList, permRows, permOpen: false,
      status, statusIco, statusLabel, statusHost, find, more, menu, clearData, menuOpen: false,
      height: 0,
    };
    renderSite();
  }

  function renderSiteExtensions() {
    const list = state.extensions;
    const key = JSON.stringify(list);
    if (key === site.extKey) return;
    site.extKey = key;
    site.extCount.textContent = list.length ? String(list.length) : '';
    if (!list.length) {
      const row = el('div', 'card ext-empty');
      const add = button('btn small', 'Add extensions', 'Browse Chrome Web Store');
      add.append(svg(ICON.plus), document.createTextNode('Add'));
      add.addEventListener('click', () => act('ass.chrome.openWebStore'));
      row.append(el('span', 'ext-empty-text', 'No extensions yet'), add);
      site.extBody.replaceChildren(row);
      return;
    }
    const grid = el('div', 'site-ext-grid');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-labelledby', 'site-ext-title');
    for (const x of list) {
      const name = x.name || x.shortName || 'Extension';
      const short = x.shortName || name;
      const b = button('ext-tile', name, name);
      b.append(extIcon(x, short), el('span', 'ext-name', short));
      b.addEventListener('click', () => act('ass.chrome.openExtension', { id: x.id }));
      grid.append(b);
    }
    const add = button('ext-tile add', 'Add extensions', 'Browse Chrome Web Store');
    const plus = el('span', 'ext-ico');
    plus.setAttribute('aria-hidden', 'true');
    plus.append(svg(ICON.plus));
    add.append(plus, el('span', 'ext-name', 'Add'));
    add.addEventListener('click', () => act('ass.chrome.openWebStore'));
    grid.append(add);
    site.extBody.replaceChildren(grid);
  }

  function setSiteMenu(open, refocus, focusFirst) {
    if (!site || site.menuOpen === open) return;
    site.menuOpen = open;
    site.menu.hidden = !open;
    site.more.setAttribute('aria-expanded', String(open));
    if (open) {
      const first = site.menu.querySelector('.site-menu-item:not(:disabled)');
      (focusFirst && first ? first : site.menu).focus({ preventScroll: true });
    } else if (refocus || site.menu.contains(document.activeElement)) {
      site.more.focus({ preventScroll: true });
    }
    resizeSite();
  }

  // Fits the widget to the content: nothing cut off, no blank space below.
  // The widget's 1 px border takes 2 px of each side.
  function resizeSite() {
    const height = Math.min(680, Math.ceil(site.wrap.scrollHeight) + 2);
    if (height === site.height) return;
    site.height = height;
    if (hasBridge) chrome.send('ass.popover.resize', [{ width: 328, height }]);
  }

  function renderSite() {
    const hasPage = Boolean(state.addressEdit);
    for (const b of site.pageTiles) b.disabled = !hasPage;
    site.find.disabled = !hasPage;

    renderSiteExtensions();

    const blocked = state.shieldBlockedCount || 0;
    site.sSub.textContent = state.shieldLevel !== 'off' && blocked > 0
      ? `${SHIELD_SUB[state.shieldLevel]} · ${blocked} blocked`
      : SHIELD_SUB[state.shieldLevel];
    site.sBadge.dataset.level = state.shieldLevel;
    for (const b of site.levels) b.setAttribute('aria-pressed', String(b.dataset.level === state.shieldLevel));

    // Permissions apply only to an http(s) page; C++ sends its origin then.
    const sp = state.sitePermissions;
    const live = Boolean(sp.origin);
    if (!live) site.permOpen = false;
    site.permToggle.disabled = !live;
    site.permToggle.setAttribute('aria-expanded', String(site.permOpen));
    site.permList.hidden = !site.permOpen;
    site.pSub.textContent = live ? permSummary(sp) : 'No per-site permissions on internal pages';
    for (const { key, usual, buttons } of site.permRows) {
      for (const b of buttons) {
        const on = b.dataset.setting === sp[key];
        b.setAttribute('aria-pressed', String(on));
        b.classList.toggle('is-set', on && sp[key] !== usual);
      }
    }
    site.clearData.disabled = !live;

    const [tls, label, icon] = tlsStatus();
    site.status.dataset.tls = tls;
    site.statusIco.replaceChildren(svg(icon));
    site.statusLabel.textContent = label;
    site.statusHost.textContent = siteHost();
    site.status.title = `${label} · ${siteHost()}`;

    resizeSite();
  }

  // ====================================================================
  // Tab memory
  // ====================================================================
  let ram = null;

  function buildRam() {
    const wrap = el('div', 'pop ram');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-labelledby', 'ram-title');
    const head = el('header', 'ram-head');
    const title = el('h1', 'ram-title', 'Tab memory');
    title.id = 'ram-title';
    const total = el('span', 'ram-total num');
    head.append(title, total);
    const list = el('div', 'ram-list');
    list.setAttribute('role', 'list');
    wrap.append(head, list);
    root.replaceWith(wrap);
    ram = { total, list };
    renderRam();
  }

  function renderRam() {
    const tabs = realTabs().sort((a, b) => (Number(b.ramMb) || 0) - (Number(a.ramMb) || 0));
    const n = tabs.length;
    ram.total.textContent = `${realRamMb()} MB · ${n} open ${n === 1 ? 'tab' : 'tabs'}`;
    if (!n) {
      ram.list.replaceChildren(el('p', 'ram-empty', 'No open tabs — shared empty canvas uses zero extra tabs.'));
      return;
    }
    const max = Math.max(1, ...tabs.map((t) => Number(t.ramMb) || 0));
    ram.list.replaceChildren(...tabs.map((tab) => ramItem(tab, max)));
  }

  function ramItem(tab, max) {
    const mb = Number.isFinite(tab.ramMb) && tab.ramMb > 0 ? Math.round(tab.ramMb) : 0;
    const name = tab.title || tab.host || 'Untitled';
    const host = String(tab.host || '').replace(/^www\./, '');
    const asleep = Boolean(tab.isDiscarded) && !tab.active;

    const item = el('div', 'ram-item');
    item.setAttribute('role', 'listitem');
    item.classList.toggle('active', Boolean(tab.active));

    const row = button('ram-row', `${name}, ${asleep ? 'asleep' : `${mb} MB`}`, name);
    const text = el('span', 'ram-text');
    text.append(el('span', 'ram-name', name), el('span', 'ram-host', host || (tab.url || '')));
    const amount = el('span', 'ram-mb num', asleep ? 'Asleep' : `${mb} MB`);
    const bar = el('span', 'ram-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = el('i');
    fill.style.setProperty('--share', String(Math.max(0.02, mb / max)));
    bar.append(fill);
    row.append(favicon(tab.favicon, host || name), text, amount, bar);
    row.addEventListener('click', () => act('ass.chrome.activateTab', { index: tab.index }));

    // A sibling of the row, not inside it: one button never holds another.
    const x = button('ram-x', `Close ${name}`, 'Close tab');
    x.append(svg(ICON.close));
    x.addEventListener('click', () => {
      send('ass.chrome.closeTab', { index: tab.index });
      // Indexes after this one shift: drop the row now and wait for C++.
      state.tabs = state.tabs.filter((t) => t.index !== tab.index);
      state.tabs.forEach((t) => {
        if (t.index > tab.index) t.index -= 1;
      });
      state.totalRamMb = Math.max(0, state.totalRamMb - mb);
      renderRam();
    });

    item.append(row, x);
    return item;
  }

  // ====================================================================
  // Context menu (kind=menu). The sidebar page builds the spec and sends it
  // as `param`: { shape, items: [{ type: 'item'|'sep'|'head', label,
  // method, payload, disabled, checked }] }. Only a method on this list is
  // ever sent, with a payload of plain fields; anything else is dropped.
  // ====================================================================
  const MENU_METHODS = new Set([
    'ass.chrome.runCommand',
    'ass.chrome.peekTab',
    'ass.chrome.splitTabs',
    'ass.chrome.swapSplit',
    'ass.chrome.unsplitTab',
    'ass.chrome.setTabPinned',
    'ass.chrome.activatePin',
    'ass.chrome.unloadPin',
    'ass.chrome.unpinPin',
    'ass.chrome.duplicateTab',
    'ass.chrome.toggleMuteTab',
    'ass.chrome.copyCleanUrl',
    'ass.chrome.copyForAi',
    'ass.chrome.moveTabToSpace',
    'ass.chrome.closeTab',
    'ass.chrome.closeOtherTabs',
  ]);
  const MENU_COMMANDS = new Set([
    'new_tab', 'reopen_closed_tab', 'layout_sidebar', 'layout_top', 'flip_sidebar_side',
    'toggle_compact', 'toggle_collapse', 'open_theme', 'open_settings', 'open_library',
    'new_private_window', 'toggle_fullscreen',
  ]);
  const MENU_WIDTH = 228;
  // The widget's 1 px border insets this page on every side.
  const MENU_BORDER = 2;

  // Same formula as the sidebar page: a tab menu acts only on the strip it
  // was opened on.
  const stripShape = (s) => s.tabs.map((t) => `${t.pinned ? 1 : 0}:${t.spaceId}`).join(',');

  function cleanPayload(p) {
    if (p === undefined) return undefined;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const out = {};
    for (const [k, v] of Object.entries(p)) {
      if (!/^[A-Za-z]{1,24}$/.test(k)) return null;
      if (typeof v === 'string' ? v.length > 256 : !(typeof v === 'boolean' || Number.isInteger(v))) return null;
      out[k] = v;
    }
    return out;
  }

  function menuEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.type === 'sep') return { type: 'sep' };
    const label = typeof raw.label === 'string' ? raw.label.slice(0, 80) : '';
    if (!label) return null;
    if (raw.type === 'head') return { type: 'head', label };
    if (raw.type !== 'item' || !MENU_METHODS.has(raw.method)) return null;
    const payload = cleanPayload(raw.payload);
    if (payload === null) return null;
    if (raw.method === 'ass.chrome.runCommand' && !(payload && MENU_COMMANDS.has(payload.command))) return null;
    return {
      type: 'item',
      label,
      method: raw.method,
      payload,
      disabled: raw.disabled === true,
      checked: typeof raw.checked === 'boolean' ? raw.checked : undefined,
    };
  }

  let menuSpec = null;

  function buildMenu() {
    let spec = null;
    try {
      spec = JSON.parse(param);
    } catch {
      spec = null;
    }
    const items = (spec && Array.isArray(spec.items) ? spec.items : []).slice(0, 48).map(menuEntry).filter(Boolean);
    if (!items.some((x) => x.type === 'item')) {
      close();
      return;
    }
    menuSpec = { shape: typeof spec.shape === 'string' ? spec.shape : null, items };
    document.documentElement.classList.add('is-menu');

    const wrap = el('div', 'pop menu');
    wrap.setAttribute('role', 'menu');
    wrap.tabIndex = -1;
    const checks = items.some((x) => x.type === 'item' && x.checked !== undefined);
    wrap.classList.toggle('has-checks', checks);
    for (const x of items) {
      if (x.type === 'sep') {
        const s = el('div', 'menu-sep');
        s.setAttribute('role', 'separator');
        wrap.append(s);
        continue;
      }
      if (x.type === 'head') {
        wrap.append(el('div', 'menu-head', x.label));
        continue;
      }
      const b = el('button', 'menu-item');
      b.type = 'button';
      b.tabIndex = -1;
      b.setAttribute('role', x.checked !== undefined ? 'menuitemcheckbox' : 'menuitem');
      if (x.checked !== undefined) b.setAttribute('aria-checked', String(x.checked));
      if (checks) {
        const mark = el('span', 'menu-check');
        if (x.checked) mark.append(svg(ICON.check));
        b.append(mark);
      }
      b.append(el('span', 'menu-text', x.label));
      b.disabled = x.disabled;
      b.addEventListener('click', () => pickMenu(x));
      wrap.append(b);
    }
    root.replaceWith(wrap);

    const items$ = () => [...wrap.querySelectorAll('.menu-item:not(:disabled)')];
    wrap.addEventListener('pointermove', (e) => {
      const item = e.target.closest && e.target.closest('.menu-item');
      if (item && !item.disabled && document.activeElement !== item) item.focus({ preventScroll: true });
    });
    wrap.addEventListener('pointerleave', () => wrap.focus({ preventScroll: true }));
    wrap.addEventListener('keydown', (e) => {
      const list = items$();
      const at = list.indexOf(document.activeElement);
      let next = -1;
      if (e.key === 'ArrowDown') next = (at + 1) % list.length;
      else if (e.key === 'ArrowUp') next = at <= 0 ? list.length - 1 : at - 1;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      if (next >= 0 && list[next]) {
        e.preventDefault();
        list[next].focus();
      }
    });

    // Fit the widget to the items: no blank space below, measured before
    // the first paint.
    const height = Math.ceil(wrap.scrollHeight) + MENU_BORDER;
    if (hasBridge) chrome.send('ass.popover.resize', [{ width: MENU_WIDTH, height }]);
    requestAnimationFrame(() => wrap.focus({ preventScroll: true }));
  }

  function pickMenu(x) {
    if (x.disabled) return;
    // A tab menu acts only while the strip has the shape it was opened on.
    if (menuSpec.shape !== null && (!state || stripShape(state) !== menuSpec.shape)) {
      close();
      return;
    }
    act(x.method, x.payload);
  }

  // ====================================================================
  // Start
  // ====================================================================
  let built = false;

  // A menu needs no state to draw: it is built at once, before any push.
  if (kind === 'menu') {
    built = true;
    buildMenu();
  }

  function receive(raw) {
    state = normalize(raw);
    if (!built) {
      built = true;
      if (kind === 'space-new' || kind === 'space-edit') buildSpaceForm();
      else if (kind === 'site') buildSite();
      else if (kind === 'ram') buildRam();
      else close();
      return;
    }
    // Live pushes refresh what holds no typing: the form keeps its fields.
    if (form) renderProfiles();
    if (site) renderSite();
    if (ram) renderRam();
  }

  function sampleState() {
    const t = (index, spaceId, title, host, ramMb, extra = {}) => ({
      index, spaceId, title, host, url: `https://${host}/`, pinned: false, active: false,
      isLoading: false, isAudible: false, isMuted: false, isDiscarded: false, isAgent: false,
      isBlankStart: false, ramMb, favicon: '', ...extra,
    });
    const empty = query.get('empty') === '1';
    const tabs = empty
      ? [t(0, 'personal', 'New Tab', '', 130, { url: 'ass://start', isBlankStart: true, active: true })]
      : [
        t(0, 'personal', 'Chromium Code Search', 'source.chromium.org', 142, { active: true }),
        t(1, 'personal', 'Lo-fi radio — live', 'www.youtube.com', 238, { isAudible: true }),
        t(2, 'personal', 'Rust reference: ownership', 'doc.rust-lang.org', 54),
        t(3, 'work', 'Quarterly plan', 'docs.example', 88),
        t(4, 'research', 'Weekend reading list', 'reader.example', 0, { isDiscarded: true }),
      ];
    return {
      activeSpaceId: 'personal',
      spaces: [
        { id: 'personal', name: 'Personal', icon: 'circle', profileLabel: 'Personal', themeId: 'inherit' },
        { id: 'work', name: 'Work', icon: 'briefcase', profileLabel: 'Work', themeId: 'custom', customInk: '#1a1714', customGround: '#f5efe6' },
        { id: 'research', name: 'Research', icon: 'spark', profileLabel: 'Personal', themeId: 'blueprint' },
      ],
      profiles: ['Personal', 'Work'],
      tabs,
      totalRamMb: tabs.reduce((n, x) => n + (x.isBlankStart ? 0 : x.ramMb), 0),
      shieldLevel: 'standard',
      shieldBlockedCount: empty ? 0 : (Number.parseInt(query.get('blocked') || '4', 10) || 0),
      addressDisplay: empty ? '' : 'source.chromium.org/chromium',
      addressEdit: empty ? '' : `${query.get('insecure') === '1' ? 'http' : 'https'}://source.chromium.org/chromium/chromium/src`,
      isInsecure: query.get('insecure') === '1',
      activeAssHost: '',
      // `?ext=0` previews the empty state. The loopback page cannot load
      // `chrome://extension-icon`, so these show their initials.
      extensions: query.get('ext') === '0' || empty
        ? []
        : [
          { id: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa', name: 'Password Manager', shortName: 'Passwords', pinned: true },
          { id: 'cjpalhdlnbpafiamejdnhcphjbkeiagm', name: 'Content Blocker', shortName: 'Blocker', pinned: true },
          { id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', name: 'Dark Reader', shortName: 'Dark Reader', pinned: false },
        ],
      sitePermissions: empty
        ? {}
        : {
          host: 'source.chromium.org',
          origin: 'https://source.chromium.org',
          camera: 'ask',
          mic: 'ask',
          location: 'block',
          notifications: 'ask',
          popups: 'block',
        },
    };
  }

  if (hasBridge && api) {
    api.addWebUIListener('ass-theme-changed', (theme) => api.apply(theme));
    api.addWebUIListener('ass-chrome-state', receive);
    api.sendWithPromise('ass.getTheme').then((theme) => api.apply(theme)).catch(() => {});
    api.sendWithPromise('ass.chrome.getState').then(receive).catch(() => close());
  } else {
    const tone = query.get('tone');
    if (api && (tone === 'light' || tone === 'dark')) api.apply({ ...api.DEFAULT, tone });
    receive(sampleState());
  }
})();
