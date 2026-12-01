// ass WebUI Theme Bridge & Pre-Paint Token Applier
//
// Loaded in <head> before first paint on every ass WebUI page.
// Uses pure style.setProperty() (Trusted Types compliant, zero inline styles).

(() => {
  'use strict';

  const root = document.documentElement;
  const PATTERNS = ['honeycomb', 'matrix', 'spiral'];
  const SHAPES = ['round', 'square'];
  const CONTRAST_FLOOR = 7.5;
  const DEFAULT = {
    colors: null,
    tone: 'system',
    pattern: 'honeycomb',
    shape: 'round',
    density: 9,
    radius: 10,
    muted: 60,
  };

  // Minimal zero-eval Chromium WebUI callback & listener router so pages work
  // under strict `script-src 'self'; trusted-types 'none'` CSP.
  let nextCbId = 1;
  const pending = new Map();
  const listeners = new Map();

  window.cr = window.cr || {};
  window.cr.webUIResponse = (id, ok, response) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (ok) entry.resolve(response);
    else entry.reject(response);
  };
  window.cr.webUIListenerCallback = (eventName, ...args) => {
    const subs = listeners.get(eventName);
    if (!subs) return;
    for (const fn of subs) fn(...args);
  };

  function sendWithPromise(method, ...args) {
    if (typeof chrome === 'undefined' || typeof chrome.send !== 'function') {
      return Promise.reject(new Error('chrome.send unavailable'));
    }
    const id = 'ass_cb_' + nextCbId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      chrome.send(method, [id, ...args]);
    });
  }

  function addWebUIListener(eventName, fn) {
    if (!listeners.has(eventName)) listeners.set(eventName, new Set());
    listeners.get(eventName).add(fn);
  }

  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const whole = (v, low, high) =>
    Number.isInteger(v) && v >= low && v <= high ? v : null;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (h) => {
    const [r, g, b] = rgb(h).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const x = lum(a);
    const y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const mixHex = (a, b, frac) => {
    const ca = rgb(a);
    const cb = rgb(b);
    return (
      '#' +
      [0, 1, 2]
        .map((i) =>
          Math.round(ca[i] * frac + cb[i] * (1 - frac))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  };
  const computeMutedShare = (ink, ground) => {
    const surface =
      lum(ground) > 0.4
        ? mixHex(ink, ground, 0.05)
        : mixHex(ink, ground, 0.11);
    for (let share = 60; share <= 100; share += 1) {
      if (ratio(mixHex(ink, ground, share / 100), surface) >= 4.5) return share;
    }
    return 100;
  };

  function checked(t) {
    if (!t || typeof t !== 'object') return null;
    let colors = null;
    if (t.colors !== null && t.colors !== undefined) {
      const ink = isHex(t.colors.ink) ? t.colors.ink.toLowerCase() : null;
      const ground = isHex(t.colors.ground) ? t.colors.ground.toLowerCase() : null;
      if (!ink || !ground || ratio(ink, ground) < CONTRAST_FLOOR) return null;
      colors = { ink, ground };
    }
    const tone =
      t.tone === 'light' || t.tone === 'dark' || t.tone === 'system'
        ? t.tone
        : colors
          ? lum(colors.ground) > 0.4
            ? 'light'
            : 'dark'
          : 'system';
    const pattern = PATTERNS.includes(t.pattern) ? t.pattern : null;
    const shape = SHAPES.includes(t.shape) ? t.shape : null;
    const density = whole(t.density, 5, 13);
    const radius = whole(t.radius, 0, 16);
    if (!pattern || !shape || density === null || radius === null) return null;
    const muted =
      t.muted === undefined || t.muted === null
        ? colors
          ? computeMutedShare(colors.ink, colors.ground)
          : 60
        : whole(t.muted, 60, 100);
    if (muted === null) return null;
    return { colors, tone, pattern, shape, density, radius, muted };
  }

  let current = { ...DEFAULT };

  function apply(t) {
    const theme = checked(t);
    if (!theme) return false;
    current = theme;
    if (theme.colors) {
      root.style.setProperty('--ink', theme.colors.ink);
      root.style.setProperty('--ground', theme.colors.ground);
      root.dataset.tone = lum(theme.colors.ground) > 0.4 ? 'light' : 'dark';
    } else if (theme.tone === 'light') {
      root.style.setProperty('--ink', '#000000');
      root.style.setProperty('--ground', '#ffffff');
      root.dataset.tone = 'light';
    } else if (theme.tone === 'dark') {
      root.style.setProperty('--ink', '#ffffff');
      root.style.setProperty('--ground', '#000000');
      root.dataset.tone = 'dark';
    } else {
      root.style.removeProperty('--ink');
      root.style.removeProperty('--ground');
      delete root.dataset.tone;
    }
    root.style.setProperty('--radius', theme.radius + 'px');
    root.style.setProperty('--muted-share', theme.muted + '%');
    return true;
  }

  // Browser UI never zooms: Cmd/Ctrl+wheel and trackpad pinch (which Chromium
  // sends as Ctrl+wheel) are refused on every ass surface, and the WebKit
  // gesture events are refused where an engine sends them.
  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  }, { passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }

  // `?modal=1`: the page is the whole of a native floating modal window.
  // Stylesheets fit it edge to edge under `html[data-modal="1"]`, and Esc
  // closes the window unless something inside took the key: a sub-dialog
  // that stopped it, a field being edited, or a page handler that already
  // acted on it (those call preventDefault). This listener is added before
  // any page script, so it decides once dispatch has finished.
  const isModal = new URLSearchParams(location.search).get('modal') === '1';
  if (isModal) {
    root.dataset.modal = '1';
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (typeof chrome === 'undefined' || typeof chrome.send !== 'function') return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      setTimeout(() => {
        if (!e.defaultPrevented) chrome.send('ass.closeSelf', []);
      }, 0);
    });
    // A page without a close button of its own carries `[data-modal-close]`,
    // shown only in modal mode by its stylesheet.
    document.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target.closest('[data-modal-close]') : null;
      if (target && typeof chrome !== 'undefined' && typeof chrome.send === 'function') {
        chrome.send('ass.closeSelf', []);
      }
    });
  }

  window.assTheme = {
    apply,
    isModal,
    get current() {
      return current;
    },
    lum,
    ratio,
    CONTRAST_FLOOR,
    DEFAULT,
    sendWithPromise,
    addWebUIListener,
  };
})();
