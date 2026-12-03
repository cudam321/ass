/* ass — Unified Circular Harmonic Color Studio (`window.assColorPicker`).
 *
 * Perceptual OKLab / OKLCH circular color wheel + orbital multi-dot harmony +
 * reactive cubic-Bezier wavy slider + paginated curated swatch strip +
 * WCAG >= 7.5:1 analytical contrast solver. Zero inline styles/HTML. */
(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CONTRAST_FLOOR = 7.55; // Safe margin above C++ 7.50:1 gate.

  // Preset IDs match C++ (`ass_webui_controller.cc`) & host preset maps cleanly.
  const DEFAULT_PRESETS = [
    { id: 'system', label: 'System', auto: true },
    { id: 'mono-dark', label: 'Ink', ink: '#ffffff', ground: '#000000' },
    { id: 'mono-light', label: 'Paper', ink: '#000000', ground: '#ffffff' },
    { id: 'blueprint', label: 'Blueprint', ink: '#eef4ff', ground: '#0a1628' },
    { id: 'paper', label: 'Warm Paper', ink: '#1a1714', ground: '#f5efe6' },
    { id: 'signal', label: 'Signal', ink: '#ff8a6a', ground: '#09090b' },
    { id: 'moss', label: 'Moss', ink: '#ddf3e4', ground: '#0d1b14' },
    { id: 'cobalt', label: 'Cobalt', ink: '#0a1933', ground: '#edf3ff' },
    { id: 'espresso', label: 'Espresso', ink: '#f5e9dc', ground: '#17110d' },
    { id: 'terminal', label: 'Terminal', ink: '#7cff9b', ground: '#07110a' },
    { id: 'plum', label: 'Plum', ink: '#f7ebf9', ground: '#180e1c' },
    { id: 'graphite', label: 'Graphite', ink: '#f2f2f3', ground: '#141416' },
    { id: 'fjord', label: 'Fjord', ink: '#e7f2f8', ground: '#0c1b26' },
    { id: 'matcha', label: 'Matcha', ink: '#10261c', ground: '#eaf4ec' },
    { id: 'dusk', label: 'Dusk Rose', ink: '#fcebf2', ground: '#1d1016' },
    { id: 'porcelain', label: 'Porcelain', ink: '#18181b', ground: '#faf8f5' },
  ];

  const INSPIRE_PAIRS = [
    ['#eef4ff', '#0a1628', 'comp'],
    ['#10261c', '#eaf4ec', 'analog'],
    ['#fcebf2', '#1d1016', 'split'],
    ['#0a1933', '#edf3ff', 'analog'],
    ['#ff8a6a', '#09090b', 'comp'],
    ['#1f1712', '#f7ede2', 'analog'],
    ['#e7f2f8', '#0c1b26', 'analog'],
    ['#7cff9b', '#07110a', 'comp'],
    ['#f7ebf9', '#180e1c', 'split'],
    ['#1c1124', '#f7f0fa', 'comp'],
    ['#f5e9dc', '#17110d', 'analog'],
    ['#ddf3e4', '#0d1b14', 'analog'],
  ];

  const HARMONY_ORDER = ['single', 'comp', 'split', 'analog'];
  const HARMONY_META = {
    single: { label: 'Auto Ink', title: 'Harmony: Auto Ink (click to pair)' },
    comp: { label: 'Comp', title: 'Harmony: Complementary 180° (click to cycle)' },
    split: { label: 'Split', title: 'Harmony: Split 145° (click to cycle)' },
    analog: { label: 'Analog', title: 'Harmony: Analogous 38° (click to cycle)' },
    free: { label: 'Custom', title: 'Harmony: Free dual-orb (click for Complementary)' },
  };
  const HARMONY_OFFSETS_DEG = {
    comp: 180,
    split: 145,
    analog: 38,
  };

  // ------------------------------------------------------------------ OKLab / WCAG math

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function normalizeHex(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim().toLowerCase();
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (!m) return null;
    const h = m[1];
    if (h.length === 3) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
    return `#${h}`;
  }

  function hexToRgb(hex) {
    const clean = normalizeHex(hex) || '#000000';
    return [
      parseInt(clean.slice(1, 3), 16),
      parseInt(clean.slice(3, 5), 16),
      parseInt(clean.slice(5, 7), 16),
    ];
  }

  function rgbToHex(r, g, b) {
    const to2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`;
  }

  function srgbToLinear(c) {
    const x = clamp(c, 0, 255) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }

  function linearToSrgb(c) {
    const clamped = clamp(c, 0, 1);
    const x = clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * (clamped ** (1 / 2.4)) - 0.055;
    return clamp(x * 255, 0, 255);
  }

  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex);
    return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
  }

  function contrast(hexA, hexB) {
    const a = luminance(hexA);
    const b = luminance(hexB);
    const hi = Math.max(a, b);
    const lo = Math.min(a, b);
    return (hi + 0.05) / (lo + 0.05);
  }

  function rgbToOklab(r, g, b) {
    const lr = srgbToLinear(r);
    const lg = srgbToLinear(g);
    const lb = srgbToLinear(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }

  function oklabToLinearRgb(L, a, b) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    return [
      +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
  }

  function inLinearGamut(lr, lg, lb) {
    return lr >= -1e-4 && lr <= 1 + 1e-4 &&
      lg >= -1e-4 && lg <= 1 + 1e-4 &&
      lb >= -1e-4 && lb <= 1 + 1e-4;
  }

  // Converts OKLCH (L in 0..1, C >= 0, hDeg in 0..360) -> sRGB hex, preserving L & hue
  // cleanly by scaling chroma inward along constant (L, h) if out of sRGB cube.
  function oklchToHex(L, C, hDeg) {
    const lClamped = clamp(L, 0, 1);
    if (lClamped <= 0.002) return '#000000';
    if (lClamped >= 0.998) return '#ffffff';
    const rad = (hDeg * Math.PI) / 180;
    const cosH = Math.cos(rad);
    const sinH = Math.sin(rad);

    let lo = 0;
    let hi = Math.max(0, C);
    let best = oklabToLinearRgb(lClamped, hi * cosH, hi * sinH);
    if (!inLinearGamut(best[0], best[1], best[2])) {
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) * 0.5;
        const cand = oklabToLinearRgb(lClamped, mid * cosH, mid * sinH);
        if (inLinearGamut(cand[0], cand[1], cand[2])) {
          lo = mid;
          best = cand;
        } else {
          hi = mid;
        }
      }
      best = oklabToLinearRgb(lClamped, lo * cosH, lo * sinH);
    }
    return rgbToHex(
      linearToSrgb(best[0]),
      linearToSrgb(best[1]),
      linearToSrgb(best[2]),
    );
  }

  // Maps normalized circular wheel vector (ux, uy, |u| <= 1) + polarity + depth (0..1)
  // to an architectural Space ground color in OKLCH.
  function wheelToGroundHex(ux, uy, polarity, depth) {
    const r = Math.min(1, Math.hypot(ux, uy));
    if (r < 0.015 && depth < 0.04) {
      return polarity === 'light' ? '#ffffff' : '#000000';
    }
    const rPow = r ** 1.15;
    const hDeg = ((Math.atan2(uy, ux) * 180) / Math.PI + 360) % 360;
    if (polarity === 'light') {
      // Paper center stays whisper-clean; outer orbit reaches lush pastels/mineral tints.
      const L = clamp(1.0 - depth * 0.095 - rPow * (0.018 + depth * 0.032), 0.85, 1.0);
      const C = rPow * (0.022 + depth * 0.095);
      return oklchToHex(L, C, hDeg);
    }
    // Dark obsidian center rises gracefully into velvet dusk neutrals & deep Space tones.
    const L = clamp(depth * 0.21 + rPow * (0.055 + depth * 0.045), 0.0, 0.28);
    const C = rPow * (0.024 + depth * 0.11);
    return oklchToHex(L, C, hDeg);
  }

  function solveHighContrastInk(groundHex, polarity, hDeg, targetC, targetContrast) {
    const floor = Math.max(CONTRAST_FLOOR, targetContrast);
    const fallback = polarity === 'light' ? '#000000' : '#ffffff';

    if (polarity === 'light') {
      let lo = 0.0;
      let hi = 0.56;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) * 0.5;
        const cand = oklchToHex(mid, targetC, hDeg);
        if (contrast(cand, groundHex) >= floor) lo = mid;
        else hi = mid;
      }
      const hex = oklchToHex(lo, targetC, hDeg);
      if (contrast(hex, groundHex) >= CONTRAST_FLOOR) return hex;
      // Taper chroma softly until contrast floor is satisfied.
      for (let k = 0.7; k >= 0; k -= 0.2) {
        const cCand = oklchToHex(Math.max(0, lo - 0.04), targetC * k, hDeg);
        if (contrast(cCand, groundHex) >= CONTRAST_FLOOR) return cCand;
      }
      return fallback;
    }

    let lo = 0.56;
    let hi = 1.0;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) * 0.5;
      const cand = oklchToHex(mid, targetC, hDeg);
      if (contrast(cand, groundHex) >= floor) hi = mid;
      else lo = mid;
    }
    const hex = oklchToHex(hi, targetC, hDeg);
    if (contrast(hex, groundHex) >= CONTRAST_FLOOR) return hex;
    for (let k = 0.7; k >= 0; k -= 0.2) {
      const cCand = oklchToHex(Math.min(1, hi + 0.04), targetC * k, hDeg);
      if (contrast(cCand, groundHex) >= CONTRAST_FLOOR) return cCand;
    }
    return fallback;
  }

  // Computes an auto-harmonized high-contrast Ink for any Ground (>= 8.5:1).
  function autoInkForGround(groundHex, polarity) {
    const [L, a, b] = rgbToOklab(...hexToRgb(groundHex));
    const C = Math.hypot(a, b);
    const hDeg = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    const pol = polarity || (L < 0.48 ? 'dark' : 'light');
    if (C < 0.008) return pol === 'light' ? '#000000' : '#ffffff';
    return solveHighContrastInk(groundHex, pol, hDeg, Math.min(0.036, C * 0.45), 11.5);
  }

  // Maps secondary Ink orb polar coords (ux, uy) to rich tinted ink guaranteed >= 7.5:1.
  function wheelToInkHex(ux, uy, groundHex, polarity) {
    const r = Math.min(1, Math.hypot(ux, uy));
    const hDeg = ((Math.atan2(uy, ux) * 180) / Math.PI + 360) % 360;
    const targetC = (r ** 1.05) * (polarity === 'light' ? 0.145 : 0.175);
    return solveHighContrastInk(groundHex, polarity, hDeg, targetC, 8.6);
  }

  // Inverse mapping from any saved Ground hex -> circular wheel vector + depth.
  function groundHexToWheel(groundHex, polarity) {
    const [L, a, b] = rgbToOklab(...hexToRgb(groundHex));
    const C = Math.hypot(a, b);
    let depth;
    if (polarity === 'light') {
      const dl = clamp((0.996 - L) / 0.135, 0, 1);
      const dc = clamp(C / 0.10, 0, 1);
      depth = clamp(dl * 0.65 + dc * 0.35, 0, 1);
    } else {
      const dl = clamp((L - 0.02) / 0.23, 0, 1);
      const dc = clamp(C / 0.12, 0, 1);
      depth = clamp(dl * 0.65 + dc * 0.35, 0, 1);
    }
    const maxC = polarity === 'light' ? 0.022 + depth * 0.095 : 0.024 + depth * 0.11;
    const r = C < 0.004 ? 0 : clamp((C / Math.max(0.03, maxC)) ** (1 / 1.15), 0.12, 0.94);
    const theta = Math.atan2(b, a);
    return {
      ux: r * Math.cos(theta),
      uy: r * Math.sin(theta),
      depth,
    };
  }

  function inkHexToWheel(inkHex, polarity) {
    const [, a, b] = rgbToOklab(...hexToRgb(inkHex));
    const C = Math.hypot(a, b);
    const maxC = polarity === 'light' ? 0.145 : 0.175;
    const r = C < 0.005 ? 0 : clamp((C / maxC) ** (1 / 1.05), 0.15, 0.92);
    const theta = Math.atan2(b, a);
    return {
      ux: r * Math.cos(theta),
      uy: r * Math.sin(theta),
      chroma: C,
    };
  }

  function computeHarmonicSecondary(ux, uy, harmony) {
    const deg = HARMONY_OFFSETS_DEG[harmony];
    if (deg === undefined) return null;
    const r = Math.hypot(ux, uy);
    const baseTheta = r < 0.06 ? -Math.PI * 0.35 : Math.atan2(uy, ux);
    const targetTheta = baseTheta + (deg * Math.PI) / 180;
    const secR = clamp(Math.max(0.46, r * 0.85), 0.36, 0.88);
    return {
      ux: secR * Math.cos(targetTheta),
      uy: secR * Math.sin(targetTheta),
    };
  }

  // ------------------------------------------------------------------ DOM helpers

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function svgEl(parts, vb = '0 0 16 16') {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('viewBox', vb);
    s.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of parts) {
      const p = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, String(v));
      s.append(p);
    }
    return s;
  }

  const ICONS = {
    light: [['circle', { cx: 8, cy: 8, r: 2.7 }], ['path', { d: 'M8 1.9v1.5M8 12.6v1.5M1.9 8h1.5M12.6 8h1.5M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M3.7 12.3l1.1-1.1M11.2 4.8l1.1-1.1' }]],
    dark: [['path', { d: 'M12.9 9.7A5.3 5.3 0 0 1 6.3 3.1a5.3 5.3 0 1 0 6.6 6.6Z' }]],
    plus: [['path', { d: 'M8 3.2v9.6M3.2 8h9.6' }]],
    minus: [['path', { d: 'M3.2 8h9.6' }]],
    harmony: [['circle', { cx: 6.2, cy: 8, r: 3.4 }], ['circle', { cx: 9.8, cy: 8, r: 3.4 }]],
    swap: [['path', { d: 'M4.5 3v10M2.6 5l1.9-2 1.9 2M11.5 13V3M9.6 11l1.9 2 1.9-2' }]],
    inspire: [['path', { d: 'M8 2.2l1.1 3.1 3.1 1.1-3.1 1.1L8 10.6 6.9 7.5 3.8 6.4l3.1-1.1Z' }], ['path', { d: 'M12.4 10.6l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5Z' }]],
    chevL: [['path', { d: 'M10 3.5 5.5 8 10 12.5' }]],
    chevR: [['path', { d: 'M6 3.5 10.5 8 6 12.5' }]],
    chevD: [['path', { d: 'M4 6 8 10 12 6' }]],
  };

  // Analytic C1-continuous cubic-Bezier wave path interpolator (flat line at t=0 ->
  // flowing sinusoidal ribbon at t=1) matching Zen's #interpolateWavePath craft.
  function buildCubicWavePath(width, height, depth) {
    const mid = height / 2;
    const t = clamp(depth, 0, 1);
    const padX = 5;
    const span = width - padX * 2;
    if (t <= 0.015) {
      return `M ${padX} ${mid.toFixed(1)} L ${(width - padX).toFixed(1)} ${mid.toFixed(1)}`;
    }
    const halfWaves = 10; // 5 smooth full sine periods across slider
    const hw = span / halfWaves;
    const dx = hw * 0.4244;
    const baseAmp = 1.1 + t * 6.4;
    let d = `M ${padX.toFixed(1)} ${mid.toFixed(1)}`;
    for (let i = 0; i < halfWaves; i++) {
      const x0 = padX + i * hw;
      const x1 = x0 + hw;
      // Gentle endpoint envelope so curve meets left/right track smoothly
      const uMid = (i + 0.5) / halfWaves;
      const env = 0.52 + 0.48 * Math.sin(Math.PI * uMid);
      const sign = i % 2 === 0 ? -1 : 1;
      const yCtrl = mid + sign * (1.3333 * baseAmp * env);
      d += ` C ${(x0 + dx).toFixed(1)} ${yCtrl.toFixed(1)} ${(x1 - dx).toFixed(1)} ${yCtrl.toFixed(1)} ${x1.toFixed(1)} ${mid.toFixed(1)}`;
    }
    return d;
  }

  // ------------------------------------------------------------------ mount()

  function mount(container, opts = {}) {
    if (!container) return null;
    const compact = Boolean(opts.compact);
    const allowInherit = Boolean(opts.allowInherit);
    const autoId = allowInherit ? 'inherit' : 'system';
    const autoLabel = allowInherit ? 'Follow' : 'Auto';
    const autoTitle = allowInherit ? 'Follow browser theme' : 'Follow macOS appearance';
    const autoPillName = allowInherit ? 'Follow browser' : 'System';
    const presets = Array.isArray(opts.presets) && opts.presets.length
      ? opts.presets
      : DEFAULT_PRESETS.map((p) => (p.auto ? { id: autoId, label: autoPillName, auto: true } : p));
    const onPreview = typeof opts.onPreview === 'function' ? opts.onPreview : () => {};
    const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};

    const osDark = matchMedia('(prefers-color-scheme: dark)');
    const state = {
      mode: autoId, // 'system' | 'inherit' | 'custom'
      presetId: autoId,
      polarity: osDark.matches ? 'dark' : 'light',
      ink: osDark.matches ? '#ffffff' : '#000000',
      ground: osDark.matches ? '#000000' : '#ffffff',
      ux: 0.34,
      uy: -0.22,
      depth: 0.52,
      harmony: 'single', // 'single' | 'comp' | 'split' | 'analog' | 'free'
      inkUx: -0.52,
      inkUy: 0.34,
      inspireIdx: 0,
      hexOpen: false,
    };

    const root = el('div', compact ? 'acp is-compact' : 'acp');

    // 1. Elevated Circular Harmonic Stage
    const stage = el('div', 'acp-stage');
    const stageHead = el('div', 'acp-stage-head');

    const modeBar = el('div', 'acp-mode-bar');
    modeBar.setAttribute('role', 'group');
    modeBar.setAttribute('aria-label', 'Appearance polarity');

    const btnAuto = el('button', 'acp-mode-btn', autoLabel);
    btnAuto.type = 'button';
    btnAuto.title = autoTitle;
    btnAuto.setAttribute('aria-label', autoTitle);

    const btnLight = el('button', 'acp-mode-btn');
    btnLight.type = 'button';
    btnLight.title = 'Light palette';
    btnLight.setAttribute('aria-label', 'Light palette');
    btnLight.append(svgEl(ICONS.light));

    const btnDark = el('button', 'acp-mode-btn');
    btnDark.type = 'button';
    btnDark.title = 'Dark palette';
    btnDark.setAttribute('aria-label', 'Dark palette');
    btnDark.append(svgEl(ICONS.dark));
    modeBar.append(btnAuto, btnLight, btnDark);

    const padActions = el('div', 'acp-pad-actions');
    const btnAddInk = el('button', 'acp-act-btn');
    btnAddInk.type = 'button';
    btnAddInk.title = 'Add / remove secondary ink accent orb';
    btnAddInk.setAttribute('aria-label', 'Toggle custom ink orb');
    const addInkSvg = svgEl(ICONS.plus);
    const addInkPath = addInkSvg.querySelector('path');
    btnAddInk.append(addInkSvg);

    const btnHarmony = el('button', 'acp-act-btn is-harmony');
    btnHarmony.type = 'button';
    btnHarmony.title = HARMONY_META.single.title;
    btnHarmony.setAttribute('aria-label', 'Cycle orb harmony');
    const harmonyLbl = el('span', 'acp-harmony-label', HARMONY_META.single.label);
    btnHarmony.append(svgEl(ICONS.harmony), harmonyLbl);

    const btnSwap = el('button', 'acp-act-btn');
    btnSwap.type = 'button';
    btnSwap.title = 'Swap ink and background';
    btnSwap.setAttribute('aria-label', 'Swap ink and background');
    btnSwap.append(svgEl(ICONS.swap));

    const btnInspire = el('button', 'acp-act-btn');
    btnInspire.type = 'button';
    btnInspire.title = 'Inspire me with a harmonious pair';
    btnInspire.setAttribute('aria-label', 'Inspire me');
    btnInspire.append(svgEl(ICONS.inspire));
    padActions.append(btnAddInk, btnHarmony, btnSwap, btnInspire);

    stageHead.append(modeBar, padActions);

    // Circular OKLCH color wheel
    const wheel = el('div', 'acp-wheel');
    const wheelClip = el('div', 'acp-wheel-clip');
    const wheelCanvas = el('canvas', 'acp-wheel-canvas');
    wheelCanvas.setAttribute('aria-hidden', 'true');
    wheelClip.append(wheelCanvas);

    // Subtle concentric guide rings + dynamic chord between orbs
    const orbitSvg = document.createElementNS(SVG_NS, 'svg');
    orbitSvg.setAttribute('class', 'acp-orbit-svg');
    orbitSvg.setAttribute('viewBox', '0 0 200 200');
    orbitSvg.setAttribute('aria-hidden', 'true');
    const ringInner = document.createElementNS(SVG_NS, 'circle');
    ringInner.setAttribute('class', 'acp-orbit-ring');
    ringInner.setAttribute('cx', '100');
    ringInner.setAttribute('cy', '100');
    ringInner.setAttribute('r', '34');
    const ringOuter = document.createElementNS(SVG_NS, 'circle');
    ringOuter.setAttribute('class', 'acp-orbit-ring');
    ringOuter.setAttribute('cx', '100');
    ringOuter.setAttribute('cy', '100');
    ringOuter.setAttribute('r', '68');
    const chordPath = document.createElementNS(SVG_NS, 'path');
    chordPath.setAttribute('class', 'acp-orbit-chord');
    orbitSvg.append(ringInner, ringOuter, chordPath);

    const wheelHint = el('span', 'acp-wheel-hint', allowInherit ? 'Follows browser · Click wheel' : 'System · Click wheel');

    const orbPrimary = el('div', 'acp-orb is-primary');
    orbPrimary.tabIndex = 0;
    orbPrimary.setAttribute('role', 'slider');
    orbPrimary.setAttribute('aria-label', 'Background color orb (arrow keys adjust hue and richness)');

    const orbSecondary = el('div', 'acp-orb is-secondary');
    orbSecondary.tabIndex = 0;
    orbSecondary.hidden = true;
    orbSecondary.setAttribute('role', 'slider');
    orbSecondary.setAttribute('aria-label', 'Ink accent orb (arrow keys adjust hue and richness)');

    wheel.append(wheelClip, orbitSvg, wheelHint, orbPrimary, orbSecondary);
    stage.append(stageHead, wheel);

    // 2. Paginated Curated Circular Preset Strip
    const presetsRow = el('div', 'acp-presets-row');
    const navPrev = el('button', 'acp-nav-btn');
    navPrev.type = 'button';
    navPrev.title = 'Previous swatches';
    navPrev.setAttribute('aria-label', 'Scroll swatches left');
    navPrev.append(svgEl(ICONS.chevL));

    const dotsScroll = el('div', 'acp-dots-scroll');
    dotsScroll.setAttribute('role', 'group');
    dotsScroll.setAttribute('aria-label', 'Curated color pairs');

    const dotButtons = [];
    for (const p of presets) {
      const b = el('button', p.auto ? 'acp-dot is-auto' : 'acp-dot');
      b.type = 'button';
      b.dataset.preset = p.id;
      b.title = p.label;
      b.setAttribute('aria-label', p.label);
      b.setAttribute('aria-pressed', 'false');
      if (!p.auto) {
        b.style.setProperty('--dot-ground', p.ground);
        b.style.setProperty('--dot-ink', p.ink);
        b.style.setProperty('--dot-glow', p.ink);
      }
      b.addEventListener('click', () => {
        triggerSettle();
        if (p.auto) {
          btnAuto.click();
          return;
        }
        applyExactPair(p.ink, p.ground, { id: p.id, commit: true });
      });
      dotsScroll.append(b);
      dotButtons.push(b);
    }

    const navNext = el('button', 'acp-nav-btn');
    navNext.type = 'button';
    navNext.title = 'More swatches';
    navNext.setAttribute('aria-label', 'Scroll swatches right');
    navNext.append(svgEl(ICONS.chevR));

    function updateNavButtons() {
      const maxScroll = Math.max(0, dotsScroll.scrollWidth - dotsScroll.clientWidth);
      const ovL = dotsScroll.scrollLeft > 2;
      const ovR = maxScroll > 2 && dotsScroll.scrollLeft < maxScroll - 2;
      navPrev.disabled = !ovL;
      navNext.disabled = !ovR;
      dotsScroll.dataset.overflowLeft = String(ovL);
      dotsScroll.dataset.overflowRight = String(ovR);
    }

    navPrev.addEventListener('click', () => {
      dotsScroll.scrollBy({ left: -136, behavior: 'smooth' });
    });
    navNext.addEventListener('click', () => {
      dotsScroll.scrollBy({ left: 136, behavior: 'smooth' });
    });
    dotsScroll.addEventListener('scroll', updateNavButtons, { passive: true });
    presetsRow.append(navPrev, dotsScroll, navNext);

    // 3. Reactive Zen-Style Cubic-Bezier Wavy Depth Slider
    const waveRow = el('div', 'acp-wave-row');
    const waveWrap = el('div', 'acp-wave-wrap');

    const waveUid = 'acp-clip-' + Math.random().toString(36).slice(2, 8);
    const waveSvg = document.createElementNS(SVG_NS, 'svg');
    waveSvg.setAttribute('class', 'acp-wave-svg');
    waveSvg.setAttribute('viewBox', '0 0 240 28');
    waveSvg.setAttribute('preserveAspectRatio', 'none');
    waveSvg.setAttribute('aria-hidden', 'true');

    const defs = document.createElementNS(SVG_NS, 'defs');
    const clipPath = document.createElementNS(SVG_NS, 'clipPath');
    clipPath.setAttribute('id', waveUid);
    const clipRect = document.createElementNS(SVG_NS, 'rect');
    clipRect.setAttribute('x', '0');
    clipRect.setAttribute('y', '0');
    clipRect.setAttribute('width', '125');
    clipRect.setAttribute('height', '28');
    clipPath.append(clipRect);
    defs.append(clipPath);

    const waveBgPath = document.createElementNS(SVG_NS, 'path');
    waveBgPath.setAttribute('class', 'acp-wave-bg');
    const waveFgPath = document.createElementNS(SVG_NS, 'path');
    waveFgPath.setAttribute('class', 'acp-wave-fg');
    waveFgPath.setAttribute('clip-path', `url(#${waveUid})`);
    waveSvg.append(defs, waveBgPath, waveFgPath);

    const waveThumb = el('div', 'acp-wave-thumb');
    const waveInput = el('input', 'acp-wave-input');
    waveInput.type = 'range';
    waveInput.min = '0';
    waveInput.max = '100';
    waveInput.step = '1';
    waveInput.value = String(Math.round(state.depth * 100));
    waveInput.setAttribute('aria-label', 'Color tone and vibrance depth');
    waveWrap.append(waveSvg, waveThumb, waveInput);

    const depthTag = el('span', 'acp-depth-tag', `${Math.round(state.depth * 100)}%`);
    waveRow.append(waveWrap, depthTag);

    // 4. Footer Pair Pill + WCAG Contrast + Interruptible Hex Collapse Drawer
    const foot = el('div', 'acp-foot');
    const pairPill = el('button', 'acp-pair-pill');
    pairPill.type = 'button';
    pairPill.title = 'Inspect or type exact #rrggbb hex values';
    pairPill.setAttribute('aria-expanded', 'false');
    const pairChip = el('span', 'acp-pair-chip');
    const pairText = el('span', '', autoPillName);
    const pairChev = svgEl(ICONS.chevD);
    pairChev.setAttribute('class', 'acp-pair-chev');
    pairPill.append(pairChip, pairText, pairChev);

    const contrastEl = el('span', 'acp-contrast', '21.0 : 1');
    foot.append(pairPill, contrastEl);

    const hexCollapse = el('div', 'acp-hex-collapse');
    hexCollapse.dataset.open = 'false';
    const hexInner = el('div', 'acp-hex-collapse-inner');
    const hexDrawer = el('div', 'acp-hex-drawer');

    const gGroup = el('div', 'acp-hex-group');
    const gLab = el('label', '', 'Background');
    const gInput = el('input', 'acp-hex-input');
    gInput.type = 'text';
    gInput.maxLength = 7;
    gInput.spellcheck = false;
    gInput.autocomplete = 'off';
    const gId = 'acp-g-' + Math.random().toString(36).slice(2, 7);
    gLab.htmlFor = gId;
    gInput.id = gId;
    gGroup.append(gLab, gInput);

    const iGroup = el('div', 'acp-hex-group');
    const iLab = el('label', '', 'Ink');
    const iInput = el('input', 'acp-hex-input');
    iInput.type = 'text';
    iInput.maxLength = 7;
    iInput.spellcheck = false;
    iInput.autocomplete = 'off';
    const iId = 'acp-i-' + Math.random().toString(36).slice(2, 7);
    iLab.htmlFor = iId;
    iInput.id = iId;
    iGroup.append(iLab, iInput);

    hexDrawer.append(gGroup, iGroup);
    hexInner.append(hexDrawer);
    hexCollapse.append(hexInner);

    pairPill.addEventListener('click', () => {
      state.hexOpen = !state.hexOpen;
      hexCollapse.dataset.open = state.hexOpen ? 'true' : 'false';
      pairPill.setAttribute('aria-expanded', String(state.hexOpen));
      if (state.hexOpen) {
        gInput.setAttribute('aria-invalid', 'false');
        iInput.setAttribute('aria-invalid', 'false');
      }
      if (typeof opts.onResize === 'function') opts.onResize();
    });

    root.append(stage, presetsRow, waveRow, foot, hexCollapse);
    container.replaceChildren(root);

    // ------------------------------------------------------------------ rendering

    let wheelDia = compact ? 160 : 214;
    let lastWheelKey = '';
    let settleTimer = 0;

    function triggerSettle() {
      wheel.classList.add('is-settling');
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = 0;
        wheel.classList.remove('is-settling');
      }, 340);
    }

    function drawWheel(force = false) {
      const rect = wheel.getBoundingClientRect();
      if (rect.width > 20) wheelDia = rect.width;
      const key = `${Math.round(wheelDia)}:${state.polarity}:${Math.round(state.depth * 100)}`;
      if (!force && key === lastWheelKey) return;
      lastWheelKey = key;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.max(1, Math.round(wheelDia * dpr));
      if (wheelCanvas.width !== px || wheelCanvas.height !== px) {
        wheelCanvas.width = px;
        wheelCanvas.height = px;
      }
      const ctx = wheelCanvas.getContext('2d');
      if (!ctx) return;

      // Render smooth offscreen circular OKLCH wheel, then draw scaled cleanly.
      const g = 96;
      const img = ctx.createImageData(g, g);
      const data = img.data;
      const half = (g - 1) * 0.5;
      for (let y = 0; y < g; y++) {
        const uy = (y - half) / half;
        for (let x = 0; x < g; x++) {
          const ux = (x - half) / half;
          const dist = Math.hypot(ux, uy);
          const hex = wheelToGroundHex(
            dist > 1 ? ux / dist : ux,
            dist > 1 ? uy / dist : uy,
            state.polarity,
            state.depth,
          );
          const [r, gCh, b] = hexToRgb(hex);
          const idx = (y * g + x) * 4;
          data[idx] = r;
          data[idx + 1] = gCh;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
      const tmp = document.createElement('canvas');
      tmp.width = g;
      tmp.height = g;
      tmp.getContext('2d').putImageData(img, 0, 0);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tmp, 0, 0, wheelDia, wheelDia);

      // Architectural radial dot-matrix texture inside the wheel
      ctx.fillStyle = state.polarity === 'dark' ? 'rgba(255,255,255,0.065)' : 'rgba(0,0,0,0.055)';
      const step = 9;
      for (let y = 5; y < wheelDia; y += step) {
        for (let x = 5; x < wheelDia; x += step) {
          ctx.fillRect(x, y, 1, 1);
        }
      }
      ctx.restore();
    }

    function wheelRadiusPx() {
      const orbInset = compact ? 15 : 17;
      return Math.max(24, wheelDia * 0.5 - orbInset);
    }

    function positionOrbs() {
      const cx = wheelDia * 0.5;
      const cy = wheelDia * 0.5;
      const rad = wheelRadiusPx();

      const px = cx + state.ux * rad;
      const py = cy + state.uy * rad;
      orbPrimary.style.setProperty('--orb-color', state.ground);
      orbPrimary.style.transform =
        `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)` +
        (draggingOrb === 'primary' ? ' scale(1.16)' : '');

      const hasSec = state.harmony !== 'single' && state.mode !== autoId;
      orbSecondary.hidden = !hasSec;
      wheel.style.setProperty('--orb-guide', state.ink);

      const svgPx = 100 + state.ux * 78;
      const svgPy = 100 + state.uy * 78;
      if (hasSec) {
        const ix = cx + state.inkUx * rad;
        const iy = cy + state.inkUy * rad;
        orbSecondary.style.setProperty('--orb-color', state.ink);
        orbSecondary.style.transform =
          `translate3d(${ix.toFixed(1)}px, ${iy.toFixed(1)}px, 0) translate(-50%, -50%)` +
          (draggingOrb === 'secondary' ? ' scale(1.18)' : '');
        const svgIx = 100 + state.inkUx * 78;
        const svgIy = 100 + state.inkUy * 78;
        chordPath.setAttribute(
          'd',
          `M 100 100 L ${svgPx.toFixed(1)} ${svgPy.toFixed(1)} M 100 100 L ${svgIx.toFixed(1)} ${svgIy.toFixed(1)}`,
        );
      } else {
        chordPath.setAttribute('d', `M 100 100 L ${svgPx.toFixed(1)} ${svgPy.toFixed(1)}`);
      }
    }

    function syncWave() {
      const pct = clamp(state.depth, 0, 1);
      const d = buildCubicWavePath(240, 28, pct);
      waveBgPath.setAttribute('d', d);
      waveFgPath.setAttribute('d', d);
      const fillX = 5 + pct * 230;
      clipRect.setAttribute('width', fillX.toFixed(1));
      const w = waveWrap.clientWidth || 240;
      const tx = 5 + pct * Math.max(0, w - 10);
      waveThumb.style.transform = `translate3d(${tx.toFixed(1)}px, -50%, 0) translateX(-50%)`;
      waveInput.value = String(Math.round(pct * 100));
      depthTag.textContent = `${Math.round(pct * 100)}%`;
    }

    function matchPresetId() {
      if (state.mode === autoId) return autoId;
      const gi = state.ground.toLowerCase();
      const ii = state.ink.toLowerCase();
      const hit = presets.find((p) => !p.auto && p.ground === gi && p.ink === ii);
      return hit ? hit.id : 'custom';
    }

    function syncUI(redrawWheel = false) {
      const isAuto = state.mode === autoId;
      const dual = state.harmony !== 'single' && !isAuto;
      wheel.classList.toggle('is-auto', isAuto);

      btnAuto.setAttribute('aria-pressed', String(isAuto));
      btnLight.setAttribute('aria-pressed', String(!isAuto && state.polarity === 'light'));
      btnDark.setAttribute('aria-pressed', String(!isAuto && state.polarity === 'dark'));

      addInkPath.setAttribute('d', dual ? 'M3.2 8h9.6' : 'M8 3.2v9.6M3.2 8h9.6');
      btnAddInk.setAttribute('aria-pressed', String(dual));
      btnAddInk.title = dual ? 'Remove custom ink orb (auto ink)' : 'Add secondary ink accent orb';

      const meta = HARMONY_META[state.harmony] || HARMONY_META.single;
      harmonyLbl.textContent = meta.label;
      btnHarmony.title = meta.title;
      btnHarmony.setAttribute('aria-pressed', String(state.harmony !== 'single' && !isAuto));

      state.presetId = matchPresetId();
      for (const b of dotButtons) {
        const pressed = b.dataset.preset === state.presetId;
        b.setAttribute('aria-pressed', String(pressed));
        if (pressed && document.contains(b)) {
          b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        }
      }

      if (redrawWheel) drawWheel(false);
      positionOrbs();
      syncWave();
      updateNavButtons();

      pairChip.style.setProperty('--pair-ground', state.ground);
      pairChip.style.setProperty('--pair-ink', state.ink);
      const presetObj = presets.find((p) => p.id === state.presetId);
      pairText.textContent = isAuto
        ? autoPillName
        : (presetObj ? presetObj.label : `${state.ground.toUpperCase()} · ${state.ink.toUpperCase()}`);
      const cr = Math.floor(contrast(state.ink, state.ground) * 10) / 10;
      contrastEl.textContent = `${cr.toFixed(1)} : 1`;

      if (document.activeElement !== gInput) gInput.value = state.ground;
      if (document.activeElement !== iInput) iInput.value = state.ink;
    }

    // rAF-coalesced preview emission keeps 120Hz wheel drags buttery without queuing work.
    let previewRaf = 0;
    function currentPayload() {
      return {
        mode: state.mode,
        presetId: state.presetId,
        ink: state.mode === autoId ? null : state.ink,
        ground: state.mode === autoId ? null : state.ground,
        contrast: contrast(state.ink, state.ground),
      };
    }

    function emit(commit) {
      if (commit) {
        if (previewRaf) {
          cancelAnimationFrame(previewRaf);
          previewRaf = 0;
        }
        const payload = currentPayload();
        onPreview(payload);
        onChange(payload);
        return;
      }
      if (!previewRaf) {
        previewRaf = requestAnimationFrame(() => {
          previewRaf = 0;
          onPreview(currentPayload());
        });
      }
    }

    function applyFromWheel(commit) {
      state.mode = 'custom';
      state.ground = wheelToGroundHex(state.ux, state.uy, state.polarity, state.depth);
      const harmOrb = computeHarmonicSecondary(state.ux, state.uy, state.harmony);
      if (harmOrb) {
        state.inkUx = harmOrb.ux;
        state.inkUy = harmOrb.uy;
      }
      state.ink = state.harmony === 'single'
        ? autoInkForGround(state.ground, state.polarity)
        : wheelToInkHex(state.inkUx, state.inkUy, state.ground, state.polarity);
      syncUI(false);
      emit(commit);
    }

    function applyExactPair(rawInk, rawGround, { id = null, harmony = null, commit = false } = {}) {
      const ink = normalizeHex(rawInk);
      const ground = normalizeHex(rawGround);
      if (!ink || !ground) return;
      state.mode = 'custom';
      state.ink = ink;
      state.ground = ground;
      state.polarity = luminance(ground) < 0.35 ? 'dark' : 'light';
      const mappedG = groundHexToWheel(ground, state.polarity);
      state.ux = mappedG.ux;
      state.uy = mappedG.uy;
      state.depth = mappedG.depth;

      const mappedI = inkHexToWheel(ink, state.polarity);
      const autoInk = autoInkForGround(ground, state.polarity);
      const isTintedInk = mappedI.chroma > 0.045 && contrast(ink, autoInk) > 1.06;
      if (harmony) {
        state.harmony = harmony;
        const hPos = computeHarmonicSecondary(state.ux, state.uy, harmony);
        if (hPos) {
          state.inkUx = hPos.ux;
          state.inkUy = hPos.uy;
        } else {
          state.inkUx = mappedI.ux;
          state.inkUy = mappedI.uy;
        }
      } else if (isTintedInk) {
        state.harmony = 'free';
        state.inkUx = mappedI.ux;
        state.inkUy = mappedI.uy;
      } else {
        state.harmony = 'single';
      }
      if (id) state.presetId = id;
      syncUI(true);
      emit(commit);
    }

    // ------------------------------------------------------------------ pointer drag on circular wheel

    let draggingOrb = null;

    function pointToUnitDisk(clientX, clientY) {
      const rect = wheel.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const rad = Math.max(24, wheelRadiusPx());
      const dx = (clientX - cx) / rad;
      const dy = (clientY - cy) / rad;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) return [dx / dist, dy / dist];
      return [dx, dy];
    }

    wheel.addEventListener('pointerdown', (e) => {
      if (e.button === 2) {
        if (e.target === orbSecondary && state.harmony !== 'single') {
          e.preventDefault();
          state.harmony = 'single';
          applyFromWheel(true);
        }
        return;
      }
      if (e.button !== 0) return;
      e.preventDefault();

      const fromAuto = state.mode === autoId;
      if (e.target === orbSecondary && !orbSecondary.hidden) {
        draggingOrb = 'secondary';
        state.harmony = 'free';
        orbSecondary.classList.add('is-dragging');
      } else {
        draggingOrb = 'primary';
        // Clicking anywhere on the wheel from Auto smoothly wakes & springs into custom.
        if (fromAuto || e.target !== orbPrimary) triggerSettle();
        orbPrimary.classList.add('is-dragging');
      }

      wheel.setPointerCapture(e.pointerId);
      const [ux, uy] = pointToUnitDisk(e.clientX, e.clientY);
      if (draggingOrb === 'secondary') {
        state.inkUx = ux;
        state.inkUy = uy;
      } else {
        state.ux = ux;
        state.uy = uy;
      }
      applyFromWheel(false);
    });

    wheel.addEventListener('contextmenu', (e) => {
      if (e.target === orbSecondary) e.preventDefault();
    });

    wheel.addEventListener('pointermove', (e) => {
      if (!draggingOrb) return;
      wheel.classList.remove('is-settling');
      const [ux, uy] = pointToUnitDisk(e.clientX, e.clientY);
      if (draggingOrb === 'secondary') {
        state.inkUx = ux;
        state.inkUy = uy;
      } else {
        state.ux = ux;
        state.uy = uy;
      }
      applyFromWheel(false);
    });

    const endDrag = (e) => {
      if (!draggingOrb) return;
      orbPrimary.classList.remove('is-dragging');
      orbSecondary.classList.remove('is-dragging');
      draggingOrb = null;
      if (wheel.hasPointerCapture(e.pointerId)) wheel.releasePointerCapture(e.pointerId);
      applyFromWheel(true);
    };
    wheel.addEventListener('pointerup', endDrag);
    wheel.addEventListener('pointercancel', endDrag);

    // Keyboard arrow support on both orbs (Left/Right rotate hue, Up/Down adjust richness)
    function bindOrbKeyboard(orbEl, which) {
      orbEl.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const stepRot = e.shiftKey ? 4 : 15;
        const stepRad = e.shiftKey ? 0.04 : 0.12;
        let x = which === 'primary' ? state.ux : state.inkUx;
        let y = which === 'primary' ? state.uy : state.inkUy;
        let r = Math.hypot(x, y);
        let deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
        if (e.key === 'ArrowLeft') deg = (deg - stepRot + 360) % 360;
        if (e.key === 'ArrowRight') deg = (deg + stepRot) % 360;
        if (e.key === 'ArrowUp') r = clamp(r + stepRad, 0, 1);
        if (e.key === 'ArrowDown') r = clamp(r - stepRad, 0, 1);
        const rad = (deg * Math.PI) / 180;
        const nx = r * Math.cos(rad);
        const ny = r * Math.sin(rad);
        if (which === 'primary') {
          state.ux = nx;
          state.uy = ny;
        } else {
          state.harmony = 'free';
          state.inkUx = nx;
          state.inkUy = ny;
        }
        triggerSettle();
        applyFromWheel(true);
      });
    }
    bindOrbKeyboard(orbPrimary, 'primary');
    bindOrbKeyboard(orbSecondary, 'secondary');

    // ------------------------------------------------------------------ mode & stage buttons

    btnAuto.addEventListener('click', () => {
      state.mode = autoId;
      state.polarity = osDark.matches ? 'dark' : 'light';
      state.ink = state.polarity === 'dark' ? '#ffffff' : '#000000';
      state.ground = state.polarity === 'dark' ? '#000000' : '#ffffff';
      state.harmony = 'single';
      syncUI(true);
      emit(true);
    });

    btnLight.addEventListener('click', () => {
      triggerSettle();
      state.mode = 'custom';
      state.polarity = 'light';
      drawWheel(true);
      applyFromWheel(true);
    });

    btnDark.addEventListener('click', () => {
      triggerSettle();
      state.mode = 'custom';
      state.polarity = 'dark';
      drawWheel(true);
      applyFromWheel(true);
    });

    btnAddInk.addEventListener('click', () => {
      triggerSettle();
      state.mode = 'custom';
      state.harmony = state.harmony === 'single' ? 'comp' : 'single';
      applyFromWheel(true);
    });

    btnHarmony.addEventListener('click', () => {
      triggerSettle();
      state.mode = 'custom';
      const idx = HARMONY_ORDER.indexOf(state.harmony);
      state.harmony = idx >= 0 ? HARMONY_ORDER[(idx + 1) % HARMONY_ORDER.length] : 'comp';
      applyFromWheel(true);
    });

    btnSwap.addEventListener('click', () => {
      triggerSettle();
      const nextGround = state.ink;
      const nextInk = state.ground;
      if (contrast(nextInk, nextGround) < CONTRAST_FLOOR) return;
      applyExactPair(nextInk, nextGround, { commit: true });
    });

    btnInspire.addEventListener('click', () => {
      triggerSettle();
      const [ink, ground, harm] = INSPIRE_PAIRS[state.inspireIdx % INSPIRE_PAIRS.length];
      state.inspireIdx += 1;
      applyExactPair(ink, ground, { harmony: harm, commit: true });
    });

    // ------------------------------------------------------------------ wavy slider

    waveInput.addEventListener('pointerdown', () => waveWrap.classList.add('is-dragging'));
    waveInput.addEventListener('pointerup', () => waveWrap.classList.remove('is-dragging'));
    waveInput.addEventListener('pointercancel', () => waveWrap.classList.remove('is-dragging'));
    waveInput.addEventListener('dblclick', () => {
      state.depth = 0.52;
      drawWheel(true);
      applyFromWheel(true);
    });
    waveInput.addEventListener('input', () => {
      state.depth = clamp(Number(waveInput.value) / 100, 0, 1);
      drawWheel(true);
      applyFromWheel(false);
    });
    waveInput.addEventListener('change', () => {
      state.depth = clamp(Number(waveInput.value) / 100, 0, 1);
      drawWheel(true);
      applyFromWheel(true);
    });

    // ------------------------------------------------------------------ exact hex inputs

    function commitHexInputs() {
      const gHex = normalizeHex(gInput.value);
      const iHex = normalizeHex(iInput.value);
      gInput.setAttribute('aria-invalid', String(!gHex));
      iInput.setAttribute('aria-invalid', String(!iHex));
      if (!gHex || !iHex) return;
      if (contrast(iHex, gHex) < CONTRAST_FLOOR) {
        iInput.setAttribute('aria-invalid', 'true');
        const fixed = autoInkForGround(gHex);
        contrastEl.textContent = `${contrast(iHex, gHex).toFixed(1)} : 1 (need >= 7.5)`;
        // Keep keyboard ergonomics smooth: only block commit if below floor; Enter/blur can repair on Tab
        iInput.dataset.suggested = fixed;
        return;
      }
      gInput.setAttribute('aria-invalid', 'false');
      iInput.setAttribute('aria-invalid', 'false');
      triggerSettle();
      applyExactPair(iHex, gHex, { commit: true });
    }

    for (const inp of [gInput, iInput]) {
      inp.addEventListener('input', () => {
        const gHex = normalizeHex(gInput.value);
        const iHex = normalizeHex(iInput.value);
        if (gHex && iHex) {
          const cr = contrast(iHex, gHex);
          contrastEl.textContent = `${(Math.floor(cr * 10) / 10).toFixed(1)} : 1`;
          if (cr >= CONTRAST_FLOOR) {
            gInput.setAttribute('aria-invalid', 'false');
            iInput.setAttribute('aria-invalid', 'false');
            applyExactPair(iHex, gHex, { commit: false });
          } else {
            iInput.setAttribute('aria-invalid', 'true');
          }
        }
      });
      inp.addEventListener('change', commitHexInputs);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitHexInputs();
        }
      });
    }

    // ------------------------------------------------------------------ ResizeObserver & public API

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        const r = wheel.getBoundingClientRect();
        if (r.width > 20 && Math.abs(r.width - wheelDia) > 1) {
          drawWheel(true);
          positionOrbs();
        }
        syncWave();
        updateNavButtons();
      });
      ro.observe(root);
    }

    function setValue(next) {
      if (!next || next.mode === 'system' || next.mode === 'inherit' || !next.ink || !next.ground) {
        state.mode = autoId;
        state.polarity = osDark.matches ? 'dark' : 'light';
        state.ink = state.polarity === 'dark' ? '#ffffff' : '#000000';
        state.ground = state.polarity === 'dark' ? '#000000' : '#ffffff';
        state.harmony = 'single';
        syncUI(true);
        return;
      }
      const ink = normalizeHex(next.ink) || '#ffffff';
      const ground = normalizeHex(next.ground) || '#000000';
      state.mode = 'custom';
      state.ink = ink;
      state.ground = ground;
      state.polarity = luminance(ground) < 0.35 ? 'dark' : 'light';
      const mappedG = groundHexToWheel(ground, state.polarity);
      state.ux = mappedG.ux;
      state.uy = mappedG.uy;
      state.depth = mappedG.depth;

      const mappedI = inkHexToWheel(ink, state.polarity);
      const autoInk = autoInkForGround(ground, state.polarity);
      const isTintedInk = mappedI.chroma > 0.045 && contrast(ink, autoInk) > 1.06;
      state.harmony = isTintedInk ? 'free' : 'single';
      state.inkUx = mappedI.ux;
      state.inkUy = mappedI.uy;
      syncUI(true);
    }

    function getValue() {
      return currentPayload();
    }

    setValue(opts.value);
    requestAnimationFrame(() => {
      drawWheel(true);
      positionOrbs();
      syncWave();
      updateNavButtons();
    });

    return {
      el: root,
      setValue,
      getValue,
      destroy() {
        if (ro) ro.disconnect();
        if (previewRaf) cancelAnimationFrame(previewRaf);
        if (settleTimer) clearTimeout(settleTimer);
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };
  }

  window.assColorPicker = {
    mount,
    DEFAULT_PRESETS,
    contrast,
    autoInkForGround,
  };
})();
