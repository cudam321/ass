// ass://library — Library: Spaces, History, Bookmarks, Downloads, Extensions.
//
// Opened by AssModalWidget as ass://library/?modal=1&tab=<section>, or as a
// tab. Every section loads the first time it is shown; the Spaces snapshot
// loads at start, since every detail pane offers "Open in Space".
//
// Registered messages on this page (promise unless noted):
//   ass.getTheme; ass.closeSelf and ass.start.openPage [{page}] (no reply).
//   ass.library.listSpaces -> {isPrivate, activeSpaceId, spaces, profiles};
//   switchSpace {id}, activateTab {index}, createSpace {name, icon?,
//   profileLabel?}, moveTabToSpace {index, spaceId} and closeTab {index}
//   answer with the same snapshot (switchSpace and activateTab also close
//   the modal).
//   ass.library.peekUrl [{url, spaceId?}] (no reply; http(s) only, opens the
//   address in Peek and closes the modal), ass.library.openUrlInSpace
//   [{url, spaceId, newTab}] (no reply; http(s) and file only) and
//   ass.library.close [] (no reply; closes the modal, or this tab).
//   ass.history.query {query, maxCount} -> {entries, isPrivate, hasMore};
//   deleteItem {url, visitTimeMs} and clearAll {range} -> {ok};
//   ass.history.open [{url, newTab}] (no reply).
//   ass.downloads.list and open / reveal / pause / resume / cancel / remove
//   {id} and clearCompleted -> {items}.
//   ass.extensions.list, setEnabled {id, enabled}, setPinned {id, pinned},
//   uninstall {id} -> {extensions, storeUrl}; ass.extensions.openStore (no
//   reply, opens the Chrome Web Store in a tab and closes the modal).
//   ass.bookmarks.list {query} and remove {id, query} -> {items};
//   ass.bookmarks.open [{url, newTab}] (no reply).
// Listeners: 'ass-theme-changed', 'ass-spaces-changed' (snapshot),
// 'ass-history-changed' (true), 'ass-downloads-changed' (snapshot).
//
// Opened outside ass (no chrome.send) every section shows sample data;
// ?tab=… picks the section and ?tone=light|dark the tone.

(() => {
  'use strict';

  const live = typeof chrome !== 'undefined' && typeof chrome.send === 'function';
  const params = new URLSearchParams(location.search);
  const isFull = params.get('full') === '1';
  document.documentElement.dataset.full = String(isFull);
  if (isFull) {
    const frame = document.querySelector('.sh-frame');
    if (frame) frame.removeAttribute('role');
  }
  const mountTs = performance.now();
  const $ = (id) => document.getElementById(id);
  const send = (method, ...args) => assTheme.sendWithPromise(method, ...args);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TABS = ['spaces', 'history', 'bookmarks', 'downloads', 'extensions'];
  const CONFIRM_MS = 4000;
  const DEBOUNCE_MS = 120;
  const MAX_SPACES = 12;
  const HISTORY_MAX = 250;
  const TAB_DRAG_TYPE = 'application/x-ass-library-tab';

  if (!live) {
    const tone = params.get('tone');
    if (tone === 'light' || tone === 'dark') assTheme.apply({ ...assTheme.DEFAULT, tone });
  }

  // ---- Helpers ---------------------------------------------------------------
  const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const isWeb = (url) => /^https?:\/\//i.test(url);
  const canOpenInSpace = (url) => /^(https?|file):\/\//i.test(url);

  const el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (className, text) => {
    const b = el('button', className, text);
    b.type = 'button';
    return b;
  };

  // Icons are [tag, attributes] parts on a 16 px grid.
  function svg(parts) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of parts) {
      const p = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, String(v));
      s.append(p);
    }
    return s;
  }
  const ICON = {
    close: [['path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }]],
    arrow: [['path', { d: 'M6 3.8 10.2 8 6 12.2' }]],
    file: [['path', { d: 'M4 2.6h4.9l3.1 3.1v7.7H4Z' }], ['path', { d: 'M8.8 2.6v3.2H12' }]],
    warn: [['path', { d: 'M8 2.8 13.6 12.6H2.4Z' }], ['path', { d: 'M8 6.6v2.6M8 11h0' }]],
    pin: [['path', { d: 'M6.8 2.5v4L5 9h6L9.2 6.5v-4z' }], ['path', { d: 'M6 2.5h4M8 9v4.5' }]],
    peek: [['path', { d: 'M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8Z' }], ['circle', { cx: 8, cy: 8, r: 2 }]],
    copy: [['rect', { x: 5.5, y: 5.5, width: 7.5, height: 7.5, rx: 1.5 }], ['path', { d: 'M3 10.2V4.5A1.5 1.5 0 0 1 4.5 3h5.7' }]],
    open: [['path', { d: 'M9 3h4v4M13 3 7.5 8.5M11.5 9.5v2.8a.9.9 0 0 1-.9.9H3.7a.9.9 0 0 1-.9-.9V5.4a.9.9 0 0 1 .9-.9h2.8' }]],
    trash: [['path', { d: 'M3 4.5h10M6.4 4.5V3.2h3.2v1.3M4.4 4.5l.6 8.3h6l.6-8.3' }]],
    clock: [['circle', { cx: 8, cy: 8, r: 5.5 }], ['path', { d: 'M8 5v3.2l2.1 1.3' }]],
    bookmark: [['path', { d: 'M4.5 2.8h7v10.4L8 10.6l-3.5 2.6Z' }]],
    download: [['path', { d: 'M8 2.8v7.4M4.9 7.3 8 10.4l3.1-3.1M3 13.2h10' }]],
  };

  // The 36 Space icons, copied from webui/chrome/chrome.js (also in
  // webui/popover/popover.js and webui/cmdk/cmdk.js): [id, label, parts].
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
  const SPACE_ICONS = new Map(SPACE_ICON_LIST.map(([id, , parts]) => [id, parts]));
  const SPACE_ICON_ALIASES = { spark: 'sparkle' };

  function letterOf(text) {
    const base = str(text).replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '');
    const ch = Array.from(base.replace(/[^\p{L}\p{N}]/gu, ''))[0];
    return (ch || '?').toUpperCase();
  }

  // A site icon chip: the first image that loads of `sources` (a data: icon,
  // then chrome://favicon2 at 2x), over the site's letter. `size` is '',
  // 'small' or 'large'.
  function chip(sources, letter, size) {
    const c = el('span', 'lib-chip' + (size ? ' ' + size : ''));
    c.setAttribute('aria-hidden', 'true');
    c.append(document.createTextNode(letter));
    const list = sources.filter((s) => s.startsWith('data:image/') || s.startsWith('chrome://favicon2/'));
    const next = () => {
      const src = list.shift();
      if (!src) {
        c.classList.remove('has-img');
        return;
      }
      const img = el('img');
      img.alt = '';
      img.decoding = 'async';
      img.width = 16;
      img.height = 16;
      img.addEventListener('load', () => c.classList.add('has-img'), { once: true });
      img.addEventListener('error', () => {
        c.classList.remove('has-img');
        img.remove();
        next();
      }, { once: true });
      c.classList.remove('has-img');
      c.append(img);
      img.src = src;
    };
    next();
    return c;
  }

  // A file's type badge: its extension, or a page outline.
  function badge(filename, size) {
    const dot = filename.lastIndexOf('.');
    const ext = dot > 0 && dot < filename.length - 1 ? filename.slice(dot + 1) : '';
    const b = el('span', 'lib-chip lib-badge' + (size ? ' ' + size : ''));
    b.setAttribute('aria-hidden', 'true');
    if (/^[a-z0-9]{1,4}$/i.test(ext)) b.textContent = ext.toUpperCase();
    else b.append(svg(ICON.file));
    return b;
  }

  // Rebuilds `container` with `nodes`, keeping the keyboard on the control
  // with the same data-key if it is still there, and the scroll position of
  // `scroller` (emptying the container would otherwise reset it).
  function replaceKeepingFocus(container, nodes, scroller) {
    const active = document.activeElement;
    const key = active && container.contains(active) ? active.dataset.key : '';
    const top = scroller ? scroller.scrollTop : 0;
    const left = scroller ? scroller.scrollLeft : 0;
    container.replaceChildren(...nodes);
    if (scroller) {
      scroller.scrollTop = top;
      scroller.scrollLeft = left;
    }
    if (!key) return;
    const again = [...container.querySelectorAll('[data-key]')].find((n) => n.dataset.key === key);
    if (again) again.focus({ preventScroll: true });
  }

  function showEmpty(prefix, title, text) {
    const box = $(prefix + '-empty');
    box.hidden = !title;
    $(prefix + '-empty-title').textContent = title || '';
    $(prefix + '-empty-text').textContent = text || '';
    $(prefix + '-empty-text').hidden = !text;
  }

  function setCount(id, text) {
    const n = $(id);
    n.hidden = !text;
    n.textContent = text || '';
  }

  // A filter row under the search field, opened by its toggle button.
  function wireTools(opener, panel) {
    const close = () => {
      if (panel.hidden) return false;
      panel.hidden = true;
      opener.setAttribute('aria-expanded', 'false');
      return true;
    };
    opener.addEventListener('click', () => {
      if (!panel.hidden) return close();
      panel.hidden = false;
      opener.setAttribute('aria-expanded', 'true');
      return true;
    });
    return close;
  }

  // ---- Status chip ------------------------------------------------------------
  const status = $('status');
  let statusTimer = 0;
  function setStatus(state, text) {
    clearTimeout(statusTimer);
    status.hidden = false;
    status.dataset.state = state;
    status.textContent = text;
    status.title = text;
    if (state !== 'error' && state !== 'saving') statusTimer = setTimeout(() => (status.hidden = true), 1800);
  }
  const failed = (what, reason) => setStatus('error', what + ': ' + String(reason));
  const preview = (what) => setStatus('preview', 'Preview only · ' + what);

  // ---- Sample data for the standalone preview ---------------------------------
  // Samples carry no icons: chrome://favicon2 does not load outside ass, and
  // rows then show their letter, as they do for a site without one.
  const hostOf = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch (_) {
      return '';
    }
  };
  let sampleIndex = 0;
  const sampleTab = (title, url, extra = {}) => ({
    index: sampleIndex++, title, url, host: hostOf(url), pinned: false, active: false, ...extra,
  });
  const SAMPLE_SPACES = {
    isPrivate: false,
    activeSpaceId: 'work',
    profiles: ['Personal', 'Work'],
    spaces: [
      { id: 'personal', name: 'Personal', icon: 'circle', profileLabel: 'Personal', themeId: 'inherit', tabs: [
        sampleTab('Inbox', 'https://mail.example.com/inbox', { pinned: true }),
        sampleTab('Calendar', 'https://calendar.example.com/', { pinned: true }),
        sampleTab('Hacker News', 'https://news.ycombinator.com/'),
        sampleTab('10-day forecast — Weather', 'https://weather.com/weather/tenday/'),
        sampleTab('The Rust Programming Language', 'https://doc.rust-lang.org/book/'),
      ] },
      { id: 'work', name: 'Work', icon: 'briefcase', profileLabel: 'Work', themeId: 'inherit', tabs: [
        sampleTab('Pull requests · ass-browser/ass', 'https://github.com/ass-browser/ass/pulls', { pinned: true }),
        sampleTab('Linear — Inbox', 'https://linear.app/ass/inbox', { pinned: true }),
        sampleTab('Chromium Code Search', 'https://source.chromium.org/chromium/chromium/src', { active: true }),
        sampleTab('views::Widget class reference', 'https://chromium.googlesource.com/chromium/src/+/main/ui/views/widget/'),
        sampleTab('CSS color-mix() — MDN', 'https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix'),
        sampleTab('Trusted Types — web.dev', 'https://web.dev/articles/trusted-types'),
        sampleTab('Figma — ass shell UI', 'https://www.figma.com/design/ass-shell'),
      ] },
      { id: 'research', name: 'Research', icon: 'spark', profileLabel: 'Personal', themeId: 'inherit', tabs: [
        sampleTab('Apple Human Interface Guidelines', 'https://developer.apple.com/design/human-interface-guidelines/'),
        sampleTab('docs.rs — tokio', 'https://docs.rs/tokio/latest/tokio/'),
      ] },
      { id: 'reading', name: 'Reading', icon: 'book', profileLabel: 'Personal', themeId: 'inherit', tabs: [] },
    ],
  };
  const sampleVisit = (group, timeLabel, title, url, extra = {}) => ({
    url, title, host: hostOf(url), group, timeLabel,
    dateLabel: { today: 'Today', yesterday: 'Yesterday' }[group] || extra.dateLabel || '',
    groupLabel: '', visitCount: 1, ...extra,
  });
  const SAMPLE_HISTORY = [
    sampleVisit('today', '5:18 AM', 'Pull requests · ass-browser/ass', 'https://github.com/ass-browser/ass/pulls'),
    sampleVisit('today', '5:02 AM', 'CSS color-mix() — MDN', 'https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix'),
    sampleVisit('today', '4:47 AM', 'Trusted Types — web.dev', 'https://web.dev/articles/trusted-types'),
    sampleVisit('today', '4:31 AM', 'Linear — Inbox', 'https://linear.app/ass/inbox'),
    sampleVisit('yesterday', '11:58 PM', 'The Rust Programming Language', 'https://doc.rust-lang.org/book/'),
    sampleVisit('yesterday', '9:40 PM', 'Hacker News', 'https://news.ycombinator.com/'),
    sampleVisit('yesterday', '2:03 PM', '', 'https://example.com/untitled'),
    sampleVisit('earlier', '8:22 PM', 'Apple Human Interface Guidelines', 'https://developer.apple.com/design/human-interface-guidelines/', { dateLabel: 'Nov 29' }),
    sampleVisit('earlier', '10:44 AM', 'Figma — ass shell UI', 'https://www.figma.com/design/ass-shell', { dateLabel: 'Nov 27' }),
  ].map((e, i) => ({ ...e, visitTimeMs: 1764570000000 - i * 3600000 }));
  const MB = 1e6;
  const SAMPLE_DOWNLOADS = [
    { id: 1, filename: 'Docker.dmg', url: 'https://desktop.docker.com/mac/main/arm64/Docker.dmg', state: 'in_progress', receivedBytes: 31.2 * MB, totalBytes: 84.2 * MB, speedBytesPerSec: 1.4 * MB, timeLabel: '5:21 AM', dateLabel: 'Today' },
    { id: 2, filename: 'design-assets-v4.zip', url: 'https://www.figma.com/exports/design-assets-v4.zip', state: 'paused', receivedBytes: 38.5 * MB, totalBytes: 121 * MB, canResume: true, timeLabel: '5:12 AM', dateLabel: 'Today' },
    { id: 3, filename: 'Rust Programming Language (2nd ed).pdf', url: 'https://doc.rust-lang.org/book/book.pdf', state: 'complete', receivedBytes: 6.3 * MB, totalBytes: 6.3 * MB, canOpen: true, canShowInFolder: true, timeLabel: '5:18 AM', dateLabel: 'Today' },
    { id: 4, filename: 'installer-helper.pkg', url: 'http://files.example-mirror.net/installer-helper.pkg', state: 'complete', receivedBytes: 2.1 * MB, totalBytes: 2.1 * MB, canOpen: true, canShowInFolder: true, isDangerous: true, dangerLabel: 'This file may harm your Mac', timeLabel: '3:47 AM', dateLabel: 'Today' },
    { id: 5, filename: 'node-v24.1.0.pkg', url: 'https://nodejs.org/dist/v24.1.0/node-v24.1.0.pkg', state: 'interrupted', receivedBytes: 41 * MB, totalBytes: 76 * MB, canResume: true, interruptReason: 'Network error', timeLabel: '7:30 PM', dateLabel: 'Yesterday' },
    { id: 6, filename: 'ubuntu-26.04-desktop-arm64.iso', url: 'https://releases.ubuntu.com/26.04/ubuntu-26.04-desktop-arm64.iso', state: 'cancelled', receivedBytes: 120 * MB, totalBytes: 5800 * MB, timeLabel: 'Nov 29', dateLabel: 'Nov 29' },
  ].map((d, i) => ({ host: hostOf(d.url), percent: d.totalBytes > 0 ? Math.round((d.receivedBytes / d.totalBytes) * 100) : -1, startTimeMs: 1764570000000 - i * 600000, ...d }));
  const SAMPLE_EXTENSIONS = [
    { id: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa', name: '1Password – Password Manager', shortName: '1Password', version: '8.11.16.27', description: 'Sign in to sites, generate passwords and store secure information.', enabled: true, pinned: true, mayDisable: true },
    { id: 'ddkjiahejlhfcafbddmgiahcphecmpfh', name: 'uBlock Origin Lite', shortName: 'uBlock Origin Lite', version: '2025.1124.1530', description: 'A permission-less content blocker. Blocks ads, trackers, miners and more.', enabled: true, pinned: false, mayDisable: true },
    { id: 'fmkadmapgofadopljbjfkapdkoienihi', name: 'React Developer Tools', shortName: 'React DevTools', version: '6.1.5', description: 'Adds React debugging tools to the Chrome Developer Tools.', enabled: false, pinned: false, mayDisable: true },
  ];
  const sampleMark = (id, title, url, folder) => ({ id, title, url, host: hostOf(url), folder });
  const SAMPLE_BOOKMARKS = [
    sampleMark('11', 'Chromium Code Search', 'https://source.chromium.org/chromium/chromium/src', 'Engineering'),
    sampleMark('12', 'The Rust Programming Language', 'https://doc.rust-lang.org/book/', 'Engineering'),
    sampleMark('13', 'Apple Human Interface Guidelines', 'https://developer.apple.com/design/human-interface-guidelines/', 'Design'),
    sampleMark('14', 'Hacker News', 'https://news.ycombinator.com/', 'Bookmarks bar'),
    sampleMark('15', 'MDN Web Docs', 'https://developer.mozilla.org/', 'Bookmarks bar'),
  ];

  // ---- Address actions shared by every detail pane ------------------------------
  // The last Spaces snapshot, for the "Open in Space" pickers.
  let currentSpaces = null;
  const spaceName = (id) => {
    const s = currentSpaces && currentSpaces.spaces.find((x) => x.id === id);
    return s ? s.name : id;
  };

  function peek(url, spaceId) {
    if (!isWeb(url)) return;
    if (!live) {
      preview('opens in Peek');
      return;
    }
    chrome.send('ass.library.peekUrl', [spaceId ? { url, spaceId } : { url }]);
  }

  function openInSpace(url, spaceId) {
    if (!canOpenInSpace(url) || !spaceId) return;
    if (!live) {
      preview('opens in ' + spaceName(spaceId));
      return;
    }
    chrome.send('ass.library.openUrlInSpace', [{ url, spaceId, newTab: true }]);
  }

  function copyUrl(url) {
    const clip = navigator.clipboard;
    if (!url || !clip || typeof clip.writeText !== 'function') {
      failed('Not copied', 'no clipboard');
      return;
    }
    clip.writeText(url).then(
      () => setStatus('saved', 'Address copied'),
      (reason) => failed('Not copied', reason && reason.message ? reason.message : reason),
    );
  }

  function fillSpaceSelect(sel) {
    const snap = currentSpaces && !currentSpaces.isPrivate ? currentSpaces : null;
    const spaces = snap ? snap.spaces : [];
    const keep = sel.value;
    sel.replaceChildren(...spaces.map((s) => {
      const o = el('option', '', s.active ? s.name + ' (current)' : s.name);
      o.value = s.id;
      return o;
    }));
    const ids = spaces.map((s) => s.id);
    if (ids.includes(keep)) sel.value = keep;
    else if (snap && ids.includes(snap.activeSpaceId)) sel.value = snap.activeSpaceId;
  }

  function refreshSpaceSelects() {
    for (const sel of document.querySelectorAll('select.lib-space-select')) {
      fillSpaceSelect(sel);
      if (sel._sync) sel._sync();
    }
  }

  const actionButton = (label, parts, onClick, solid) => {
    const b = button('sh-btn' + (solid ? ' solid' : ''));
    if (parts) b.append(svg(parts));
    b.append(document.createTextNode(label));
    b.addEventListener('click', onClick);
    return b;
  };

  // The calm card on the right: icon tile, title, host, then the parts.
  function detailCard(iconNode, title, host) {
    const root = el('article', 'lib-card');
    const head = el('header', 'lib-card-head');
    const id = el('div', 'lib-card-id');
    const t = el('h2', 'lib-card-title', title);
    const h = el('p', 'lib-card-host', host);
    h.hidden = !host;
    id.append(t, h);
    head.append(iconNode, id);
    root.append(head);
    return { root, title: t, host: h };
  }

  function urlBox(url) {
    const b = el('div', 'lib-url', url);
    b.setAttribute('role', 'note');
    b.setAttribute('aria-label', 'Address');
    b.hidden = !url;
    return b;
  }

  function factList(rows) {
    const dl = el('dl', 'lib-facts');
    const dd = {};
    for (const [key, label, value] of rows) {
      const dt = el('dt', '', label);
      const d = el('dd', 'num', value);
      dd[key] = { dt, dd: d };
      dl.append(dt, d);
    }
    return { dl, dd };
  }
  const setFact = (f, key, value) => {
    f.dd[key].dd.textContent = value;
    f.dd[key].dt.hidden = f.dd[key].dd.hidden = !value;
  };

  // "Open in Space": a picker of this window's Spaces and a button.
  function spaceRow(getUrl) {
    const row = el('div', 'lib-card-space');
    const sel = el('select', 'sh-input lib-select lib-space-select');
    sel.setAttribute('aria-label', 'Space to open it in');
    const go = actionButton('Open', ICON.arrow, () => openInSpace(getUrl(), sel.value));
    go.setAttribute('aria-label', 'Open in the chosen Space');
    row.append(el('span', 'lib-card-space-label', 'Open in Space'), sel, go);
    sel._sync = () => {
      const ok = canOpenInSpace(getUrl()) && sel.options.length > 0;
      sel.disabled = go.disabled = !ok;
      go.title = ok ? '' : sel.options.length ? 'This address cannot open in a Space.' : 'No Spaces in this window.';
    };
    fillSpaceSelect(sel);
    sel._sync();
    return row;
  }

  function detailEmpty(parts, title, text) {
    const box = el('div', 'lib-detail-empty');
    box.append(svg(parts), el('h2', '', title));
    if (text) box.append(el('p', 'sh-dim', text));
    return box;
  }

  // ---- Lists with a selection (History, Bookmarks, Downloads) ------------------
  // One option is selected and shown on the right. Up, Down, Home and End move
  // the selection; Enter, a double-click, Cmd-click or a middle click open it.
  function option(key, chipNode, name, sub, end) {
    const o = button('lib-item');
    o.setAttribute('role', 'option');
    o.setAttribute('aria-selected', 'false');
    o.tabIndex = -1;
    o.dataset.item = key;
    o.dataset.key = 'opt:' + key;
    const text = el('span', 'lib-text');
    text.append(el('span', 'lib-name', name), el('span', 'lib-sub', sub));
    o.append(chipNode, text);
    if (end) o.append(end);
    return o;
  }

  function optionGroup(id, label, nodes) {
    const g = el('div', 'lib-group');
    g.setAttribute('role', 'group');
    const head = el('div', 'lib-group-head');
    head.setAttribute('aria-hidden', 'true');
    const h = el('h2', '', label);
    h.id = id;
    g.setAttribute('aria-labelledby', id);
    head.append(h, el('span', 'lib-group-n num', String(nodes.length)));
    const box = el('div', 'lib-options');
    box.append(...nodes);
    g.append(head, box);
    return g;
  }

  function markSelected(list, key) {
    const all = [...list.querySelectorAll('[role="option"]')];
    let any = false;
    for (const o of all) {
      const on = o.dataset.item === key;
      any = any || on;
      o.classList.toggle('is-selected', on);
      o.setAttribute('aria-selected', String(on));
      o.tabIndex = on ? 0 : -1;
    }
    if (!any && all[0]) all[0].tabIndex = 0;
  }

  function focusSelected(list) {
    const o = list.querySelector('[role="option"][aria-selected="true"]') || list.querySelector('[role="option"]');
    if (o) o.focus();
  }

  function wireListbox(list, select, open) {
    const at = (e) => {
      const o = e.target.closest && e.target.closest('[role="option"]');
      return o && list.contains(o) ? o : null;
    };
    list.addEventListener('click', (e) => {
      const o = at(e);
      if (!o) return;
      select(o.dataset.item);
      if (e.metaKey || e.ctrlKey) {
        open(o.dataset.item, true);
      } else if (document.documentElement.dataset.layout === 'drawer') {
        open(o.dataset.item, false);
      }
    });
    list.addEventListener('dblclick', (e) => {
      if (document.documentElement.dataset.layout === 'drawer') return;
      const o = at(e);
      if (o && !e.metaKey && !e.ctrlKey) open(o.dataset.item, false);
    });
    list.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    list.addEventListener('auxclick', (e) => {
      const o = at(e);
      if (!o || e.button !== 1) return;
      e.preventDefault();
      open(o.dataset.item, true);
    });
    list.addEventListener('keydown', (e) => {
      const all = [...list.querySelectorAll('[role="option"]')];
      const i = all.indexOf(e.target);
      if (i < 0) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        open(all[i].dataset.item, e.metaKey || e.ctrlKey);
        return;
      }
      let j = -1;
      if (e.key === 'ArrowDown') j = Math.min(i + 1, all.length - 1);
      else if (e.key === 'ArrowUp') j = Math.max(i - 1, 0);
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = all.length - 1;
      if (j < 0) return;
      e.preventDefault();
      select(all[j].dataset.item);
      all[j].focus();
      all[j].scrollIntoView({ block: 'nearest' });
    });
  }

  // ---- Sections ---------------------------------------------------------------
  // Each section: { load(), escape() -> bool, loaded() -> bool }.
  const sections = {};
  let current = '';

  // ============================================================================
  // Spaces: one column per Space; a tab drags between columns
  // ============================================================================
  sections.spaces = (() => {
    let snap = null;
    let seq = 0;
    let applied = 0;
    let creating = false;
    let previewSnap = JSON.parse(JSON.stringify(SAMPLE_SPACES));
    // The tab being dragged, and a snapshot that came meanwhile: rebuilding
    // the board mid-drag would remove the node the drag started from.
    let dragging = null;
    let deferred = null;
    const board = $('spaces');

    function normalize(res) {
      if (!res || !Array.isArray(res.spaces)) return null;
      return {
        isPrivate: res.isPrivate === true,
        activeSpaceId: str(res.activeSpaceId),
        profiles: Array.isArray(res.profiles) ? res.profiles.filter((p) => typeof p === 'string' && p) : [],
        spaces: res.spaces
          .filter((s) => s && typeof s.id === 'string' && s.id)
          .map((s) => ({
            id: s.id,
            name: str(s.name) || s.id,
            icon: str(s.icon),
            profileLabel: str(s.profileLabel),
            active: s.active === true || s.id === res.activeSpaceId,
            tabs: (Array.isArray(s.tabs) ? s.tabs : [])
              .filter((t) => t && Number.isInteger(t.index))
              .map((t) => ({
                index: t.index,
                pinId: str(t.pinId),
                dormant: t.dormant === true,
                title: str(t.title) || str(t.host) || str(t.url) || 'Tab',
                url: str(t.url),
                host: str(t.host),
                pinned: t.pinned === true,
                active: t.active === true,
                favicon: str(t.favicon),
                favicon2Url: str(t.favicon2Url),
              })),
          })),
      };
    }

    function commit(next, at) {
      applied = at;
      snap = next;
      currentSpaces = next;
      render();
      refreshSpaceSelects();
    }

    function adopt(res, at) {
      const next = normalize(res);
      if (!next) return false;
      if (at < applied) return true;
      if (dragging) {
        if (!deferred || at >= deferred.at) deferred = { next, at };
        return true;
      }
      commit(next, at);
      return true;
    }

    function spaceIcon(space) {
      const box = el('span', 'lib-space-ico');
      box.setAttribute('aria-hidden', 'true');
      const parts = SPACE_ICONS.get(SPACE_ICON_ALIASES[space.icon] || space.icon);
      if (parts) box.append(svg(parts));
      else box.textContent = letterOf(space.name);
      return box;
    }

    function tabRow(space, t) {
      const isCurrent = t.active && space.active;
      const keyId = t.pinId ? 'pin:' + t.pinId : String(t.index);
      const row = el('div', 'lib-tab-row');
      row.setAttribute('role', 'listitem');
      row.dataset.active = String(isCurrent);
      row.dataset.dormant = String(Boolean(t.dormant));
      row.draggable = !snap.isPrivate;

      const main = button('lib-tab-main');
      main.dataset.key = 'tab:' + keyId;
      main.title = t.title + (t.url ? '\n' + t.url : '');
      main.setAttribute(
        'aria-label',
        t.title + (t.host ? ', ' + t.host : '') + (t.pinned ? ', pinned' : '') + (t.dormant ? ', dormant' : '') + (isCurrent ? ', current tab' : ''),
      );
      main.append(chip([t.favicon, t.favicon2Url], letterOf(t.host || t.title), 'small'), el('span', 'lib-tab-title', t.title));
      if (t.dormant) {
        main.append(el('span', 'lib-pill', 'Dormant'));
      } else if (isCurrent) {
        const dot = el('span', 'lib-tab-dot');
        dot.setAttribute('aria-hidden', 'true');
        main.append(dot);
      }
      main.addEventListener('click', () => activateTab(t));

      const acts = el('div', 'lib-tab-acts');
      if (isWeb(t.url)) {
        const pk = button('icon-btn');
        pk.dataset.key = 'peek:' + keyId;
        pk.title = 'Peek';
        pk.setAttribute('aria-label', 'Peek ' + t.title);
        pk.append(svg(ICON.peek));
        pk.addEventListener('click', () => peek(t.url, space.id));
        acts.append(pk);
      }
      const x = button('icon-btn');
      x.dataset.key = 'close:' + keyId;
      x.title = t.dormant ? 'Remove pinned tab' : (t.pinned ? 'Unload pinned tab' : 'Close tab');
      x.setAttribute('aria-label', (t.dormant ? 'Remove ' : 'Close ') + t.title);
      x.append(svg(ICON.close));
      x.addEventListener('click', () => closeTab(t));
      acts.append(x);
      row.append(main, acts);

      row.addEventListener('dragstart', (e) => {
        dragging = { index: t.index, pinId: t.pinId || '', url: t.url, spaceId: space.id };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(TAB_DRAG_TYPE, t.pinId || String(t.index));
        row.classList.add('is-dragging');
      });
      row.addEventListener('dragend', endDrag);
      return row;
    }

    function column(space) {
      const col = el('section', 'lib-col');
      col.setAttribute('role', 'listitem');
      col.setAttribute('aria-label', space.name + ' Space');
      col.dataset.active = String(space.active);
      col.dataset.space = space.id;

      const head = el('header', 'lib-col-head');
      const text = el('div', 'lib-col-text');
      const meta = el('div', 'lib-col-meta');
      if (space.profileLabel) meta.append(el('span', 'lib-pill', space.profileLabel));
      const n = space.tabs.length;
      meta.append(el('span', 'num', n === 1 ? '1 tab' : n + ' tabs'));
      text.append(el('span', 'lib-col-name', space.name), meta);
      head.append(spaceIcon(space), text);
      if (space.active) {
        head.append(el('span', 'lib-pill ink', 'Active'));
      } else {
        const go = button('icon-btn lib-col-switch');
        go.dataset.key = 'switch:' + space.id;
        go.title = 'Switch to ' + space.name;
        go.setAttribute('aria-label', 'Switch to ' + space.name + (space.profileLabel ? ', profile ' + space.profileLabel : ''));
        go.disabled = snap.isPrivate;
        go.append(svg(ICON.arrow));
        go.addEventListener('click', () => switchSpace(space));
        head.append(go);
      }

      const body = el('div', 'lib-col-body');
      body.dataset.space = space.id;
      body.setAttribute('role', 'list');
      body.setAttribute('aria-label', 'Tabs in ' + space.name);
      const pinned = space.tabs.filter((t) => t.pinned);
      const rest = space.tabs.filter((t) => !t.pinned);
      for (const t of pinned) body.append(tabRow(space, t));
      if (pinned.length && rest.length) {
        const rule = el('div', 'lib-rule');
        rule.setAttribute('role', 'separator');
        body.append(rule);
      }
      for (const t of rest) body.append(tabRow(space, t));
      if (!n) body.append(el('div', 'lib-col-empty', snap.isPrivate ? 'No tabs' : 'Drop a tab here'));

      // A tab from another column moves into this Space.
      col.addEventListener('dragover', (e) => {
        if (!dragging || dragging.spaceId === space.id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        col.classList.add('is-drop-target');
      });
      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) col.classList.remove('is-drop-target');
      });
      col.addEventListener('drop', (e) => {
        if (!dragging || dragging.spaceId === space.id) return;
        e.preventDefault();
        const d = dragging;
        const fresh = deferred ? deferred.next : snap;
        endDrag();
        moveTab(d, space, fresh);
      });

      col.append(head, body);
      return col;
    }

    function endDrag() {
      if (!dragging) return;
      dragging = null;
      for (const n of board.querySelectorAll('.is-dragging, .is-drop-target')) n.classList.remove('is-dragging', 'is-drop-target');
      if (deferred) {
        const d = deferred;
        deferred = null;
        if (d.at >= applied) commit(d.next, d.at);
      }
    }
    // A drag whose row was removed sends its dragend nowhere; this one still ends it.
    document.addEventListener('dragend', endDrag);

    function render() {
      if (!snap) return;
      const spaces = snap.spaces;
      setCount('spaces-count', spaces.length ? String(spaces.length) : '');
      $('spaces-hint').hidden = snap.isPrivate || spaces.length < 2;
      const add = $('space-new');
      add.hidden = snap.isPrivate;
      add.disabled = spaces.length >= MAX_SPACES;
      add.title = add.disabled ? 'A window holds at most ' + MAX_SPACES + ' Spaces.' : 'New Space';
      if (snap.isPrivate || add.disabled) closeComposer(false);
      fillProfiles();
      // Each column keeps its scroll position across a snapshot.
      const tops = new Map([...board.querySelectorAll('.lib-col-body')].map((n) => [n.dataset.space, n.scrollTop]));
      replaceKeepingFocus(board, spaces.map(column), board);
      for (const n of board.querySelectorAll('.lib-col-body')) {
        if (tops.has(n.dataset.space)) n.scrollTop = tops.get(n.dataset.space);
      }
      showEmpty('spaces', spaces.length ? '' : 'No Spaces', '');
    }

    function previewTab(d) {
      for (const s of previewSnap.spaces) {
        const i = s.tabs.findIndex((t) => (d.pinId ? t.pinId === d.pinId : t.index === d.index));
        if (i >= 0) return { s, i };
      }
      return null;
    }

    function moveTab(d, space, fresh) {
      // The index/pinId was read at dragstart; a snapshot since may have moved tabs.
      const still = fresh && fresh.spaces.some((s) =>
        s.id === d.spaceId && s.tabs.some((t) => (d.pinId ? t.pinId === d.pinId : t.index === d.index && t.url === d.url)),
      );
      if (!still) {
        failed('Not moved', 'the tab changed while it was dragged');
        return;
      }
      if (!live) {
        const at = previewTab(d);
        if (at) {
          const [t] = at.s.tabs.splice(at.i, 1);
          previewSnap.spaces.find((s) => s.id === space.id).tabs.push({ ...t, active: false });
          adopt(previewSnap, ++seq);
        }
        preview('moved to ' + space.name + ', not saved');
        return;
      }
      const at = ++seq;
      const payload = { index: d.index, spaceId: space.id };
      if (d.pinId) payload.pinId = d.pinId;
      send('ass.library.moveTabToSpace', payload).then(
        (res) => {
          adopt(res, at);
          setStatus('saved', 'Moved to ' + space.name);
        },
        (reason) => failed('Not moved', reason),
      );
    }

    function closeTab(t) {
      if (!live) {
        const at = previewTab(t);
        if (at) at.s.tabs.splice(at.i, 1);
        adopt(previewSnap, ++seq);
        preview('closes “' + t.title + '”');
        return;
      }
      const at = ++seq;
      const payload = { index: t.index };
      if (t.pinId) payload.pinId = t.pinId;
      send('ass.library.closeTab', payload).then(
        (res) => adopt(res, at),
        (reason) => failed('Not closed', reason),
      );
    }

    function switchSpace(space) {
      if (!live) {
        previewSnap.activeSpaceId = space.id;
        adopt(previewSnap, ++seq);
        preview('switches to ' + space.name + ' and closes');
        return;
      }
      const at = ++seq;
      send('ass.library.switchSpace', { id: space.id }).then(
        (res) => adopt(res, at),
        (reason) => failed('Not switched', reason),
      );
    }

    function activateTab(t) {
      if (!live) {
        preview('shows “' + t.title + '” and closes');
        return;
      }
      const at = ++seq;
      if (t.pinId && (t.dormant || t.index < 0)) {
        send('ass.library.activatePin', { pinId: t.pinId }).then(
          (res) => adopt(res, at),
          (reason) => failed('Not shown', reason),
        );
        return;
      }
      send('ass.library.activateTab', { index: t.index }).then(
        (res) => adopt(res, at),
        (reason) => failed('Not shown', reason),
      );
    }

    // ---- New Space composer ----
    const composer = $('space-composer');
    const opener = $('space-new');
    const nameInput = $('space-name');
    const iconSelect = $('space-icon');
    const profileSelect = $('space-profile');
    const err = $('space-error');

    iconSelect.replaceChildren(...SPACE_ICON_LIST.map(([id, label]) => {
      const o = el('option', '', label);
      o.value = id;
      return o;
    }));

    function fillProfiles() {
      const labels = [...new Set(['Personal', ...(snap ? snap.profiles : []), ...(snap ? snap.spaces.map((s) => s.profileLabel) : [])].filter(Boolean))];
      const keep = profileSelect.value;
      profileSelect.replaceChildren(...labels.map((l) => {
        const o = el('option', '', l);
        o.value = l;
        return o;
      }));
      if (labels.includes(keep)) profileSelect.value = keep;
    }

    function openComposer() {
      if (opener.disabled || opener.hidden) return;
      composer.hidden = false;
      opener.setAttribute('aria-expanded', 'true');
      err.hidden = true;
      nameInput.value = '';
      iconSelect.value = 'circle';
      syncCreate();
      nameInput.focus();
    }
    function closeComposer(refocus) {
      if (composer.hidden) return false;
      composer.hidden = true;
      opener.setAttribute('aria-expanded', 'false');
      if (refocus && !opener.disabled) opener.focus();
      return true;
    }
    const syncCreate = () => ($('space-create').disabled = creating || !nameInput.value.trim());

    opener.addEventListener('click', () => (composer.hidden ? openComposer() : closeComposer(true)));
    $('space-cancel').addEventListener('click', () => closeComposer(true));
    nameInput.addEventListener('input', () => {
      err.hidden = true;
      syncCreate();
    });
    composer.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      if (!name || creating) return;
      const profileLabel = profileSelect.value || 'Personal';
      const icon = SPACE_ICONS.has(iconSelect.value) ? iconSelect.value : 'circle';
      if (!live) {
        const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + previewSnap.spaces.length;
        previewSnap.spaces.push({ id, name, icon, profileLabel, tabs: [] });
        previewSnap.activeSpaceId = id;
        closeComposer(true);
        adopt(previewSnap, ++seq);
        preview('Space not saved');
        return;
      }
      creating = true;
      syncCreate();
      const at = ++seq;
      send('ass.library.createSpace', { name, icon, profileLabel }).then(
        (res) => {
          creating = false;
          closeComposer(true);
          adopt(res, at);
          setStatus('saved', 'Created ' + name);
        },
        (reason) => {
          creating = false;
          syncCreate();
          const why = String(reason);
          err.textContent =
            why === 'space limit reached' ? 'A window holds at most ' + MAX_SPACES + ' Spaces.' :
            why === 'invalid space name' ? 'That name cannot be used.' :
            'Not created: ' + why;
          err.hidden = false;
          nameInput.focus();
        },
      );
    });

    function load() {
      if (!live) {
        adopt(previewSnap, ++seq);
        return;
      }
      const at = ++seq;
      send('ass.library.listSpaces').then(
        (res) => {
          if (!adopt(res, at)) failed('Could not load', 'no answer from the browser');
        },
        (reason) => failed('Could not load', reason),
      );
    }

    assTheme.addWebUIListener('ass-spaces-changed', (res) => adopt(res, ++seq));
    return { load, escape: () => closeComposer(true), loaded: () => !!snap };
  })();

  // ============================================================================
  // History
  // ============================================================================
  sections.history = (() => {
    const GROUPS = ['today', 'yesterday', 'earlier'];
    const GROUP_LABEL = { today: 'Today', yesterday: 'Yesterday', earlier: 'Earlier' };
    const filter = $('history-filter');
    const list = $('history-list');
    const detail = $('history-detail');
    const toolsOpen = $('history-tools-open');
    const bar = $('history-clear-bar');
    const opener = $('history-clear-open');
    const closeTools = wireTools(toolsOpen, $('history-tools'));
    let entries = [];
    let isPrivate = false;
    let hasMore = false;
    let loaded = false;
    let view = 'all';
    let range = 'hour';
    let shownQuery = '';
    let seq = 0;
    let timer = 0;
    let clearing = false;
    let shown = [];
    let selected = '';
    let detailKey = null;
    let previewData = SAMPLE_HISTORY.map((e) => ({ ...e }));
    const pending = new Set();
    const keyOf = (e) => e.url + '|' + e.visitTimeMs;

    function normalize(res) {
      const raw = res && Array.isArray(res.entries) ? res.entries : null;
      if (!raw) return null;
      return {
        isPrivate: res.isPrivate === true,
        hasMore: res.hasMore === true,
        entries: raw
          .filter((e) => e && typeof e.url === 'string' && e.url && Number.isFinite(e.visitTimeMs))
          .map((e) => ({
            url: e.url,
            title: str(e.title),
            host: str(e.host),
            visitTimeMs: e.visitTimeMs,
            group: GROUPS.includes(e.group) ? e.group : 'earlier',
            groupLabel: str(e.groupLabel),
            dateLabel: str(e.dateLabel),
            timeLabel: str(e.timeLabel),
            favicon2Url: str(e.favicon2Url),
          })),
      };
    }

    function run() {
      clearTimeout(timer);
      const q = filter.value.trim();
      const at = ++seq;
      const take = (res) => {
        const r = normalize(res);
        if (!r) return failed('Could not load', 'no answer from the browser');
        entries = r.entries;
        isPrivate = r.isPrivate;
        hasMore = r.hasMore;
        shownQuery = q;
        loaded = true;
        render();
      };
      if (!live) {
        const needle = q.toLowerCase();
        take({ entries: previewData.filter((e) => !needle || [e.title, e.url, e.host].some((s) => s.toLowerCase().includes(needle))) });
        return;
      }
      send('ass.history.query', { query: q, maxCount: HISTORY_MAX }).then(
        (res) => {
          if (at === seq) take(res);
        },
        (reason) => {
          if (at === seq) failed('Could not load', reason);
        },
      );
    }
    filter.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(run, DEBOUNCE_MS);
    });

    function open(e, newTab) {
      if (live) chrome.send('ass.history.open', [{ url: e.url, newTab }]);
      else preview(newTab ? 'opens in a new tab' : 'opens here');
    }
    const titleOf = (e) => e.title || e.host || e.url;
    const whenOf = (e) => [e.group === 'earlier' ? e.dateLabel : e.groupLabel || GROUP_LABEL[e.group], e.timeLabel].filter(Boolean).join(', ');

    function row(e) {
      const title = titleOf(e);
      const place = e.host || e.url;
      const o = option(keyOf(e), chip([e.favicon2Url], letterOf(e.host || e.url), 'small'), title,
        e.group === 'earlier' && e.dateLabel ? e.dateLabel + ' · ' + place : place, el('span', 'lib-time num', e.timeLabel));
      o.title = title + '\n' + e.url;
      o.setAttribute('aria-label', title + ', ' + place + (e.timeLabel ? ', ' + e.timeLabel : ''));
      return o;
    }

    function render() {
      if (!loaded) return;
      const all = isPrivate ? [] : entries.filter((e) => !pending.has(keyOf(e)));
      toolsOpen.disabled = isPrivate;
      if (isPrivate) closeTools();
      opener.disabled = clearing || isPrivate || (!shownQuery && all.length === 0);
      if (opener.disabled && !clearing) closeConfirm(false);

      const counts = { all: all.length, today: 0, yesterday: 0, earlier: 0 };
      for (const e of all) counts[e.group] += 1;
      for (const n of $('history-views').querySelectorAll('[data-n]')) n.textContent = String(counts[n.dataset.n]);
      for (const b of $('history-views').querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));

      shown = all.filter((e) => view === 'all' || e.group === view);
      const groups = [];
      for (const g of GROUPS) {
        const inGroup = shown.filter((e) => e.group === g);
        if (inGroup.length) groups.push(optionGroup('history-group-' + g, inGroup[0].groupLabel || GROUP_LABEL[g], inGroup.map(row)));
      }
      replaceKeepingFocus(list, groups, list.parentElement);
      $('history-more').hidden = !hasMore || shown.length === 0;

      if (isPrivate) showEmpty('history', 'Private window', 'Pages you visit in Private windows aren’t recorded to History.');
      else if (all.length === 0 && shownQuery) showEmpty('history', 'No history matches “' + shownQuery + '”', '');
      else if (all.length === 0) showEmpty('history', 'No browsing history yet', '');
      else if (shown.length === 0) showEmpty('history', view === 'earlier' ? 'No earlier visits' : 'No visits ' + GROUP_LABEL[view].toLowerCase(), '');
      else showEmpty('history', '', '');

      // In view order: group by group, as drawn.
      shown = GROUPS.flatMap((g) => shown.filter((e) => e.group === g));
      if (!shown.some((e) => keyOf(e) === selected)) selected = shown.length ? keyOf(shown[0]) : '';
      markSelected(list, selected);
      renderDetail();
    }

    function select(key) {
      selected = key;
      markSelected(list, key);
      renderDetail();
    }

    function renderDetail() {
      const e = shown.find((x) => keyOf(x) === selected);
      const key = e ? selected : '';
      if (key === detailKey) return;
      detailKey = key;
      if (!e) {
        detail.replaceChildren(detailEmpty(ICON.clock, 'Nothing selected', isPrivate ? '' : 'Pick a visit to see its address and open it.'));
        return;
      }
      const title = titleOf(e);
      const c = detailCard(chip([e.favicon2Url], letterOf(e.host || e.url), 'large'), title, e.host);
      const f = factList([['when', 'Visited', whenOf(e)], ['site', 'Site', e.host]]);
      setFact(f, 'when', whenOf(e));
      setFact(f, 'site', e.host);
      const acts = el('div', 'lib-card-actions');
      const pk = actionButton('Peek', ICON.peek, () => peek(e.url));
      pk.disabled = !isWeb(e.url);
      acts.append(
        actionButton('Open', null, () => open(e, false), true),
        actionButton('New tab', ICON.open, () => open(e, true)),
        pk,
        actionButton('Copy address', ICON.copy, () => copyUrl(e.url)),
        actionButton('Delete visit', ICON.trash, () => remove(e)),
      );
      c.root.append(urlBox(e.url), f.dl, acts, spaceRow(() => e.url));
      detail.replaceChildren(c.root);
    }

    wireListbox(list, select, (key, newTab) => {
      const e = shown.find((x) => keyOf(x) === key);
      if (e) open(e, newTab);
    });
    for (const b of $('history-views').querySelectorAll('[data-view]')) {
      b.addEventListener('click', () => {
        view = GROUPS.includes(b.dataset.view) ? b.dataset.view : 'all';
        render();
      });
    }

    function remove(e) {
      const key = keyOf(e);
      if (pending.has(key)) return;
      const hadFocus = detail.contains(document.activeElement);
      const i = shown.findIndex((x) => keyOf(x) === key);
      const next = shown[i + 1] || shown[i - 1];
      if (selected === key) selected = next ? keyOf(next) : '';
      pending.add(key);
      render();
      if (hadFocus) focusSelected(list);
      if (!live) {
        pending.delete(key);
        previewData = previewData.filter((x) => keyOf(x) !== key);
        entries = entries.filter((x) => keyOf(x) !== key);
        render();
        preview('not removed');
        return;
      }
      send('ass.history.deleteItem', { url: e.url, visitTimeMs: e.visitTimeMs }).then(
        () => {
          pending.delete(key);
          entries = entries.filter((x) => keyOf(x) !== key);
          render();
          setStatus('saved', 'Removed from history');
        },
        (reason) => {
          pending.delete(key);
          render();
          failed('Not removed', reason);
        },
      );
    }

    // Clear a time range: an inline question under the filters.
    const syncRanges = () => {
      for (const b of $('history-ranges').querySelectorAll('[data-range]')) b.setAttribute('aria-pressed', String(b.dataset.range === range));
    };
    function openConfirm() {
      if (opener.disabled) return;
      range = 'hour';
      syncRanges();
      bar.hidden = false;
      opener.setAttribute('aria-expanded', 'true');
      $('history-clear-cancel').focus();
    }
    function closeConfirm(refocus) {
      if (bar.hidden) return false;
      bar.hidden = true;
      opener.setAttribute('aria-expanded', 'false');
      if (refocus && !opener.disabled && !opener.closest('[hidden]')) opener.focus();
      return true;
    }
    opener.addEventListener('click', () => (bar.hidden ? openConfirm() : closeConfirm(true)));
    $('history-clear-cancel').addEventListener('click', () => closeConfirm(true));
    for (const b of $('history-ranges').querySelectorAll('[data-range]')) {
      b.addEventListener('click', () => {
        range = b.dataset.range;
        syncRanges();
      });
    }
    function setClearing(on) {
      clearing = on;
      bar.setAttribute('aria-busy', String(on));
      $('history-clear-go').disabled = on;
      $('history-clear-cancel').disabled = on;
      $('history-clear-go').textContent = on ? 'Clearing…' : 'Clear history';
    }
    $('history-clear-go').addEventListener('click', () => {
      if (clearing) return;
      if (!live) {
        const cutoff = { hour: 1, day: 4, week: 7, all: Infinity }[range];
        previewData = previewData.slice(Math.min(cutoff, previewData.length));
        closeConfirm(true);
        run();
        preview('nothing was cleared');
        return;
      }
      setClearing(true);
      setStatus('saving', 'Clearing…');
      send('ass.history.clearAll', { range }).then(
        () => {
          setClearing(false);
          closeConfirm(false);
          setStatus('saved', 'History cleared');
          run();
          (opener.disabled ? filter : opener).focus();
        },
        (reason) => {
          setClearing(false);
          failed('Not cleared', reason);
        },
      );
    });

    function escape(e) {
      if (!clearing && closeConfirm(true)) return true;
      if (closeTools()) {
        toolsOpen.focus();
        return true;
      }
      if (e.target === filter && filter.value) {
        filter.value = '';
        run();
        return true;
      }
      return false;
    }

    assTheme.addWebUIListener('ass-history-changed', () => {
      if (loaded) run();
    });
    return { load: run, escape, loaded: () => loaded };
  })();

  // ============================================================================
  // Bookmarks
  // ============================================================================
  sections.bookmarks = (() => {
    const filter = $('bookmarks-filter');
    const list = $('bookmarks-list');
    const detail = $('bookmarks-detail');
    const toolsOpen = $('bookmarks-tools-open');
    const closeTools = wireTools(toolsOpen, $('bookmarks-tools'));
    let items = [];
    let loaded = false;
    let shownQuery = '';
    let folder = '';
    let seq = 0;
    let timer = 0;
    let shown = [];
    let selected = '';
    let detailKey = null;
    let previewData = SAMPLE_BOOKMARKS.map((b) => ({ ...b }));
    const pending = new Set();
    const NO_FOLDER = 'Other bookmarks';

    function normalize(res) {
      const raw = res && Array.isArray(res.items) ? res.items : null;
      if (!raw) return null;
      return raw
        .filter((b) => b && typeof b.id === 'string' && b.id && typeof b.url === 'string' && b.url)
        .map((b) => ({
          id: b.id,
          title: str(b.title),
          url: b.url,
          host: str(b.host),
          folder: str(b.folder),
          favicon2Url: str(b.favicon2Url),
        }));
    }
    function take(res, q) {
      const next = normalize(res);
      if (!next) {
        failed('Could not load', 'no answer from the browser');
        return;
      }
      items = next;
      shownQuery = q;
      loaded = true;
      render();
    }

    function run() {
      clearTimeout(timer);
      const q = filter.value.trim();
      const at = ++seq;
      if (!live) {
        const needle = q.toLowerCase();
        take({ items: previewData.filter((b) => !needle || [b.title, b.url, b.folder].some((s) => s.toLowerCase().includes(needle))) }, q);
        return;
      }
      send('ass.bookmarks.list', { query: q }).then(
        (res) => {
          if (at === seq) take(res, q);
        },
        (reason) => {
          if (at === seq) failed('Could not load', reason);
        },
      );
    }
    filter.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(run, DEBOUNCE_MS);
    });

    const titleOf = (b) => b.title || b.host || b.url;
    function row(b) {
      const title = titleOf(b);
      const o = option(b.id, chip([b.favicon2Url], letterOf(b.host || b.url), 'small'), title, b.host || b.url);
      o.title = title + '\n' + b.url;
      o.setAttribute('aria-label', title + ', ' + (b.host || b.url) + (b.folder ? ', in ' + b.folder : ''));
      return o;
    }

    function open(b) {
      if (live) chrome.send('ass.bookmarks.open', [{ url: b.url, newTab: true }]);
      else preview('opens in a new tab');
    }

    function render() {
      if (!loaded) return;
      const visible = items.filter((b) => !pending.has(b.id));
      const folders = [...new Set(visible.map((b) => b.folder || NO_FOLDER))];
      if (folder && !folders.includes(folder)) folder = '';
      toolsOpen.hidden = folders.length < 2;
      if (toolsOpen.hidden) closeTools();
      replaceKeepingFocus($('bookmarks-folders'), ['', ...folders].map((f) => {
        const b = button('', f || 'All');
        b.dataset.key = 'folder:' + f;
        b.setAttribute('aria-pressed', String(f === folder));
        b.addEventListener('click', () => {
          folder = f;
          render();
        });
        return b;
      }));
      toolsOpen.setAttribute('aria-label', folder ? 'Folder: ' + folder : 'Filter by folder');

      const inView = visible.filter((b) => !folder || (b.folder || NO_FOLDER) === folder);
      const order = [];
      const by = new Map();
      for (const b of inView) {
        const f = b.folder || NO_FOLDER;
        if (!by.has(f)) {
          by.set(f, []);
          order.push(f);
        }
        by.get(f).push(b);
      }
      replaceKeepingFocus(list, order.map((f, i) => optionGroup('bookmarks-group-' + i, f, by.get(f).map(row))), list.parentElement);
      shown = order.flatMap((f) => by.get(f));

      if (shown.length) showEmpty('bookmarks', '', '');
      else if (shownQuery) showEmpty('bookmarks', 'No bookmark matches “' + shownQuery + '”', '');
      else showEmpty('bookmarks', 'No bookmarks yet', 'Press ⌘D on a page to bookmark it.');

      if (!shown.some((b) => b.id === selected)) selected = shown.length ? shown[0].id : '';
      markSelected(list, selected);
      renderDetail();
    }

    function select(key) {
      selected = key;
      markSelected(list, key);
      renderDetail();
    }

    function renderDetail() {
      const b = shown.find((x) => x.id === selected);
      const key = b ? selected : '';
      if (key === detailKey) return;
      detailKey = key;
      if (!b) {
        detail.replaceChildren(detailEmpty(ICON.bookmark, 'Nothing selected', 'Pick a bookmark to see its address and open it.'));
        return;
      }
      const c = detailCard(chip([b.favicon2Url], letterOf(b.host || b.url), 'large'), titleOf(b), b.host);
      const f = factList([['folder', 'Folder', b.folder], ['site', 'Site', b.host]]);
      setFact(f, 'folder', b.folder);
      setFact(f, 'site', b.host);
      const acts = el('div', 'lib-card-actions');
      const pk = actionButton('Peek', ICON.peek, () => peek(b.url));
      pk.disabled = !isWeb(b.url);
      acts.append(
        actionButton('Open', ICON.open, () => open(b), true),
        pk,
        actionButton('Copy address', ICON.copy, () => copyUrl(b.url)),
        actionButton('Remove bookmark', ICON.trash, () => remove(b)),
      );
      c.root.append(urlBox(b.url), f.dl, acts, spaceRow(() => b.url));
      detail.replaceChildren(c.root);
    }

    wireListbox(list, select, (key) => {
      const b = shown.find((x) => x.id === key);
      if (b) open(b);
    });

    function remove(b) {
      if (pending.has(b.id)) return;
      const hadFocus = detail.contains(document.activeElement);
      const i = shown.findIndex((x) => x.id === b.id);
      const next = shown[i + 1] || shown[i - 1];
      if (selected === b.id) selected = next ? next.id : '';
      pending.add(b.id);
      render();
      if (hadFocus) focusSelected(list);
      if (!live) {
        pending.delete(b.id);
        previewData = previewData.filter((x) => x.id !== b.id);
        items = items.filter((x) => x.id !== b.id);
        render();
        preview('not removed');
        return;
      }
      const q = filter.value.trim();
      const at = ++seq;
      send('ass.bookmarks.remove', { id: b.id, query: q }).then(
        (res) => {
          pending.delete(b.id);
          if (at === seq) take(res, q);
          else render();
          setStatus('saved', 'Bookmark removed');
        },
        (reason) => {
          pending.delete(b.id);
          render();
          failed('Not removed', reason);
        },
      );
    }

    function escape(e) {
      if (closeTools()) {
        toolsOpen.focus();
        return true;
      }
      if (e.target === filter && filter.value) {
        filter.value = '';
        run();
        return true;
      }
      return false;
    }
    return { load: run, escape, loaded: () => loaded };
  })();

  // ============================================================================
  // Downloads
  // ============================================================================
  sections.downloads = (() => {
    const STATES = ['in_progress', 'paused', 'complete', 'cancelled', 'interrupted'];
    const filter = $('downloads-filter');
    const clear = $('downloads-clear');
    const list = $('downloads-list');
    const detail = $('downloads-detail');
    let items = [];
    let loaded = false;
    let seq = 0;
    let applied = 0;
    let clearTimer = 0;
    let shown = [];
    let selected = null;
    let detailId;
    let dref = null;
    const busy = new Set();

    function normalize(snapshot) {
      const raw = snapshot && Array.isArray(snapshot.items) ? snapshot.items : null;
      if (!raw) return null;
      return raw
        .filter((d) => d && Number.isInteger(d.id) && STATES.includes(d.state))
        .map((d) => ({
          id: d.id,
          filename: str(d.filename) || 'Untitled download',
          url: str(d.url),
          host: str(d.host),
          state: d.state,
          receivedBytes: num(d.receivedBytes),
          totalBytes: num(d.totalBytes),
          percent: Number.isFinite(d.percent) ? d.percent : -1,
          speedBytesPerSec: num(d.speedBytesPerSec),
          startTimeMs: num(d.startTimeMs),
          timeLabel: str(d.timeLabel),
          dateLabel: str(d.dateLabel),
          fileExternallyRemoved: d.fileExternallyRemoved === true,
          canOpen: d.canOpen === true,
          canShowInFolder: d.canShowInFolder === true,
          canResume: d.canResume === true,
          isDangerous: d.isDangerous === true,
          isInsecure: d.isInsecure === true,
          dangerLabel: str(d.dangerLabel),
          interruptReason: str(d.interruptReason),
        }))
        .sort((a, b) => b.startTimeMs - a.startTimeMs);
    }

    // What each action needs, as the browser grants it (same rules as ass://downloads).
    const isActive = (d) => d.state === 'in_progress' || d.state === 'paused';
    const isDanger = (d) => d.isDangerous || d.isInsecure;
    const canOpenFile = (d) => d.state === 'complete' && d.canOpen && !d.fileExternallyRemoved && !d.isDangerous && !d.isInsecure;
    const canReveal = (d) => d.state === 'complete' && d.canShowInFolder && !d.fileExternallyRemoved && !d.isDangerous;
    const ACTIONS = [
      { key: 'open', label: 'Open', primary: true, show: (d) => d.state === 'complete' && !d.fileExternallyRemoved, enabled: canOpenFile },
      { key: 'reveal', label: 'Show in Finder', show: (d) => d.state === 'complete' && !d.fileExternallyRemoved, enabled: canReveal },
      { key: 'pause', label: 'Pause', show: (d) => d.state === 'in_progress', enabled: () => true },
      { key: 'resume', label: 'Resume', primary: true, show: (d) => (d.state === 'paused' || d.state === 'interrupted') && d.canResume, enabled: () => true },
      { key: 'cancel', label: 'Cancel', show: isActive, enabled: () => true },
    ];
    const VERB = { open: 'Not opened', reveal: 'Not shown in Finder', pause: 'Not paused', resume: 'Not resumed', cancel: 'Not cancelled', remove: 'Not removed' };

    function bytes(n) {
      if (n < 1000) return Math.round(n) + ' B';
      const units = ['KB', 'MB', 'GB', 'TB'];
      let v = n;
      let u = -1;
      do {
        v /= 1000;
        u += 1;
      } while (v >= 1000 && u < units.length - 1);
      return (v < 100 ? v.toFixed(1) : Math.round(v)) + ' ' + units[u];
    }
    const pctOf = (d) => {
      if (d.percent >= 0) return Math.min(100, Math.round(d.percent));
      return d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : -1;
    };
    const sizeOf = (d) => (d.totalBytes > 0 ? bytes(d.receivedBytes) + ' of ' + bytes(d.totalBytes) : bytes(d.receivedBytes));
    const when = (d) => [d.dateLabel, d.timeLabel].filter((s, i, a) => s && a.indexOf(s) === i).join(' ');
    function metaOf(d) {
      if (isDanger(d)) return d.dangerLabel || (d.isDangerous ? 'This file may be harmful' : 'Downloaded over an insecure connection');
      const pct = pctOf(d);
      switch (d.state) {
        case 'in_progress':
          return [sizeOf(d), d.speedBytesPerSec > 0 ? bytes(d.speedBytesPerSec) + '/s' : '', pct >= 0 ? pct + '%' : ''].filter(Boolean).join(' · ');
        case 'paused':
          return ['Paused', sizeOf(d), pct >= 0 ? pct + '%' : ''].filter(Boolean).join(' · ');
        case 'complete':
          if (d.fileExternallyRemoved) return 'Removed from disk';
          return [bytes(d.totalBytes || d.receivedBytes), d.host, when(d)].filter(Boolean).join(' · ');
        case 'cancelled':
          return ['Cancelled', d.host].filter(Boolean).join(' · ');
        default:
          return [d.interruptReason || 'Failed', d.host].filter(Boolean).join(' · ');
      }
    }
    function statusOf(d) {
      switch (d.state) {
        case 'in_progress': return 'Downloading';
        case 'paused': return 'Paused';
        case 'complete': return d.fileExternallyRemoved ? 'Removed from disk' : 'Complete';
        case 'cancelled': return 'Cancelled';
        default: return 'Failed' + (d.interruptReason ? ': ' + d.interruptReason : '');
      }
    }

    // Rows are keyed by id and updated in place: a snapshot comes with every
    // progress tick, and a rebuilt row would drop a click in flight and
    // restart its progress bar.
    const rows = new Map();

    function createRow(id) {
      const chipBox = el('span', 'lib-chip-slot');
      const root = option(String(id), chipBox, '', '');
      root.classList.add('lib-dl');
      const text = root.querySelector('.lib-text');
      const name = text.querySelector('.lib-name');
      const meta = text.querySelector('.lib-sub');
      const metaText = el('span', 'num');
      meta.append(metaText);
      const bar = el('progress', 'lib-progress');
      bar.max = 100;
      text.append(bar);
      const r = { root, chipBox, ext: null, name, metaText, bar };
      rows.set(id, r);
      return r;
    }

    function updateRow(r, d) {
      r.root.dataset.state = d.state;
      r.root.dataset.danger = String(isDanger(d));
      r.root.dataset.dim = String(d.state === 'cancelled' || d.state === 'interrupted' || (d.state === 'complete' && d.fileExternallyRemoved));
      r.root.toggleAttribute('aria-busy', busy.has(d.id));
      if (r.ext !== d.filename) {
        r.ext = d.filename;
        r.chipBox.replaceChildren(badge(d.filename, 'small'));
      }
      const meta = metaOf(d);
      r.root.title = d.filename + (d.url ? '\n' + d.url : '');
      r.root.setAttribute('aria-label', d.filename + ', ' + meta);
      r.name.textContent = d.filename;
      r.metaText.textContent = meta;
      r.bar.hidden = !isActive(d);
      if (isActive(d)) {
        const pct = pctOf(d);
        if (pct >= 0) r.bar.value = pct;
        else if (d.state === 'paused') r.bar.value = 0;
        else r.bar.removeAttribute('value'); // indeterminate
        r.bar.setAttribute('aria-label', d.filename);
      }
    }

    // The detail card is built once per selected download and updated in
    // place on every tick, for the same reason as the rows.
    function buildDetail(id) {
      const chipSlot = el('span', 'lib-chip-slot');
      const c = detailCard(chipSlot, '', '');
      const banner = el('div', 'lib-banner');
      banner.setAttribute('role', 'alert');
      const bannerText = el('span');
      banner.append(svg(ICON.warn), bannerText);
      const meter = el('div', 'lib-meter');
      const bar = el('progress', 'lib-progress');
      bar.max = 100;
      const meterText = el('div', 'lib-meter-text num');
      const ml = el('span');
      const mr = el('span');
      meterText.append(ml, mr);
      meter.append(bar, meterText);
      const url = urlBox('');
      const f = factList([['status', 'Status', ''], ['size', 'Size', ''], ['from', 'From', ''], ['when', 'Started', '']]);
      const acts = el('div', 'lib-card-actions');
      const r = { id, d: null, root: c.root, title: c.title, host: c.host, chipSlot, ext: null, banner, bannerText, meter, bar, ml, mr, url, f, buttons: {} };
      for (const a of ACTIONS) {
        const b = actionButton(a.label, null, () => act(id, a.key), a.primary);
        r.buttons[a.key] = b;
        acts.append(b);
      }
      r.peek = actionButton('Peek source', ICON.peek, () => peek(r.d.url));
      r.copy = actionButton('Copy link', ICON.copy, () => copyUrl(r.d.url));
      r.remove = actionButton('Remove from list', ICON.trash, () => act(id, 'remove'));
      acts.append(r.peek, r.copy, r.remove);
      r.space = spaceRow(() => (r.d ? r.d.url : ''));
      c.root.append(banner, meter, url, f.dl, acts, r.space);
      return r;
    }

    function updateDetail(r, d) {
      r.d = d;
      const danger = isDanger(d);
      r.root.dataset.state = d.state;
      if (r.ext !== d.filename) {
        r.ext = d.filename;
        r.chipSlot.replaceChildren(badge(d.filename, 'large'));
      }
      r.title.textContent = d.filename;
      r.host.textContent = d.host;
      r.host.hidden = !d.host;
      r.banner.hidden = !danger;
      r.bannerText.textContent = danger ? metaOf(d) : '';
      r.meter.hidden = !isActive(d);
      if (isActive(d)) {
        const pct = pctOf(d);
        if (pct >= 0) r.bar.value = pct;
        else if (d.state === 'paused') r.bar.value = 0;
        else r.bar.removeAttribute('value');
        r.bar.setAttribute('aria-label', 'Progress of ' + d.filename);
        r.ml.textContent = sizeOf(d);
        r.mr.textContent = [d.state === 'in_progress' && d.speedBytesPerSec > 0 ? bytes(d.speedBytesPerSec) + '/s' : '', pct >= 0 ? pct + '%' : ''].filter(Boolean).join(' · ');
      }
      r.url.textContent = d.url;
      r.url.hidden = !d.url;
      setFact(r.f, 'status', statusOf(d));
      setFact(r.f, 'size', d.state === 'complete' ? bytes(d.totalBytes || d.receivedBytes) : sizeOf(d));
      setFact(r.f, 'from', d.host);
      setFact(r.f, 'when', when(d));

      // A focused button this update hides hands the keyboard to the next one
      // shown (Pause -> Resume).
      const focused = r.root.contains(document.activeElement) ? document.activeElement : null;
      let lost = false;
      for (const a of ACTIONS) {
        const b = r.buttons[a.key];
        const show = a.show(d);
        b.hidden = !show;
        b.disabled = (show && !a.enabled(d)) || busy.has(d.id);
        if (b === focused && (b.hidden || b.disabled)) lost = true;
        b.setAttribute('aria-label', a.label + ' ' + d.filename);
        if (a.key === 'open' && show && !a.enabled(d)) b.title = danger ? 'This file cannot be opened here.' : 'This file cannot be opened.';
        else b.removeAttribute('title');
      }
      r.remove.disabled = busy.has(d.id);
      r.remove.setAttribute('aria-label', 'Remove ' + d.filename + ' from the list');
      r.peek.disabled = !isWeb(d.url);
      r.copy.disabled = !d.url;
      const sel = r.space.querySelector('select');
      if (sel && sel._sync) sel._sync();
      if (lost) (ACTIONS.map((a) => r.buttons[a.key]).find((b) => !b.hidden && !b.disabled) || r.remove).focus();
    }

    function renderDetail() {
      const d = shown.find((x) => x.id === selected);
      if (!d) {
        if (detailId !== 'empty') {
          detailId = 'empty';
          dref = null;
          detail.replaceChildren(detailEmpty(ICON.download, 'Nothing selected', items.length ? 'Pick a download to see it here.' : ''));
        }
        return;
      }
      if (detailId !== d.id) {
        detailId = d.id;
        dref = buildDetail(d.id);
        detail.replaceChildren(dref.root);
      }
      updateDetail(dref, d);
    }

    function render() {
      if (!loaded) return;
      const total = items.length;
      const clearable = items.some((d) => !isActive(d));
      clear.disabled = !clearable;
      if (!clearable) disarm();
      const q = filter.value.trim().toLowerCase();
      shown = items.filter((d) => !q || [d.filename, d.host, d.url].some((s) => s.toLowerCase().includes(q)));

      const ids = new Set(items.map((d) => d.id));
      for (const [id, r] of rows) {
        if (!ids.has(id)) {
          r.root.remove();
          rows.delete(id);
        }
      }
      // In-place reorder, so focus and hover survive a snapshot.
      const nodes = shown.map((d) => {
        const r = rows.get(d.id) || createRow(d.id);
        updateRow(r, d);
        return r.root;
      });
      nodes.forEach((node, i) => {
        if (list.children[i] !== node) list.insertBefore(node, list.children[i] || null);
      });
      while (list.children.length > nodes.length) list.lastElementChild.remove();
      if (!total) showEmpty('downloads', 'No downloads', '');
      else if (!shown.length) showEmpty('downloads', 'No download matches “' + filter.value.trim() + '”', '');
      else showEmpty('downloads', '', '');

      if (!shown.some((d) => d.id === selected)) selected = shown.length ? shown[0].id : null;
      markSelected(list, selected === null ? '' : String(selected));
      renderDetail();
    }
    filter.addEventListener('input', render);

    function select(key) {
      selected = Number(key);
      markSelected(list, key);
      renderDetail();
    }
    wireListbox(list, select, (key) => act(Number(key), 'open'));

    function adopt(snapshot, at) {
      const next = normalize(snapshot);
      if (!next) return false;
      if (at < applied) return true;
      applied = at;
      items = next;
      loaded = true;
      render();
      return true;
    }

    const PREVIEW = {
      pause: (d) => ({ ...d, state: 'paused', speedBytesPerSec: 0, canResume: true }),
      resume: (d) => ({ ...d, state: 'in_progress', speedBytesPerSec: 1.2 * MB }),
      cancel: (d) => ({ ...d, state: 'cancelled', speedBytesPerSec: 0, canResume: false }),
    };

    function act(id, action) {
      const d = items.find((x) => x.id === id);
      const rule = ACTIONS.find((a) => a.key === action);
      if (!d || (rule && (!rule.show(d) || !rule.enabled(d)))) return;
      if (action === 'remove') {
        // The selection moves to the row that takes this one's place.
        const hadFocus = detail.contains(document.activeElement);
        if (selected === id) {
          const i = shown.findIndex((x) => x.id === id);
          const next = shown[i + 1] || shown[i - 1];
          selected = next ? next.id : null;
          markSelected(list, selected === null ? '' : String(selected));
          renderDetail();
        }
        if (hadFocus) focusSelected(list);
      }
      if (!live) {
        if (action === 'remove') items = items.filter((x) => x.id !== d.id);
        else if (PREVIEW[action]) items = items.map((x) => (x.id === d.id ? PREVIEW[action](x) : x));
        render();
        preview(action === 'open' ? 'opens the file' : action === 'reveal' ? 'shows it in Finder' : 'not saved');
        return;
      }
      const marks = action !== 'open' && action !== 'reveal';
      if (marks) {
        busy.add(d.id);
        render();
      }
      const at = ++seq;
      send('ass.downloads.' + action, { id: d.id }).then(
        (snapshot) => {
          busy.delete(d.id);
          if (!adopt(snapshot, at)) {
            render();
            failed(VERB[action], 'no answer from the browser');
          }
        },
        (reason) => {
          busy.delete(d.id);
          render();
          failed(VERB[action], reason);
        },
      );
    }

    // Clear completed: two clicks, the second within four seconds.
    function disarm() {
      if (!clearTimer) return false;
      clearTimeout(clearTimer);
      clearTimer = 0;
      clear.textContent = 'Clear completed';
      delete clear.dataset.confirm;
      clear.removeAttribute('aria-label');
      return true;
    }
    clear.addEventListener('blur', disarm);
    clear.addEventListener('click', () => {
      if (clear.disabled) return;
      if (!clearTimer) {
        clear.textContent = 'Confirm clear?';
        clear.dataset.confirm = 'true';
        clear.setAttribute('aria-label', 'Confirm clearing finished downloads from the list');
        clearTimer = setTimeout(disarm, CONFIRM_MS);
        return;
      }
      disarm();
      if (!live) {
        items = items.filter(isActive);
        render();
        preview('not cleared');
        return;
      }
      const at = ++seq;
      send('ass.downloads.clearCompleted').then(
        (snapshot) => {
          if (!adopt(snapshot, at)) failed('Not cleared', 'no answer from the browser');
          else setStatus('saved', 'Cleared from the list');
        },
        (reason) => failed('Not cleared', reason),
      );
    });

    function load() {
      if (!live) {
        adopt({ items: SAMPLE_DOWNLOADS }, ++seq);
        return;
      }
      const at = ++seq;
      send('ass.downloads.list').then(
        (snapshot) => {
          if (!adopt(snapshot, at)) failed('Could not load', 'no answer from the browser');
        },
        (reason) => failed('Could not load', reason),
      );
    }

    function escape(e) {
      if (disarm()) return true;
      if (e.target === filter && filter.value) {
        filter.value = '';
        render();
        return true;
      }
      return false;
    }

    assTheme.addWebUIListener('ass-downloads-changed', (snapshot) => adopt(snapshot, ++seq));
    return { load, escape, loaded: () => loaded };
  })();

  // ============================================================================
  // Extensions
  // ============================================================================
  sections.extensions = (() => {
    const filter = $('extensions-filter');
    let list = [];
    let loaded = false;
    let seq = 0;
    let applied = 0;
    let armed = '';
    let armTimer = 0;
    const busy = new Set();

    function normalize(snapshot) {
      const raw = snapshot && Array.isArray(snapshot.extensions) ? snapshot.extensions : null;
      if (!raw) return null;
      return raw
        .filter((e) => e && typeof e.id === 'string' && e.id)
        .map((e) => ({
          id: e.id,
          name: str(e.name, e.id),
          shortName: str(e.shortName) || str(e.name, e.id),
          version: str(e.version),
          description: str(e.description),
          enabled: e.enabled === true,
          pinned: e.pinned === true,
          mayDisable: e.mayDisable !== false,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }
    function adopt(snapshot, at) {
      const next = normalize(snapshot);
      if (!next) return false;
      if (at < applied) return true;
      applied = at;
      list = next;
      loaded = true;
      render();
      return true;
    }
    const monogram = (s) => (Array.from(s.replace(/[^\p{L}\p{N}]/gu, '')).slice(0, 2).join('') || '?').toUpperCase();

    // The extension's own icon from chrome://extension-icon, over its monogram.
    // Outside ass the monogram alone.
    function extIcon(x) {
      const m = el('span', 'lib-ext-mono', monogram(x.shortName));
      m.setAttribute('aria-hidden', 'true');
      if (!live) return m;
      const img = el('img');
      img.alt = '';
      img.width = 24;
      img.height = 24;
      img.decoding = 'async';
      img.addEventListener('load', () => m.classList.add('has-img'), { once: true });
      img.addEventListener('error', () => img.remove(), { once: true });
      m.append(img);
      img.src = 'chrome://extension-icon/' + encodeURIComponent(x.id) + '/32/0';
      return m;
    }

    function card(x) {
      const root = el('article', 'lib-ext');
      root.setAttribute('role', 'listitem');
      root.dataset.enabled = String(x.enabled);
      if (busy.has(x.id)) root.setAttribute('aria-busy', 'true');
      const head = el('div', 'lib-ext-head');
      const text = el('div', 'lib-ext-text');
      const title = el('div', 'lib-ext-title');
      const name = el('h3', 'lib-ext-name', x.name);
      name.title = x.name + '\n' + x.id;
      title.append(name);
      if (x.version) title.append(el('span', 'lib-ext-ver num', x.version));
      text.append(title, el('p', 'sh-dim lib-ext-desc', x.description || 'No description.'));
      head.append(extIcon(x), text);

      const actions = el('div', 'lib-ext-actions');
      const pin = button('lib-act lib-pin');
      pin.dataset.key = 'pin:' + x.id;
      pin.setAttribute('aria-pressed', String(x.pinned));
      pin.setAttribute('aria-label', (x.pinned ? 'Unpin ' : 'Pin ') + x.name + (x.pinned ? ' from' : ' to') + ' the sidebar');
      pin.title = x.pinned ? 'Shown in your sidebar' : 'Show in your sidebar';
      pin.append(svg(ICON.pin), el('span', '', x.pinned ? 'Pinned' : 'Pin'));
      pin.addEventListener('click', () => change(x, { pinned: !x.pinned }, 'ass.extensions.setPinned', x.pinned ? 'Not unpinned' : 'Not pinned'));

      const end = el('div', 'lib-ext-end');
      const remove = button('lib-act', armed === x.id ? 'Confirm remove?' : 'Remove');
      remove.dataset.key = 'remove:' + x.id;
      if (armed === x.id) remove.dataset.confirm = 'true';
      remove.disabled = !x.mayDisable;
      remove.setAttribute('aria-label', (armed === x.id ? 'Confirm removing ' : 'Remove ') + x.name);
      if (!x.mayDisable) remove.title = 'Installed by your organization. It cannot be removed here.';
      remove.addEventListener('click', () => onRemove(x));
      // A re-render swaps this button for a new one with the same key, which
      // takes the focus back; only a real move elsewhere disarms.
      remove.addEventListener('blur', () => {
        setTimeout(() => {
          const now = document.activeElement;
          if (armed === x.id && !(now && now.dataset && now.dataset.key === 'remove:' + x.id)) disarm();
        }, 0);
      });
      const sw = button('switch');
      sw.dataset.key = 'switch:' + x.id;
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(x.enabled));
      sw.setAttribute('aria-label', 'Turn on ' + x.name);
      sw.disabled = !x.mayDisable;
      sw.title = x.mayDisable ? (x.enabled ? 'On' : 'Off') : 'Installed by your organization. It cannot be turned off here.';
      sw.append(el('span', 'switch-thumb'));
      sw.addEventListener('click', () => change(x, { enabled: !x.enabled }, 'ass.extensions.setEnabled', x.enabled ? 'Not turned off' : 'Not turned on'));
      end.append(remove, sw);
      actions.append(pin, end);
      root.append(head, actions);
      return root;
    }

    function render() {
      if (!loaded) return;
      const total = list.length;
      const pinned = list.filter((e) => e.pinned).length;
      setCount('extensions-count', total ? total + ' installed' + (pinned ? ' · ' + pinned + ' pinned' : '') : '');
      const q = filter.value.trim().toLowerCase();
      const shown = list.filter((e) => !q || [e.name, e.shortName, e.description, e.id].some((s) => s.toLowerCase().includes(q)));
      replaceKeepingFocus($('extensions-list'), shown.map(card), $('extensions-list').parentElement);
      if (!total) showEmpty('extensions', 'No extensions yet', 'Extensions from the Chrome Web Store work in ass.');
      else if (!shown.length) showEmpty('extensions', 'No extension matches “' + filter.value.trim() + '”', '');
      else showEmpty('extensions', '', '');
    }
    filter.addEventListener('input', render);

    // Drawn at once, then the browser's snapshot is taken.
    function change(x, patch, method, verb) {
      const before = { ...x };
      const target = list.find((e) => e.id === x.id);
      if (!target) return;
      Object.assign(target, patch);
      if (!live) {
        render();
        preview('not saved');
        return;
      }
      busy.add(x.id);
      render();
      const at = ++seq;
      send(method, { id: x.id, ...patch }).then(
        (snapshot) => {
          busy.delete(x.id);
          if (!adopt(snapshot, at)) {
            render();
            failed(verb, 'no answer from the browser');
          }
        },
        (reason) => {
          busy.delete(x.id);
          const now = list.find((e) => e.id === x.id);
          if (now) Object.assign(now, before);
          render();
          failed(verb, reason);
        },
      );
    }

    function disarm() {
      if (!armed) return false;
      clearTimeout(armTimer);
      armed = '';
      render();
      return true;
    }
    function onRemove(x) {
      if (!x.mayDisable) return;
      if (armed !== x.id) {
        clearTimeout(armTimer);
        armed = x.id;
        armTimer = setTimeout(disarm, CONFIRM_MS);
        render();
        return;
      }
      clearTimeout(armTimer);
      armed = '';
      if (!live) {
        list = list.filter((e) => e.id !== x.id);
        render();
        filter.focus();
        preview('not removed');
        return;
      }
      busy.add(x.id);
      render();
      setStatus('saving', 'Removing…');
      const at = ++seq;
      send('ass.extensions.uninstall', { id: x.id }).then(
        (snapshot) => {
          busy.delete(x.id);
          if (!adopt(snapshot, at)) failed('Not removed', 'no answer from the browser');
          else if (list.some((e) => e.id === x.id)) failed('Not removed', 'the browser kept it');
          else {
            setStatus('saved', 'Removed ' + x.name);
            filter.focus();
          }
        },
        (reason) => {
          busy.delete(x.id);
          render();
          failed('Not removed', reason);
        },
      );
    }

    $('extensions-store').addEventListener('click', () => {
      if (live) chrome.send('ass.extensions.openStore', []);
      else preview('opens the Chrome Web Store and closes');
    });

    function load() {
      if (!live) {
        if (!loaded) adopt({ extensions: SAMPLE_EXTENSIONS }, ++seq);
        return;
      }
      const at = ++seq;
      send('ass.extensions.list').then(
        (snapshot) => {
          if (!adopt(snapshot, at)) failed('Could not load', 'no answer from the browser');
        },
        (reason) => failed('Could not load', reason),
      );
    }

    function escape(e) {
      if (disarm()) return true;
      if (e.target === filter && filter.value) {
        filter.value = '';
        render();
        return true;
      }
      return false;
    }
    // No listener for extensions: reload on show and when the page comes back.
    return { load, escape, loaded: () => loaded, reloadOnShow: true };
  })();

  // ---- Rail ---------------------------------------------------------------------
  const tabs = [...$('rail').querySelectorAll('[data-tab]')];

  function show(name, focusTab) {
    if (!TABS.includes(name)) name = 'spaces';
    current = name;
    const layoutMode = isFull && name !== 'spaces' ? 'drawer' : 'full';
    if (isFull) {
      document.documentElement.dataset.layout = layoutMode;
      if (live) {
        try { chrome.send('ass.library.setLayoutMode', [{ mode: layoutMode }]); } catch (_) {}
      }
    }
    for (const t of tabs) {
      const on = t.dataset.tab === name;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $('view-' + t.dataset.tab).hidden = !on;
    }
    if (focusTab) tabs.find((t) => t.dataset.tab === name).focus();
    const s = sections[name];
    if (!s.loaded() || s.reloadOnShow) s.load();
  }

  for (const t of tabs) t.addEventListener('click', () => show(t.dataset.tab, false));
  $('rail').addEventListener('keydown', (e) => {
    const i = tabs.indexOf(e.target);
    if (i < 0) return;
    let next = -1;
    if (e.key === 'ArrowDown') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowUp') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    show(tabs[next].dataset.tab, true);
  });

  // ---- Rail foot: Back, Theme, Settings ---------------------------------------------
  function closeSelf() {
    if (live) chrome.send('ass.closeSelf', []);
  }
  // Back closes the modal, or leaves the ass://library tab for the browser.
  function goBack() {
    if (!live) {
      preview('returns to the browser');
      return;
    }
    try {
      chrome.send('ass.library.close', []);
    } catch (_) {
      closeSelf();
    }
  }
  // OpenOrFocusAssPage hands the page to the window's modal host when one is
  // bound, so no ass.closeSelf follows: it could close the page just opened.
  function openPage(page) {
    if (live) chrome.send('ass.start.openPage', [{ page }]);
    else preview('opens ' + page[0].toUpperCase() + page.slice(1));
  }
  $('back').addEventListener('click', goBack);
  $('open-theme').addEventListener('click', () => openPage('theme'));
  $('open-settings').addEventListener('click', () => openPage('settings'));

  // Esc unwinds what is open in the section first, then closes the Library.
  // preventDefault tells apply.js's modal handler not to close it a second time.
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
    e.preventDefault();
    const s = sections[current];
    if (s && s.escape(e)) return;
    goBack();
  });

  // In Full-Browser / Drawer Library mode, swiping right smoothly slides
  // Library out back to Space 0 (1:1 native macOS phases + wheel fallback).
  if (isFull) {
    let swipeAcc = 0;
    let swipeTimer = 0;
    let swipeClosed = false;
    const libSwipe = {
      active: false,
      mode: 'undecided', // 'undecided' | 'vertical' | 'close'
      rawX: 0,
      rawY: 0,
      velX: 0,
      lastTs: 0,
      lastNativeTs: 0,
      started: false,
    };
    function canScrollRightAtPoint(x, y) {
      const hit = document.elementFromPoint(x, y);
      for (let elNode = hit instanceof Element ? hit : null; elNode; elNode = elNode.parentElement) {
        if (elNode.scrollWidth > elNode.clientWidth + 4 && elNode.scrollLeft + elNode.clientWidth < elNode.scrollWidth - 2) {
          return true;
        }
      }
      return false;
    }
    function canScrollRight(target) {
      for (let elNode = target instanceof Element ? target : null; elNode; elNode = elNode.parentElement) {
        if (elNode.scrollWidth > elNode.clientWidth + 4 && elNode.scrollLeft + elNode.clientWidth < elNode.scrollWidth - 2) {
          return true;
        }
      }
      return false;
    }
    function onLibraryWheelPhase(ev) {
      if (!ev || !live) return;
      libSwipe.lastNativeTs = performance.now();
      if (ev.momentumPhase && ev.momentumPhase !== 'none') return;

      const phase = ev.phase || 'none';
      if (phase === 'may_begin') return;
      const dx = Number(ev.dx) || 0;
      const dy = Number(ev.dy) || 0;
      const x = Number(ev.x) || 0;
      const y = Number(ev.y) || 0;
      const ts = Number(ev.ts) || performance.now();
      const hasNativeRaw = Number.isFinite(ev.rawX);
      const hasNativeVel = Number.isFinite(ev.velX);
      const spanW = Math.max(240, Math.min(window.innerWidth || 384, 480) * 0.8);

      if (phase === 'began') {
        libSwipe.active = true;
        libSwipe.mode = 'undecided';
        libSwipe.rawX = hasNativeRaw ? Number(ev.rawX) : 0;
        libSwipe.rawY = 0;
        libSwipe.velX = hasNativeVel ? Number(ev.velX) : 0;
        libSwipe.lastTs = ts;
        libSwipe.started = false;
      }
      if (!libSwipe.active) return;

      if (phase === 'began' || phase === 'changed' || phase === 'stationary') {
        const dtSec = Math.max(0.006, Math.min(0.08, Math.max(ts - libSwipe.lastTs, 6) / 1000));
        libSwipe.lastTs = ts;
        if (hasNativeRaw) {
          libSwipe.rawX = Number(ev.rawX);
        } else {
          libSwipe.rawX += dx;
          libSwipe.rawY += dy;
        }
        libSwipe.velX = hasNativeVel
          ? Number(ev.velX)
          : (libSwipe.velX * 0.55 + (dx / dtSec) * 0.45);

        if (libSwipe.mode === 'undecided') {
          if (Math.hypot(libSwipe.rawX, libSwipe.rawY) < 4) return;
          if (Math.abs(libSwipe.rawY) > Math.abs(libSwipe.rawX) * 1.1 || libSwipe.rawX <= 0) {
            libSwipe.mode = 'vertical';
            return;
          }
          // In Spaces full-width board, let horizontal grid scroll first unless
          // over the left rail or already at the right scroll boundary.
          if (current === 'spaces' && x >= 84 && canScrollRightAtPoint(x, y)) {
            libSwipe.mode = 'vertical';
            return;
          }
          libSwipe.mode = 'close';
          libSwipe.started = true;
          chrome.send('ass.library.swipe', [{ action: 'start', progress: 1, velocity: 0 }]);
        }

        if (libSwipe.mode !== 'close') return;
        const progress = 1 - libSwipe.rawX / spanW;
        chrome.send('ass.library.swipe', [{ action: 'progress', progress, velocity: 0 }]);
        return;
      }

      if (phase === 'ended' || phase === 'cancelled') {
        const wasClose = libSwipe.mode === 'close' && libSwipe.started;
        const finalRawX = hasNativeRaw ? Number(ev.rawX) : libSwipe.rawX;
        const finalVelX = phase === 'cancelled' ? 0 : (hasNativeVel ? Number(ev.velX) : libSwipe.velX);
        libSwipe.active = false;
        libSwipe.mode = 'undecided';
        libSwipe.rawX = 0;
        libSwipe.rawY = 0;
        libSwipe.velX = 0;
        libSwipe.started = false;
        if (wasClose) {
          const progress = 1 - finalRawX / spanW;
          const vel = -finalVelX / spanW; // negative moves toward 0 (closed)
          chrome.send('ass.library.swipe', [{
            action: phase === 'cancelled' ? 'cancel' : 'end',
            progress,
            velocity: vel,
          }]);
        }
      }
    }
    assTheme.addWebUIListener('ass-wheel-phase', onLibraryWheelPhase);
    assTheme.addWebUIListener('ass-library-show', (payload) => {
      swipeClosed = false;
      swipeAcc = 0;
      const wantTab = payload && typeof payload.tab === 'string' && TABS.includes(payload.tab)
        ? payload.tab
        : current;
      show(wantTab, false);
      const sec = sections[current];
      if (sec) sec.load();
      if (current !== 'spaces') sections.spaces.load();
    });

    addEventListener('wheel', (e) => {
      if (performance.now() - libSwipe.lastNativeTs < 400) {
        if (libSwipe.active && libSwipe.mode === 'close') e.preventDefault();
        return;
      }
      if (swipeClosed || performance.now() - mountTs < 350) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) * 1.15 || e.deltaX <= 0) {
        if (e.deltaX < -4) swipeAcc = 0;
        return;
      }
      if (canScrollRight(e.target)) return;
      swipeAcc += e.deltaX;
      clearTimeout(swipeTimer);
      swipeTimer = setTimeout(() => { swipeAcc = 0; }, 110);
      if (swipeAcc >= 56) {
        swipeClosed = true;
        clearTimeout(swipeTimer);
        goBack();
      }
    }, { passive: false });
  }

  // ---- Start ------------------------------------------------------------------------
  assTheme.addWebUIListener('ass-theme-changed', (t) => assTheme.apply(t));
  if (live) {
    send('ass.getTheme').then((t) => assTheme.apply(t), () => {});
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && current === 'extensions') sections.extensions.load();
    });
  }
  show(params.get('tab'), false);
  // Every detail pane offers "Open in Space", so the Spaces snapshot loads
  // whichever section opened first (show() already loaded it for Spaces).
  if (current !== 'spaces') sections.spaces.load();
})();
