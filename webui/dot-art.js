// ass Shared Cushion-Lit Dot-Art & Turned-Mark ES Module
//
// Single shared renderer for ass://start, ass://theme, and ass://settings.
// Geometry rules (docs/DESIGN.md):
// - Turned mark: 1.18 width/height ratio; bowl (p=2.5) over two lobes (p=2.4)
//   built lobes-up and flipped so the cleft sits at the bottom center.
// - Honeycomb grid default (keeps rounded top round); matrix & spiral supported.
// - Cushion-lit dot shading with resting front light, pointer tracking,
//   loading spinner, dual counter-rotating agent lights, reduced-motion guard,
//   idle rAF throttling (~20 fps), and automatic hidden-tab pause.

export const TAU = Math.PI * 2;
export const HEIGHT = 2 / 1.18;
export const CLEFT = 0.15;
export const IDLE_FRAME_MS = 50;

export const norm = (x, y, z) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

export const KEY_LIGHT = norm(-0.24, -0.28, 0.93);

export const parseHex = (v) => {
  if (typeof v !== 'string') return null;
  let s = v.trim();
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    s = '#' + [...s.slice(1)].map((c) => c + c).join('');
  }
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : null;
};

const forms = Object.create(null);

function form(depth) {
  if (forms[depth]) return forms[depth];
  const H = HEIGHT;
  const h = 0.4 * H;
  const b = H - h;
  const pt = 2.4;
  const pb = 2.5;
  const ratio = (1 - (1 - depth / 0.4) ** pt) ** (1 / pt);
  const c = ratio / (1 + ratio);
  const a = 1 - c;
  const y0 = h - H / 2;
  const inside = (x, y) =>
    y >= y0
      ? Math.abs(x) ** pb + ((y - y0) / b) ** pb <= 1
      : (Math.abs(Math.abs(x) - c) / a) ** pt + ((y0 - y) / h) ** pt <= 1;
  const pw = (v, p) => Math.sign(v) * Math.abs(v) ** (2 / p);
  const N = 160;
  const lobe = [];
  let outline = [];
  for (let i = 0; i < N; i++) {
    const u = (i / N) * Math.PI;
    outline.push([pw(Math.cos(u), pb), y0 + b * pw(Math.sin(u), pb)]);
  }
  const end = Math.acos(-((c / a) ** (pt / 2)));
  for (let i = 0; i <= N; i++) {
    const u = (i / N) * end;
    lobe.push([c + a * pw(Math.cos(u), pt), y0 - h * pw(Math.sin(u), pt)]);
  }
  for (const [x, y] of lobe) outline.push([-x, y]);
  for (let i = N - 1; i > 0; i--) outline.push(lobe[i]);
  // Built lobes-up, then flipped vertically so the cleft sits at the bottom.
  outline = outline.map(([x, y]) => [x, -y]);
  const within = (x, y) => inside(x, -y);
  const near = (x, y) => {
    let best = 9;
    let bx = 0;
    let by = 0;
    for (const q of outline) {
      const d = (q[0] - x) ** 2 + (q[1] - y) ** 2;
      if (d < best) {
        best = d;
        bx = q[0];
        by = q[1];
      }
    }
    return [Math.sqrt(best), bx, by];
  };
  let deepest = 0;
  for (let x = -1; x <= 1; x += 0.05) {
    for (let y = -1; y <= 1; y += 0.05) {
      if (within(x, y)) deepest = Math.max(deepest, near(x, y)[0]);
    }
  }
  forms[depth] = { outline, inside: within, near, deepest, height: H };
  return forms[depth];
}

const cleftFor = (least) =>
  Math.min(0.3, Math.max(CLEFT, Math.round((least / HEIGHT) * 100) / 100));

const SAMPLES = Array.from({ length: 40 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 40);
  const a = i * 2.399963229728653;
  return [r * Math.cos(a), r * Math.sin(a)];
});

export function grid(pattern, n, add) {
  const s = 2 / n;
  if (pattern === 'spiral') {
    const count = Math.round(n * n * 1.1);
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt((i + 0.5) / count) * 1.19;
      const a = i * 2.399963229728653;
      add(r * Math.cos(a), r * Math.sin(a));
    }
  } else if (pattern === 'matrix') {
    const m = n + 2;
    for (let i = -m; i <= m; i++) {
      for (let j = -m; j <= m; j++) add((i + 0.5) * s, (j + 0.5) * s);
    }
  } else {
    const m = n + 3;
    const rise = (s * Math.sqrt(3)) / 2;
    for (let j = -m; j <= m; j++) {
      for (let i = -m; i <= m; i++) {
        add((i + (j & 1 ? 0.5 : 0)) * s, j * rise);
      }
    }
  }
}

const layoutCache = Object.create(null);

export function layout(pattern, n) {
  const key = pattern + ':' + n;
  if (layoutCache[key]) return layoutCache[key];
  const pts = [];
  const s = 2 / n;
  const cell = s * (pattern === 'honeycomb' ? 0.525 : 0.5642);
  const F = form(cleftFor(1.75 * s));
  grid(pattern, n, (x, y) => {
    if (Math.abs(x) > 1 + s || Math.abs(y) > HEIGHT / 2 + s) return;
    let cover = 0;
    for (const [dx, dy] of SAMPLES) {
      if (F.inside(x + dx * cell, y + dy * cell)) cover++;
    }
    cover /= SAMPLES.length;
    if (cover < 0.2) return;
    const [dist, bx, by] = F.near(x, y);
    const within = F.inside(x, y);
    const q = within ? 1 - Math.min(1, dist / F.deepest) : 1;
    const out = (within ? -q : q) / (dist || 1);
    pts.push([
      x,
      y,
      (x - bx) * out,
      (y - by) * out,
      Math.sqrt(Math.max(0, 1 - q * q)),
      cover,
    ]);
  });
  layoutCache[key] = { pts, rmax: s * 0.5 };
  return layoutCache[key];
}

export function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return [ctx, w, h];
}

export function drawDotArt(ctx, cx, cy, R, options = {}) {
  const pattern = options.pattern || 'honeycomb';
  const shape = options.shape || 'round';
  const n = options.n ?? 25;
  const { pts, rmax } = layout(pattern, n);
  const square = shape === 'square';
  const lights = options.lights || [KEY_LIGHT];
  const amb = options.amb ?? 0.3;
  const fill = options.fill ?? 0.88;
  ctx.beginPath();
  for (const [x, y, nx, ny, nz, cover] of pts) {
    let level = cover;
    if (!options.flat) {
      let lit = 0;
      for (const l of lights) {
        lit = Math.max(lit, nx * l[0] + ny * l[1] + nz * l[2]);
      }
      level *= amb * (0.5 + 0.5 * nz) + (1 - amb) * lit;
    }
    const r = rmax * R * Math.sqrt(Math.min(1, level)) * fill;
    if (r < 0.3) continue;
    const px = cx + x * R;
    const py = cy + y * R;
    if (square) {
      ctx.rect(px - r * 0.88, py - r * 0.88, r * 1.76, r * 1.76);
    } else {
      ctx.moveTo(px + r, py);
      ctx.arc(px, py, r, 0, TAU);
    }
  }
  ctx.fill();
}

export function drawPatternSwatch(ctx, w, pattern, shape = 'round') {
  const R = w / 2;
  const r = (2 / 5) * 0.5 * R * 0.8;
  const square = shape === 'square';
  ctx.beginPath();
  grid(pattern, 5, (x, y) => {
    if (Math.hypot(x, y) > 0.86) return;
    const px = R + x * R;
    const py = R + y * R;
    if (square) {
      ctx.rect(px - r * 0.88, py - r * 0.88, r * 1.76, r * 1.76);
    } else {
      ctx.moveTo(px + r, py);
      ctx.arc(px, py, r, 0, TAU);
    }
  });
  ctx.fill();
}

// One paced animation driver per canvas. At most one timer or one animation
// frame is pending at any time: a timeout waits out the rest of the frame
// budget, then a single requestAnimationFrame draws. Nothing is pending while
// the document is hidden, the canvas is off screen (IntersectionObserver) or
// detached, or after stop().
const MOTION_FRAME_MS = 36; // about 28 fps

function ticker(canvas, frameMs, tick) {
  let timer = 0;
  let raf = 0;
  let last = 0;
  let on = false;
  let seen = true; // until the observer's first, asynchronous report
  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          seen = entries[entries.length - 1].isIntersecting;
          if (seen) schedule();
          else cancel();
        })
      : null;
  const live = () => on && seen && !document.hidden && canvas.isConnected;
  function cancel() {
    if (timer) clearTimeout(timer);
    if (raf) cancelAnimationFrame(raf);
    timer = 0;
    raf = 0;
  }
  function step(now) {
    raf = 0;
    if (!live()) return;
    last = now;
    tick(now);
    schedule();
  }
  function schedule() {
    if (timer || raf || !live()) return;
    // rAF lands up to one display frame after the timeout, so aim a little early.
    const wait = Math.max(0, frameMs - (performance.now() - last) - 8);
    timer = setTimeout(() => {
      timer = 0;
      if (live()) raf = requestAnimationFrame(step);
    }, wait);
  }
  const onVisibility = () => (document.hidden ? cancel() : schedule());
  return {
    start() {
      if (on) return;
      on = true;
      document.addEventListener('visibilitychange', onVisibility);
      if (io) io.observe(canvas);
      schedule();
    },
    stop() {
      if (!on) return;
      on = false;
      cancel();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

export function mountDotArtHero(canvas, initial = {}) {
  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');

  const state = {
    pattern: initial.pattern || 'honeycomb',
    shape: initial.shape || 'round',
    density: initial.density ?? 9,
    mode: initial.mode || 'idle', // 'idle' | 'loading' | 'agent'
    trackPointer: initial.trackPointer !== false,
    fixedDots: initial.fixedDots || null,
  };

  let ink = '#000000';
  const readInk = () => {
    ink = parseHex(getComputedStyle(root).getPropertyValue('--ink')) || '#000000';
  };

  let pointer = null;
  const light = [...KEY_LIGHT];

  function draw(t) {
    const still = motion.matches;
    const [ctx, w, h] = fitCanvas(canvas);
    if (!w || !h) return;
    const size = Math.min(w, h);
    let lights;
    if (state.mode === 'agent' && !still) {
      const a = t * 1.8;
      lights = [
        norm(Math.cos(a) * 0.72, Math.sin(a) * 0.55, 0.52),
        norm(Math.cos(-a + Math.PI) * 0.72, Math.sin(-a + Math.PI) * 0.55, 0.52),
      ];
    } else if (state.mode === 'loading' && !still) {
      const a = t * 3.1;
      lights = [norm(Math.cos(a) * 0.75, Math.sin(a) * 0.65, 0.45)];
    } else {
      let target;
      if (pointer && !still && state.trackPointer) {
        const box = canvas.getBoundingClientRect();
        let x = (pointer[0] - (box.left + box.width / 2)) / (box.width * 0.75);
        let y = (pointer[1] - (box.top + box.height / 2)) / (box.width * 0.75);
        const l = Math.hypot(x, y);
        if (l > 0.92) {
          x *= 0.92 / l;
          y *= 0.92 / l;
        }
        target = norm(x, y, Math.sqrt(Math.max(0.06, 1 - x * x - y * y)));
      } else {
        const a = still ? 0 : t * 0.22;
        target = norm(
          -0.24 + Math.cos(a) * 0.2,
          -0.28 + Math.sin(a) * 0.14,
          0.93,
        );
      }
      const k = still ? 1 : 0.1;
      for (let i = 0; i < 3; i++) light[i] += (target[i] - light[i]) * k;
      lights = [norm(...light)];
    }

    ctx.fillStyle = ink;
    const n = state.fixedDots ?? state.density * 3 - 2;
    drawDotArt(ctx, w / 2, h / 2, size * 0.48, {
      pattern: state.pattern,
      shape: state.shape,
      n,
      lights,
      amb: 0.5,
    });
  }

  const t0 = performance.now();
  const clock = () => (performance.now() - t0) / 1000;
  const loop = ticker(canvas, MOTION_FRAME_MS, () => draw(clock()));

  // Reduced motion: one frame, no timer and no animation frame.
  function start() {
    if (motion.matches) {
      loop.stop();
      draw(0);
    } else {
      draw(clock());
      loop.start();
    }
  }

  const redraw = () => {
    readInk();
    draw(motion.matches ? 0 : clock());
  };

  const onPointerMove = (e) => {
    pointer = [e.clientX, e.clientY];
  };
  const onPointerLeave = () => {
    pointer = null;
  };
  const onDarkChange = () => redraw();
  const onResize = () => redraw();

  dark.addEventListener('change', onDarkChange);
  motion.addEventListener('change', start);
  addEventListener('resize', onResize);
  if (state.trackPointer) {
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerleave', onPointerLeave);
  }

  readInk();
  start();

  return {
    update(patch = {}) {
      if (patch.pattern) state.pattern = patch.pattern;
      if (patch.shape) state.shape = patch.shape;
      if (typeof patch.density === 'number') state.density = patch.density;
      if (patch.mode) state.mode = patch.mode;
      redraw();
    },
    redraw,
    destroy() {
      loop.stop();
      dark.removeEventListener('change', onDarkChange);
      motion.removeEventListener('change', start);
      removeEventListener('resize', onResize);
      if (state.trackPointer) {
        root.removeEventListener('pointermove', onPointerMove);
        root.removeEventListener('pointerleave', onPointerLeave);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Generative Monochrome Dot-Art Scene Engine (`mountDotArtScene`)
//
// Four gallery-grade 60 fps mathematical compositions driven purely by `--ink`:
//   - "horizon"  : Braun/TE architectural halftone dial framing the turned ass mark
//   - "converge" : 3D halftone Möbius / braided laminar flow sculpture (zero mascot)
//   - "shield"   : optical Moiré halftone lens & acoustic diffraction field (zero mascot)
//   - "orbital"  : 3D Fibonacci-sphere + toroidal Lissajous halftone lattice (zero mascot)
//
// Zero per-frame heap allocations in hot loops via pre-allocated depth buckets.
// ---------------------------------------------------------------------------

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
};

const GOLDEN_ANGLE = 2.399963229728653;

function addDot(ctx, x, y, r, square) {
  if (r < 0.26) return;
  if (square) {
    const s = r * 0.88;
    ctx.rect(x - s, y - s, s * 2, s * 2);
  } else {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }
}

// Pre-allocated O(N) painter's-algorithm depth bucket buffers (zero GC per frame)
const MAX_SCENE_DOTS = 4400;
const BUCKET_COUNT = 8;
const _dotX = new Float32Array(MAX_SCENE_DOTS);
const _dotY = new Float32Array(MAX_SCENE_DOTS);
const _dotR = new Float32Array(MAX_SCENE_DOTS);
const _dotSq = new Uint8Array(MAX_SCENE_DOTS);
const _dotNext = new Int32Array(MAX_SCENE_DOTS);
const _bucketHead = new Int32Array(BUCKET_COUNT);
let _dotCount = 0;

function resetBuckets() {
  _dotCount = 0;
  _bucketHead.fill(-1);
}

function pushDot(x, y, r, depthNorm, square) {
  if (r < 0.24 || _dotCount >= MAX_SCENE_DOTS) return;
  const idx = _dotCount++;
  const b = clamp(Math.floor(depthNorm * BUCKET_COUNT), 0, BUCKET_COUNT - 1);
  _dotX[idx] = x;
  _dotY[idx] = y;
  _dotR[idx] = r;
  _dotSq[idx] = square ? 1 : 0;
  _dotNext[idx] = _bucketHead[b];
  _bucketHead[b] = idx;
}

function flushBuckets(ctx, baseAlpha, minAlpha = 0.16, maxAlpha = 0.98) {
  for (let b = 0; b < BUCKET_COUNT; b++) {
    let idx = _bucketHead[b];
    if (idx === -1) continue;
    const t = b / (BUCKET_COUNT - 1);
    ctx.globalAlpha = lerp(minAlpha, maxAlpha, t) * baseAlpha;
    ctx.beginPath();
    while (idx !== -1) {
      addDot(ctx, _dotX[idx], _dotY[idx], _dotR[idx], _dotSq[idx] === 1);
      idx = _dotNext[idx];
    }
    ctx.fill();
  }
}

// Precomputed 560-point 3D Fibonacci geodesic sphere coordinates (unit sphere)
const FIB_COUNT = 560;
const FIB_X = new Float32Array(FIB_COUNT);
const FIB_Y = new Float32Array(FIB_COUNT);
const FIB_Z = new Float32Array(FIB_COUNT);
const FIB_LAT = new Float32Array(FIB_COUNT);
const FIB_LON = new Float32Array(FIB_COUNT);
for (let i = 0; i < FIB_COUNT; i++) {
  const y = 1 - (2 * (i + 0.5)) / FIB_COUNT;
  const rad = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = i * GOLDEN_ANGLE;
  FIB_X[i] = Math.cos(theta) * rad;
  FIB_Y[i] = y;
  FIB_Z[i] = Math.sin(theta) * rad;
  FIB_LAT[i] = Math.asin(clamp(y, -1, 1));
  FIB_LON[i] = theta % TAU;
}

// Per-source sculptural harmonic signatures for Scene 2 ("converge")
const CONVERGE_PROFILES = {
  fresh: { yaw: 0.0, pitch: 0.56, twist: 0.0, speed: 0.32, swell: 0.0 },
  chrome: { yaw: 0.42, pitch: 0.48, twist: 0.45, speed: 0.52, swell: 0.22 },
  safari: { yaw: -0.36, pitch: 0.64, twist: 0.95, speed: 0.46, swell: 0.18 },
  dia: { yaw: 0.24, pitch: 0.42, twist: 1.45, speed: 0.56, swell: 0.26 },
  arc: { yaw: -0.52, pitch: 0.52, twist: 1.95, speed: 0.5, swell: 0.24 },
  zen: { yaw: 0.12, pitch: 0.68, twist: 2.45, speed: 0.44, swell: 0.2 },
};

export function mountDotArtScene(canvas, initial = {}) {
  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');

  const state = {
    scene: initial.scene || 'horizon',
    prevScene: initial.scene || 'horizon',
    sceneBlend: 1,
    pattern: initial.pattern || 'honeycomb',
    shape: initial.shape || 'round',
    tabLayout: initial.tabLayout || 'sidebar',
    importSource: initial.importSource || 'fresh',
    shieldEnabled: initial.shieldEnabled !== false,
    sleepPolicy: initial.sleepPolicy || 'balanced',
    cleanUrls: initial.cleanUrls !== false,
    agentState: initial.agentState || 'paused', // 'paused' | 'active' | 'takeover'
    trackPointer: initial.trackPointer !== false,
  };

  let ink = '#000000';
  const readPalette = () => {
    const cs = getComputedStyle(root);
    ink = parseHex(cs.getPropertyValue('--ink')) || '#000000';
  };

  // Spring-damped pointer parallax in normalized [-1, 1]
  let targetPx = 0;
  let targetPy = 0;
  let px = 0;
  let py = 0;
  let vx = 0;
  let vy = 0;

  // Smoothly animated scene scalars
  let layoutMix = state.tabLayout === 'top' ? 1 : 0;
  let shieldMix = state.shieldEnabled ? 1 : 0;
  let cleanMix = state.cleanUrls ? 1 : 0;
  let activeMix = state.agentState === 'active' ? 1 : 0;
  let takeoverMix = state.agentState === 'takeover' ? 1 : 0;
  let pulse = 0;
  let pulseHead = 0;
  let orbitalPhase = 0.72;
  let convergePhase = 0.42;

  const curConv = { ...CONVERGE_PROFILES[state.importSource] || CONVERGE_PROFILES.fresh };

  // -------------------------------------------------------------------------
  // Scene 1: "horizon" — Braun / Teenage Engineering architectural halftone dial
  // framing an ultra-high-resolution sculptural cushion-lit turned ass mark.
  // Generous negative space, razor-sharp radial vernier ticks, zero background noise.
  // -------------------------------------------------------------------------
  function renderHorizon(ctx, w, h, t, alpha) {
    if (alpha <= 0.01) return;
    const cx = w * 0.5;
    const cy = h * 0.495;
    const base = Math.min(w, h);
    const unit = clamp(base / 440, 0.68, 1.18);
    const markR = base * 0.256;
    const dialR = base * 0.402;
    const square = state.shape === 'square';
    const isMatrix = state.pattern === 'matrix';
    const isSpiral = state.pattern === 'spiral';

    // Spring-damped directional key light + subtle ambient drift
    const driftX = Math.cos(t * 0.22) * 0.06;
    const driftY = Math.sin(t * 0.18) * 0.05;
    const lx = -0.28 + driftX + px * 0.44;
    const ly = -0.34 + driftY + py * 0.38;
    const lz = 0.89;
    const lLen = Math.hypot(lx, ly, lz) || 1;
    const Lx = lx / lLen;
    const Ly = ly / lLen;
    const Lz = lz / lLen;

    // Half-vector for silky specular crown depth on the sculptural mark
    const hx = Lx;
    const hy = Ly;
    const hz = Lz + 1;
    const hLen = Math.hypot(hx, hy, hz) || 1;
    const Hx = hx / hLen;
    const Hy = hy / hLen;
    const Hz = hz / hLen;

    // Subtle opposite rim light to carve the lower-right contour cleanly
    const rim = norm(0.64 - px * 0.22, 0.5 - py * 0.18, 0.58);
    const lightAngle = Math.atan2(Ly, Lx);

    // Two gentle parallax planes: quiet dial plane behind, sculptural mark in front
    const dialCx = cx + px * 3.0;
    const dialCy = cy + py * 2.5;
    const markCx = cx + px * 8.5;
    const markCy = cy + py * 6.5;

    resetBuckets();

    // 1. Primary outer precision vernier dial (72 ticks @ 5 deg, Braun watch graduation)
    // Smoothly rotates bearing index by 30 deg when toggling Sidebar vs Top Tabs
    const ticks = 72;
    const dialSpin = t * 0.012 + layoutMix * (Math.PI / 6);
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * TAU + dialSpin;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sheen = 0.5 + 0.5 * Math.cos(a - lightAngle);
      const isCardinal = i % 18 === 0;
      const isMajor = i % 6 === 0;

      const tickSq = square || isMatrix;
      if (isCardinal) {
        // 3-dot precision cardinal bearing index
        const dDepth = clamp(0.5 + sheen * 0.48, 0, 1);
        pushDot(dialCx + ca * (dialR - 5.6 * unit), dialCy + sa * (dialR - 5.6 * unit), 1.12 * unit * alpha, dDepth * 0.82, tickSq);
        pushDot(dialCx + ca * dialR, dialCy + sa * dialR, (1.52 + sheen * 0.34) * unit * alpha, dDepth, tickSq);
        pushDot(dialCx + ca * (dialR + 6.4 * unit), dialCy + sa * (dialR + 6.4 * unit), 1.04 * unit * alpha, dDepth * 0.76, tickSq);
      } else if (isMajor) {
        // Twin-dot 30-degree hour index
        const dDepth = clamp(0.4 + sheen * 0.48, 0, 1);
        pushDot(dialCx + ca * dialR, dialCy + sa * dialR, (1.26 + sheen * 0.28) * unit * alpha, dDepth, tickSq);
        pushDot(dialCx + ca * (dialR + 5.2 * unit), dialCy + sa * (dialR + 5.2 * unit), 0.84 * unit * alpha, dDepth * 0.7, tickSq);
      } else {
        // Fine 5-degree hairline tick dot
        const dDepth = clamp(0.2 + sheen * 0.42, 0, 1);
        pushDot(dialCx + ca * dialR, dialCy + sa * dialR, (0.66 + sheen * 0.34) * unit * alpha, dDepth, false);
      }
    }

    // 2. Two quiet fine-pitched concentric halftone latitude orbits softly lit by pointer tilt
    const rings = [
      { rad: base * 0.348, count: 60, rMin: 0.54, rMax: 1.2, depthScale: 0.72, phase: -t * 0.008 },
      { rad: base * 0.306, count: 48, rMin: 0.46, rMax: 1.0, depthScale: 0.58, phase: t * 0.006 },
    ];
    for (const ring of rings) {
      for (let i = 0; i < ring.count; i++) {
        const a = (i / ring.count) * TAU + ring.phase;
        const sheen = 0.5 + 0.5 * Math.cos(a - lightAngle);
        const r = lerp(ring.rMin, ring.rMax, Math.pow(sheen, 1.45)) * unit * alpha;
        const depth = clamp((0.14 + sheen * 0.65) * ring.depthScale, 0, 1);
        pushDot(
          dialCx + Math.cos(a) * ring.rad,
          dialCy + Math.sin(a) * ring.rad,
          r,
          depth,
          square || isMatrix,
        );
      }
    }

    // 3. Pattern-responsive architectural geometry (quiet, symmetric, zero clutter)
    if (isMatrix) {
      // Orthogonal Braun ET66 cardinal calibration rulers + 45-deg registration reticles
      const axisStart = base * 0.314;
      const axisEnd = base * 0.432;
      const steps = 4;
      for (let dir = 0; dir < 4; dir++) {
        const a = dir * (Math.PI * 0.5) + layoutMix * (Math.PI / 4);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const sheen = 0.5 + 0.5 * Math.cos(a - lightAngle);
        for (let k = 0; k <= steps; k++) {
          const rad = lerp(axisStart, axisEnd, k / steps);
          pushDot(
            dialCx + ca * rad,
            dialCy + sa * rad,
            (0.68 + sheen * 0.32) * unit * alpha,
            clamp(0.28 + sheen * 0.45, 0, 1),
            true,
          );
        }
      }
      const regDist = dialR * 0.84;
      const regOff = 3.5 * unit;
      for (let q = 0; q < 4; q++) {
        const qa = (q + 0.5) * (Math.PI * 0.5);
        const qx = dialCx + Math.cos(qa) * regDist;
        const qy = dialCy + Math.sin(qa) * regDist;
        const sheen = 0.5 + 0.5 * Math.cos(qa - lightAngle);
        const rReg = (0.72 + sheen * 0.25) * unit * alpha;
        const dReg = clamp(0.24 + sheen * 0.4, 0, 1);
        pushDot(qx - regOff, qy - regOff, rReg, dReg, true);
        pushDot(qx + regOff, qy - regOff, rReg, dReg, true);
        pushDot(qx - regOff, qy + regOff, rReg, dReg, true);
        pushDot(qx + regOff, qy + regOff, rReg, dReg, true);
      }
    } else if (isSpiral) {
      // Airy golden-angle phyllotaxis calibration annulus strictly between inner & outer dial
      const innerR = base * 0.31;
      const outerR = base * 0.394;
      const count = 132;
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count;
        const rad = Math.sqrt(lerp(innerR * innerR, outerR * outerR, u));
        const a = i * GOLDEN_ANGLE + t * 0.015;
        const sheen = 0.5 + 0.5 * Math.cos(a - lightAngle);
        const bandFade = Math.sin(u * Math.PI);
        const r = (0.44 + sheen * 0.72) * (0.55 + 0.45 * bandFade) * unit * alpha;
        pushDot(
          dialCx + Math.cos(a) * rad,
          dialCy + Math.sin(a) * rad,
          r,
          clamp(0.16 + sheen * 0.56, 0, 1),
          square,
        );
      }
    } else {
      // Honeycomb default: 6 precision 60-degree hexagonal bearing indices
      const hexInner = base * 0.318;
      const hexOuter = base * 0.386;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU - Math.PI / 6 + dialSpin;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const sheen = 0.5 + 0.5 * Math.cos(a - lightAngle);
        for (let s = 0; s < 3; s++) {
          const rad = lerp(hexInner, hexOuter, s / 2);
          const rHex = (0.64 + sheen * 0.36) * unit * alpha;
          pushDot(
            dialCx + ca * rad,
            dialCy + sa * rad,
            rHex,
            clamp(0.24 + sheen * 0.46, 0, 1),
            square,
          );
        }
      }
    }

    ctx.save();
    ctx.fillStyle = ink;
    // Flush architectural dial crisply so generous negative space & sculptural hero dominate
    flushBuckets(ctx, alpha, 0.22, 0.72);

    // 5. Ultra-high-resolution sculptural 3D cushion-lit turned ass mark
    // Always honeycomb + round dots per docs/DESIGN.md; 27-dot pitch for silky specular micro-grid precision
    const { pts, rmax } = layout('honeycomb', 27);
    const scaledMarkR = markR * (0.96 + 0.04 * alpha);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (const [x, y, nx, ny, nz, cover] of pts) {
      const diff = Math.max(0, nx * Lx + ny * Ly + nz * Lz);
      const rimLit = Math.max(0, nx * rim[0] + ny * rim[1] + nz * rim[2]) * 0.34;
      const spec = Math.pow(Math.max(0, nx * Hx + ny * Hy + nz * Hz), 5.0) * 0.24;
      const amb = 0.26 * (0.45 + 0.55 * nz);
      const tone = clamp(amb + 0.64 * diff + rimLit + spec, 0.14, 1.0);
      const r = rmax * scaledMarkR * Math.sqrt(cover * tone) * 0.91;
      if (r < 0.28) continue;
      const dx = markCx + x * scaledMarkR;
      const dy = markCy + y * scaledMarkR;
      ctx.moveTo(dx + r, dy);
      ctx.arc(dx, dy, r, 0, TAU);
    }
    ctx.fill();
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Scene 2: "converge" — 3D Halftone Möbius / Braided Laminar Flow Sculpture
  // ZERO ass mark, ZERO browser doodles — 1,600+ depth-sorted micro-dots
  // -------------------------------------------------------------------------
  function renderConverge(ctx, w, h, t, alpha) {
    if (alpha <= 0.01) return;
    const cx = w * 0.5 + px * 7;
    const cy = h * 0.495 + py * 7;
    const base = Math.min(w, h);
    const scaleR = base * 0.415;
    const unit = clamp(base / 440, 0.68, 1.18);
    const square = state.shape === 'square';

    const lx = -0.32 + px * 0.44;
    const ly = -0.38 + py * 0.36;
    const lz = 0.87;
    const lLen = Math.hypot(lx, ly, lz) || 1;
    const Lx = lx / lLen;
    const Ly = ly / lLen;
    const Lz = lz / lLen;

    const rotY = curConv.yaw + px * 0.36 + Math.sin(t * 0.22) * 0.14;
    const rotX = curConv.pitch + py * 0.28 + Math.cos(t * 0.19) * 0.08;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);

    const twistShift = curConv.twist + convergePhase;
    const hasSource = state.importSource && state.importSource !== 'fresh';
    const flowPhase = convergePhase * 1.45;

    // Evaluate point on the 3-half-twist Umbilic Möbius braided ribbon
    const evalMobius = (u, v, out) => {
      const harmonic = 3 * u + twistShift * 0.45;
      const majorR = 0.64 + 0.13 * Math.cos(harmonic);
      const cu = Math.cos(u);
      const su = Math.sin(u);

      // Centerline (graceful sculpted vertical-bias trefoil loop)
      const x0 = majorR * cu * 0.94;
      const y0 = majorR * su * 1.12;
      const z0 = 0.24 * Math.sin(harmonic);

      // Local radial outward vector and binormal (z-axis)
      const twist = 1.5 * u + twistShift * 0.5;
      const ct = Math.cos(twist);
      const st = Math.sin(twist);

      // Ribbon width gently breathes along the braided twist
      const halfW = (0.295 + curConv.swell * 0.045) * (1 + 0.14 * Math.sin(2 * u - flowPhase * 0.6));
      const ribS = v * halfW;

      // Subtle laminar wave undulation normal to the ribbon surface
      const laminarRipple = Math.sin(u * 4 - flowPhase * 2.2 + v * 2.4) * 0.022;
      const outX = cu * (ribS * ct + laminarRipple * -st);
      const outY = su * (ribS * ct + laminarRipple * -st) * 1.06;
      const outZ = ribS * st + laminarRipple * ct;

      out[0] = x0 + outX;
      out[1] = y0 + outY;
      out[2] = z0 + outZ;
    };

    const p0 = [0, 0, 0];
    const pu = [0, 0, 0];
    const pv = [0, 0, 0];

    resetBuckets();

    // 1. Primary 3D Halftone Möbius Ribbon (124 longitudinal × 11 laminar filaments = 1,364 dots)
    const uSteps = 124;
    const vSteps = 11;
    const du = TAU / uSteps;
    const epsU = 0.015;
    const epsV = 0.04;

    for (let j = 0; j < vSteps; j++) {
      const vBase = (j / (vSteps - 1)) * 2 - 1; // -1 .. +1 across ribbon width
      const edgeRim = Math.abs(vBase);
      const uStagger =
        state.pattern === 'matrix'
          ? 0
          : state.pattern === 'spiral'
            ? (j * 0.37) * du
            : (j & 1) * 0.5 * du;

      for (let i = 0; i < uSteps; i++) {
        const u = i * du + uStagger;
        evalMobius(u, vBase, p0);
        evalMobius(u + epsU, vBase, pu);
        evalMobius(u, vBase + epsV, pv);

        // Analytic tangent vectors & surface normal (non-orientable -> double-sided lighting)
        const tux = pu[0] - p0[0];
        const tuy = pu[1] - p0[1];
        const tuz = pu[2] - p0[2];
        const tvx = pv[0] - p0[0];
        const tvy = pv[1] - p0[1];
        const tvz = pv[2] - p0[2];

        const n0x = tuy * tvz - tuz * tvy;
        const n0y = tuz * tvx - tux * tvz;
        const n0z = tux * tvy - tuy * tvx;
        const nLen = Math.hypot(n0x, n0y, n0z) || 1;
        let nx = n0x / nLen;
        let ny = n0y / nLen;
        let nz = n0z / nLen;

        // Rotate point & normal into camera space (Y yaw then X pitch)
        const x1 = p0[0] * cosY + p0[2] * sinY;
        const z1 = -p0[0] * sinY + p0[2] * cosY;
        const y2 = p0[1] * cosX - z1 * sinX;
        const z2 = p0[1] * sinX + z1 * cosX;

        const nx1 = nx * cosY + nz * sinY;
        const nz1 = -nx * sinY + nz * cosY;
        const ny2 = ny * cosX - nz1 * sinX;
        const nz2 = ny * sinX + nz1 * cosX;

        const persp = 3.1 / (3.1 - z2 * 0.92);
        const sx = cx + x1 * scaleR * persp;
        const sy = cy + y2 * scaleR * persp;

        // Double-sided specular + diffuse lighting + silhouette edge emphasis
        const ndl = Math.abs(nx1 * Lx + ny2 * Ly + nz2 * Lz);
        const facing = Math.abs(nz2);
        const rimGlow = Math.pow(1 - facing, 2.2) * 0.55;
        const edgeHighlight = smoothstep(0.72, 1.0, edgeRim) * 0.42;

        // Traveling laminar flow crest & organic source-selection ripple wave
        const laminar = 0.5 + 0.5 * Math.sin(u * 3 - flowPhase * 2.4 + vBase * 1.4);
        let pulseBoost = 0;
        if (pulse > 0.005) {
          let dWave = Math.abs(((u - pulseHead) % TAU + TAU + Math.PI) % TAU - Math.PI);
          pulseBoost = Math.exp(-dWave * dWave * 3.8) * pulse * 1.15;
        }

        const depthNorm = clamp((z2 + 1.05) / 2.1, 0, 1);
        const baseDot = 0.55 + ndl * 1.48 + rimGlow * 0.85 + edgeHighlight * 0.7 + (hasSource ? laminar * 0.42 : laminar * 0.22);
        const r = (baseDot + pulseBoost) * unit * persp * lerp(0.68, 1.12, depthNorm) * alpha;
        pushDot(sx, sy, r, clamp(depthNorm * 0.82 + ndl * 0.18 + pulseBoost * 0.2, 0, 1), square);
      }
    }

    // 2. Counter-braided fine laminar flow core filaments (3 strands × 88 dots = 264 dots)
    const braidStrands = 3;
    const braidSteps = 88;
    for (let s = 0; s < braidStrands; s++) {
      const sOff = (s / braidStrands) * TAU;
      for (let i = 0; i < braidSteps; i++) {
        const u = (i / braidSteps) * TAU + flowPhase * 0.35;
        const tubeR = 0.28 + 0.08 * Math.cos(2 * u + sOff);
        const bx = tubeR * Math.cos(u + sOff * 0.5) + 0.11 * Math.cos(3 * u + sOff);
        const by = tubeR * Math.sin(u + sOff * 0.5) * 1.18 + 0.11 * Math.sin(3 * u + sOff);
        const bz = 0.32 * Math.sin(2 * u + sOff - flowPhase * 0.7);

        const x1 = bx * cosY + bz * sinY;
        const z1 = -bx * sinY + bz * cosY;
        const y2 = by * cosX - z1 * sinX;
        const z2 = by * sinX + z1 * cosX;

        const persp = 3.1 / (3.1 - z2 * 0.92);
        const sx = cx + x1 * scaleR * persp;
        const sy = cy + y2 * scaleR * persp;
        const depthNorm = clamp((z2 + 1.05) / 2.1, 0, 1);

        const shimmer = 0.5 + 0.5 * Math.sin(u * 6 - flowPhase * 3.2 + s * 2.1);
        const r = (0.48 + shimmer * (hasSource ? 1.15 : 0.78) + pulse * 0.55) * unit * persp * alpha;
        pushDot(sx, sy, r, clamp(depthNorm * 0.86 + shimmer * 0.14, 0, 1), false);
      }
    }

    ctx.save();
    ctx.fillStyle = ink;

    // Subtle architectural outer elliptical reference meridian framing the 3D sculpture
    ctx.globalAlpha = 0.22 * alpha;
    ctx.beginPath();
    const refCount = 84;
    const refRx = scaleR * 1.06;
    const refRy = scaleR * 1.18;
    for (let i = 0; i < refCount; i++) {
      const a = (i / refCount) * TAU + t * 0.02;
      const isMajor = i % 7 === 0;
      addDot(ctx, cx + Math.cos(a) * refRx, cy + Math.sin(a) * refRy, (isMajor ? 1.15 : 0.58) * unit * alpha, false);
    }
    ctx.fill();

    // Flush depth-sorted 3D Möbius + laminar flow dots
    flushBuckets(ctx, alpha, 0.16, 0.98);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Scene 3: "shield" — Optical Moiré Halftone Lens & Acoustic Diffraction Field
  // ZERO ass mark — high-frequency interference outside, crystalline calm inside
  // -------------------------------------------------------------------------
  function renderShield(ctx, w, h, t, alpha) {
    if (alpha <= 0.01) return;
    const cx = w * 0.5 + px * 6;
    const cy = h * 0.495 + py * 6;
    const base = Math.min(w, h);
    const unit = clamp(base / 440, 0.68, 1.18);
    const lensR = base * 0.292;
    const square = state.shape === 'square';

    const sleepScale =
      state.sleepPolicy === 'aggressive'
        ? 0.78
        : state.sleepPolicy === 'conservative'
          ? 1.16
          : 0.96;
    const sleepRate =
      state.sleepPolicy === 'aggressive'
        ? 0.62
        : state.sleepPolicy === 'conservative'
          ? 1.42
          : 1.0;

    // Three coherent external acoustic/optical wave emitters drifting slowly
    const e1x = cx + Math.cos(t * 0.23 + 0.4) * base * 0.64 + px * 26;
    const e1y = cy + Math.sin(t * 0.19 + 0.4) * base * 0.6 + py * 26;
    const e2x = cx + Math.cos(-t * 0.17 + 2.55) * base * 0.68 - px * 20;
    const e2y = cy + Math.sin(-t * 0.21 + 2.55) * base * 0.64 + py * 18;
    const e3x = cx + Math.cos(t * 0.15 + 4.6) * base * 0.62;
    const e3y = cy + Math.sin(t * 0.24 + 4.6) * base * 0.66 - py * 22;

    const k1 = 0.135 / unit;
    const k2 = 0.158 / unit;
    const k3 = 0.112 / unit;

    const evalInterference = (sx, sy, dCenter) => {
      const d1 = Math.hypot(sx - e1x, sy - e1y);
      const d2 = Math.hypot(sx - e2x, sy - e2y);
      const d3 = Math.hypot(sx - e3x, sy - e3y);
      const w1 = Math.sin(d1 * k1 - t * 2.15);
      const w2 = Math.sin(d2 * k2 - t * 1.82);
      const w3 = Math.sin(d3 * k3 - t * 1.48);
      // Coherent Moiré beat interference between opposing wavefronts
      const moire = Math.cos((d1 - d2) * (0.105 / unit) + t * 0.85);
      let field = (w1 + w2 + w3 * 0.82) / 2.82;
      field = field * 0.68 + moire * 0.32;

      // Fresnel diffraction fringes wrapping crisply outside the active lens
      if (shieldMix > 0.02 && dCenter > lensR * 0.96) {
        const dr = dCenter - lensR;
        const fresnel = Math.sin(dr * (0.24 / unit) - t * 2.4) * Math.exp(-dr / (base * 0.22));
        field = clamp(field + fresnel * 0.62 * shieldMix, -1, 1);
      }
      return field;
    };

    resetBuckets();

    // 1. High-resolution optical Moiré lattice (~2,400 crisp micro-dots)
    const step = clamp(base / 39, 9.2, 13.0);
    const rise = (step * Math.sqrt(3)) / 2;
    const cols = Math.ceil(w / step) + 2;
    const rows = Math.ceil(h / rise) + 2;
    const halfCols = Math.floor(cols / 2);
    const halfRows = Math.floor(rows / 2);

    const plotOpticalDot = (sx, sy) => {
      // Clean HUD-safe margin vignette
      const edgeX = smoothstep(8, 34, sx) * smoothstep(8, 34, w - sx);
      const edgeY = smoothstep(46, 94, sy) * smoothstep(50, 98, h - sy);
      const edge = edgeX * edgeY;
      if (edge < 0.04) return;

      const dx = sx - cx;
      const dy = sy - cy;
      const d = Math.hypot(dx, dy);

      // Clear a razor-thin channel right on the refractive arc so the lens rim reads crisply
      const rimClear = 1 - Math.exp(-Math.pow((d - lensR) / (step * 0.62), 2)) * 0.88 * shieldMix;

      // Unfiltered external wave interference value in [0, 1]
      const rawWave = evalInterference(sx, sy, d);
      const extEnergy = 0.5 + 0.5 * rawWave;
      const extSharp = Math.pow(extEnergy, 1.48);

      if (d < lensR) {
        // Inside the refractive lens: blends smoothly from unfiltered interference (shield off)
        // to crystalline hexagonal order (shield on)
        const radialNorm = d / lensR;
        const calmBreath = 0.5 + 0.5 * Math.sin(t * 1.2 * sleepRate - radialNorm * 4.8);
        const crystalRing = Math.exp(-Math.pow((radialNorm - 0.54) / 0.14, 2)) * 0.22;
        const coreRing = Math.exp(-Math.pow((radialNorm - 0.22) / 0.1, 2)) * 0.28;
        const centerCut = smoothstep(0.05, 0.13, radialNorm);
        const calmVal = (0.38 + calmBreath * 0.34 + crystalRing + coreRing) * sleepScale * centerCut;

        const calmDotR = (0.58 + calmVal * 1.28) * unit * smoothstep(1.02, 0.88, radialNorm);
        const chaosDotR = (0.28 + extSharp * 2.38) * unit;
        const dotR = lerp(chaosDotR, calmDotR, shieldMix) * edge * rimClear * alpha;
        const depth = lerp(0.14 + extSharp * 0.84, 0.52 + calmVal * 0.44, shieldMix);
        pushDot(sx, sy, dotR, clamp(depth, 0, 1), shieldMix > 0.5 ? false : square);
      } else {
        // Outside the lens: rich high-frequency Moiré / acoustic diffraction wavefronts
        const radialFade = smoothstep(base * 0.68, lensR * 1.04, d);
        const r = (0.26 + extSharp * 2.38) * unit * edge * rimClear * (0.58 + 0.42 * radialFade) * alpha;
        const depth = clamp(0.1 + extSharp * 0.88, 0, 1);
        pushDot(sx, sy, r, depth, square);
      }
    };

    if (state.pattern === 'spiral') {
      const count = 2350;
      const maxRad = Math.hypot(w, h) * 0.52;
      for (let i = 0; i < count; i++) {
        const rad = Math.sqrt((i + 0.5) / count) * maxRad;
        const a = i * GOLDEN_ANGLE;
        plotOpticalDot(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      }
    } else if (state.pattern === 'matrix') {
      const mStep = step * 0.96;
      const mCols = Math.ceil(w / mStep) + 2;
      const mRows = Math.ceil(h / mStep) + 2;
      const hc = Math.floor(mCols / 2);
      const hr = Math.floor(mRows / 2);
      for (let j = -hr; j <= hr; j++) {
        for (let i = -hc; i <= hc; i++) {
          plotOpticalDot(cx + i * mStep, cy + j * mStep);
        }
      }
    } else {
      // Crystalline hexagonal honeycomb lattice centered cleanly on the lens
      for (let j = -halfRows; j <= halfRows; j++) {
        const sy = cy + j * rise;
        const xOff = j & 1 ? step * 0.5 : 0;
        for (let i = -halfCols; i <= halfCols; i++) {
          plotOpticalDot(cx + i * step + xOff, sy);
        }
      }
    }

    ctx.save();
    ctx.fillStyle = ink;
    flushBuckets(ctx, alpha, 0.14, 0.92);

    // 2. Razor-sharp geometric refractive lens boundary (double optical bevel arc)
    const lx = -0.35 + px * 0.4;
    const ly = -0.38 + py * 0.35;
    ctx.globalAlpha = lerp(0.28, 0.98, shieldMix) * alpha;
    ctx.beginPath();
    const innerArcCount = 96;
    const outerArcCount = 112;
    for (let i = 0; i < innerArcCount; i++) {
      if (shieldMix < 0.35 && i % 2 === 1) continue;
      const a = (i / innerArcCount) * TAU + t * 0.025;
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      const sx = cx + nx * (lensR - 2.5 * unit);
      const sy = cy + ny * (lensR - 2.5 * unit);
      const lit = clamp(0.65 + 0.45 * (nx * lx + ny * ly), 0.35, 1.15);
      const dotR = lerp(0.75, 1.95 * lit, shieldMix) * unit * alpha;
      addDot(ctx, sx, sy, dotR, false);
    }
    for (let i = 0; i < outerArcCount; i++) {
      if (shieldMix < 0.35 && i % 3 !== 0) continue;
      const a = (i / outerArcCount) * TAU - t * 0.02;
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      const sx = cx + nx * (lensR + 5.5 * unit);
      const sy = cy + ny * (lensR + 5.5 * unit);
      const hit = 0.5 + 0.5 * evalInterference(sx, sy, lensR + 8);
      const dotR = lerp(0.55, (1.05 + hit * 1.45), shieldMix) * unit * alpha;
      addDot(ctx, sx, sy, dotR, false);
    }
    ctx.fill();

    // 3. Geometric optical core aperture inside the crystalline lens (when shield active)
    if (shieldMix > 0.08) {
      ctx.globalAlpha = 0.72 * shieldMix * alpha;
      ctx.beginPath();
      const coreR = lensR * 0.24;
      const coreDots = 24;
      for (let i = 0; i < coreDots; i++) {
        const a = (i / coreDots) * TAU + t * 0.08 * sleepRate;
        addDot(ctx, cx + Math.cos(a) * coreR, cy + Math.sin(a) * coreR, 1.05 * unit * shieldMix * alpha, false);
      }
      addDot(ctx, cx, cy, 2.2 * unit * shieldMix * alpha, false);
      ctx.fill();
    }

    // 4. Clean URLs Leica-style outer calibration vernier ring
    if (cleanMix > 0.04) {
      ctx.globalAlpha = 0.54 * cleanMix * alpha;
      ctx.beginPath();
      const vernierR = lensR * 1.24;
      const ticks = 96;
      for (let i = 0; i < ticks; i++) {
        const a = (i / ticks) * TAU + t * 0.018;
        const isCardinal = i % 8 === 0;
        const rDot = (isCardinal ? 1.55 : 0.68) * unit * cleanMix * alpha;
        addDot(ctx, cx + Math.cos(a) * vernierR, cy + Math.sin(a) * vernierR, rDot, false);
      }
      ctx.fill();
    }

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Scene 4: "orbital" — 3D Fibonacci-Sphere + Toroidal Lissajous Halftone Lattice
  // ZERO ass mark — layered monochrome dot geometry for Step 4 & ass://agents
  // -------------------------------------------------------------------------
  function renderOrbital(ctx, w, h, t, alpha) {
    if (alpha <= 0.01) return;
    const cx = w * 0.5 + px * 6;
    const cy = h * 0.495 + py * 6;
    const base = Math.min(w, h);
    const unit = clamp(base / 390, 0.58, 1.15);
    const sphereR = base * 0.228;
    const torusR = base * 0.372;
    const square = state.shape === 'square';

    // Camera tilt smoothly aligns to poised architectural stillness on Human Control
    const camPitch = lerp(0.54, 0.34, takeoverMix) + py * 0.24;
    const camYaw = orbitalPhase * 0.38 + px * 0.28;
    const cosCX = Math.cos(camPitch);
    const sinCX = Math.sin(camPitch);
    const cosCY = Math.cos(camYaw);
    const sinCY = Math.sin(camYaw);

    // Dual counter-rotating phase lights when Working; poised studio key when Paused / Human Control
    const lA = t * 1.45;
    const l1 = norm(
      lerp(-0.34 + px * 0.3, Math.cos(lA) * 0.82, activeMix),
      lerp(-0.36 + py * 0.25, Math.sin(lA) * 0.56, activeMix),
      lerp(0.87, 0.54, activeMix),
    );
    const l2 = norm(
      Math.cos(-lA + Math.PI) * 0.82,
      Math.sin(-lA + Math.PI) * 0.56,
      0.54,
    );

    resetBuckets();

    // 1. Sculptural 3D Fibonacci Geodesic Sphere (460 precision phyllotaxis dots)
    const sphereSpin = orbitalPhase * 0.52;
    const cosS = Math.cos(sphereSpin);
    const sinS = Math.sin(sphereSpin);
    const breathAmp = lerp(0.014, 0.052, activeMix) * (1 - takeoverMix * 0.85);

    for (let i = 0; i < FIB_COUNT; i++) {
      const fx = FIB_X[i];
      const fy = FIB_Y[i];
      const fz = FIB_Z[i];

      // Subtle harmonic breathing along latitude when Working
      const harm = Math.sin(FIB_LAT[i] * 3.5 - orbitalPhase * 2.4 + FIB_LON[i] * 2.0);
      const radMod = 1 + breathAmp * harm;

      // Spin sphere around Y, then apply camera pitch
      const sx1 = (fx * cosS + fz * sinS) * radMod;
      const sz1 = (-fx * sinS + fz * cosS) * radMod;
      const sy1 = fy * radMod;

      const sy2 = sy1 * cosCX - sz1 * sinCX;
      const sz2 = sy1 * sinCX + sz1 * cosCX;

      const persp = 3.2 / (3.2 - sz2 * 0.88);
      const px2d = cx + sx1 * sphereR * persp;
      const py2d = cy + sy2 * sphereR * persp;

      // Dual-harmonic illumination on sphere surface
      let lit = clamp(sx1 * l1[0] + sy2 * l1[1] + sz2 * l1[2], 0, 1);
      if (activeMix > 0.02) {
        const lit2 = clamp(sx1 * l2[0] + sy2 * l2[1] + sz2 * l2[2], 0, 1);
        lit = Math.max(lit, lit2 * activeMix);
      }
      // Subtle equatorial meridian band highlight when locked in Human Control
      const eqLock = takeoverMix * Math.exp(-Math.pow(fy / 0.12, 2)) * 0.42;
      const depthNorm = clamp((sz2 + 1.05) / 2.1, 0, 1);
      const dotR =
        (0.38 + Math.pow(lit, 0.95) * lerp(1.38, 1.82, activeMix) + eqLock) *
        unit *
        persp *
        lerp(0.56, 1.04, depthNorm) *
        alpha;
      pushDot(px2d, py2d, dotR, clamp(depthNorm * 0.78 + lit * 0.22, 0, 1), false);
    }

    // 2. Primary Interlocking 3D Toroidal Lissajous Halftone Ribbon ((3, 2) braided band)
    // Smoothly flattens into a poised architectural astrolabe plane on Human Control
    const zFlatten = lerp(1.0, 0.06, takeoverMix);
    const knotSteps = 132;
    const knotStrands = 3;
    const majorR = 0.78;
    const minorR = lerp(0.24, 0.14, takeoverMix);

    for (let s = 0; s < knotStrands; s++) {
      const strandOff = (s - 1) * 0.048;
      const strandPhase = s * 0.24;
      for (let i = 0; i < knotSteps; i++) {
        const u = (i / knotSteps) * TAU;
        const pAng = 2 * u + orbitalPhase * 0.75;
        const qAng = 3 * u - orbitalPhase * 1.15 + strandPhase;

        const rTor = majorR + (minorR + strandOff) * Math.cos(qAng);
        const kx = rTor * Math.cos(pAng);
        const ky = (minorR + strandOff) * Math.sin(qAng) * 1.28 * zFlatten;
        const kz = rTor * Math.sin(pAng);

        // Apply camera yaw & pitch
        const x1 = kx * cosCY + kz * sinCY;
        const z1 = -kx * sinCY + kz * cosCY;
        const y2 = ky * cosCX - z1 * sinCX;
        const z2 = ky * sinCX + z1 * cosCX;

        const persp = 3.2 / (3.2 - z2 * 0.9);
        const sx = cx + x1 * torusR * persp;
        const sy = cy + y2 * torusR * persp;
        const depthNorm = clamp((z2 + 1.1) / 2.2, 0, 1);

        const isNode = s === 1 && i % 22 === 0;
        const harmonicPulse = 0.5 + 0.5 * Math.sin(u * 6 - orbitalPhase * 3.2 + s);
        const baseDot =
          s === 1
            ? lerp(0.68, lerp(1.95, 2.55, activeMix), depthNorm)
            : lerp(0.45, lerp(1.25, 1.65, activeMix), depthNorm);
        const nodeBoost = isNode ? lerp(0.45, 1.15, activeMix) * (0.5 + 0.5 * depthNorm) : 0;
        const waveBoost = harmonicPulse * 0.35 * activeMix;
        const dotR = (baseDot + nodeBoost + waveBoost) * unit * persp * alpha;
        pushDot(sx, sy, dotR, clamp(depthNorm * 0.85 + (s === 1 ? 0.12 : 0), 0, 1), square && !isNode);
      }
    }

    // 3. Secondary Counter-Rotating Fine Lissajous Harmonic Thread ((2, 5) filigree)
    const fineSteps = 144;
    for (let i = 0; i < fineSteps; i++) {
      const u = (i / fineSteps) * TAU;
      const a1 = u - orbitalPhase * 0.58;
      const a2 = 5 * u + orbitalPhase * 0.92;
      const rF = 0.94 + 0.14 * Math.cos(a2);
      const fx = rF * Math.cos(a1);
      const fy = 0.34 * Math.sin(a2 * 0.6) * zFlatten;
      const fz = rF * Math.sin(a1);

      const x1 = fx * cosCY + fz * sinCY;
      const z1 = -fx * sinCY + fz * cosCY;
      const y2 = fy * cosCX - z1 * sinCX;
      const z2 = fy * sinCX + z1 * cosCX;

      const persp = 3.2 / (3.2 - z2 * 0.9);
      const sx = cx + x1 * torusR * persp;
      const sy = cy + y2 * torusR * persp;
      const depthNorm = clamp((z2 + 1.15) / 2.3, 0, 1);
      const shimmer = 0.5 + 0.5 * Math.sin(u * 10 + orbitalPhase * 2.8);
      const dotR = lerp(0.42, lerp(1.05, 1.48, activeMix), depthNorm) * (0.75 + 0.25 * shimmer) * unit * persp * alpha;
      pushDot(sx, sy, dotR, clamp(depthNorm * 0.72, 0, 1), false);
    }

    ctx.save();
    ctx.fillStyle = ink;

    // Subtle 3D equatorial architectural meridian vernier
    ctx.globalAlpha = lerp(0.24, 0.52, takeoverMix) * alpha;
    ctx.beginPath();
    const eqCount = 72;
    for (let i = 0; i < eqCount; i++) {
      const a = (i / eqCount) * TAU;
      const ex = Math.cos(a) * 1.12;
      const ez = Math.sin(a) * 1.12;
      const y2 = -ez * sinCX;
      const z2 = ez * cosCX;
      const persp = 3.2 / (3.2 - z2 * 0.9);
      const isMajor = i % 6 === 0;
      const rDot = (isMajor ? lerp(1.05, 1.45, takeoverMix) : 0.58) * unit * persp * alpha;
      addDot(ctx, cx + ex * torusR * persp, cy + y2 * torusR * persp, rDot, false);
    }
    ctx.fill();

    // Flush depth-sorted Fibonacci sphere + toroidal Lissajous lattice
    flushBuckets(ctx, alpha, 0.14, 0.98);
    ctx.restore();
  }

  function renderSceneByName(name, ctx, w, h, t, alpha) {
    if (name === 'converge') renderConverge(ctx, w, h, t, alpha);
    else if (name === 'shield') renderShield(ctx, w, h, t, alpha);
    else if (name === 'orbital') renderOrbital(ctx, w, h, t, alpha);
    else renderHorizon(ctx, w, h, t, alpha);
  }

  function stepPhysics(dt, still) {
    const targetConv = CONVERGE_PROFILES[state.importSource] || CONVERGE_PROFILES.fresh;
    if (still) {
      px = 0;
      py = 0;
      vx = 0;
      vy = 0;
      state.sceneBlend = 1;
      layoutMix = state.tabLayout === 'top' ? 1 : 0;
      shieldMix = state.shieldEnabled ? 1 : 0;
      cleanMix = state.cleanUrls ? 1 : 0;
      activeMix = state.agentState === 'active' ? 1 : 0;
      takeoverMix = state.agentState === 'takeover' ? 1 : 0;
      curConv.yaw = targetConv.yaw;
      curConv.pitch = targetConv.pitch;
      curConv.twist = targetConv.twist;
      curConv.speed = targetConv.speed;
      curConv.swell = targetConv.swell;
      pulse = 0;
      return;
    }
    const clampedDt = Math.min(dt, 0.05);
    // Critically damped spring for silky pointer parallax
    const stiffness = 68;
    const damping = 14.5;
    vx += ((targetPx - px) * stiffness - vx * damping) * clampedDt;
    vy += ((targetPy - py) * stiffness - vy * damping) * clampedDt;
    px += vx * clampedDt;
    py += vy * clampedDt;

    const k = 1 - Math.exp(-clampedDt * 8.0);
    const kSlow = 1 - Math.exp(-clampedDt * 5.2);
    state.sceneBlend = Math.min(1, state.sceneBlend + clampedDt * 2.8);
    layoutMix = lerp(layoutMix, state.tabLayout === 'top' ? 1 : 0, k);
    shieldMix = lerp(shieldMix, state.shieldEnabled ? 1 : 0, k);
    cleanMix = lerp(cleanMix, state.cleanUrls ? 1 : 0, k);
    activeMix = lerp(activeMix, state.agentState === 'active' ? 1 : 0, k);
    takeoverMix = lerp(takeoverMix, state.agentState === 'takeover' ? 1 : 0, k);

    curConv.yaw = lerp(curConv.yaw, targetConv.yaw, kSlow);
    curConv.pitch = lerp(curConv.pitch, targetConv.pitch, kSlow);
    curConv.twist = lerp(curConv.twist, targetConv.twist, kSlow);
    curConv.speed = lerp(curConv.speed, targetConv.speed, kSlow);
    curConv.swell = lerp(curConv.swell, targetConv.swell, kSlow);

    convergePhase += curConv.speed * clampedDt;
    if (pulse > 0) {
      pulseHead = (pulseHead + clampedDt * 4.4) % TAU;
      pulse = Math.max(0, pulse - clampedDt * 1.15);
    }

    const orbSpeed =
      state.agentState === 'active'
        ? 0.78
        : state.agentState === 'takeover'
          ? 0.015
          : 0.12;
    orbitalPhase += orbSpeed * clampedDt;
  }

  function draw(t, dt) {
    const still = motion.matches;
    stepPhysics(dt, still);
    const [ctx, w, h] = fitCanvas(canvas);
    if (!w || !h) return;

    const blend = smoothstep(0, 1, state.sceneBlend);
    if (blend < 0.99 && state.prevScene !== state.scene) {
      renderSceneByName(state.prevScene, ctx, w, h, t, 1 - blend);
      renderSceneByName(state.scene, ctx, w, h, t, blend);
    } else {
      renderSceneByName(state.scene, ctx, w, h, t, 1);
    }
  }

  const t0 = performance.now();
  let lastNow = t0;

  // stepPhysics clamps dt, so a frame after a pause does not jump.
  const loop = ticker(canvas, MOTION_FRAME_MS, (now) => {
    const dt = (now - lastNow) / 1000;
    lastNow = now;
    draw((now - t0) / 1000, dt);
  });

  // Reduced motion: one settled frame, no timer and no animation frame.
  function start() {
    if (motion.matches) {
      loop.stop();
      draw(0, 0);
    } else {
      lastNow = performance.now();
      draw((lastNow - t0) / 1000, 0);
      loop.start();
    }
  }

  const redraw = () => {
    readPalette();
    if (motion.matches) draw(0, 0);
    else draw((performance.now() - t0) / 1000, 0);
  };

  const onPointerMove = (e) => {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    targetPx = clamp(((e.clientX - (box.left + box.width / 2)) / (box.width * 0.6)), -1, 1);
    targetPy = clamp(((e.clientY - (box.top + box.height / 2)) / (box.height * 0.6)), -1, 1);
  };
  const onPointerLeave = () => {
    targetPx = 0;
    targetPy = 0;
  };
  const onDarkChange = () => redraw();
  const onResize = () => redraw();

  dark.addEventListener('change', onDarkChange);
  motion.addEventListener('change', start);
  addEventListener('resize', onResize);
  if (state.trackPointer) {
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerleave', onPointerLeave);
  }

  readPalette();
  start();

  return {
    update(patch = {}) {
      if (patch.scene && patch.scene !== state.scene) {
        state.prevScene = state.scene;
        state.scene = patch.scene;
        state.sceneBlend = motion.matches ? 1 : 0;
      }
      if (patch.pattern) state.pattern = patch.pattern;
      if (patch.shape) state.shape = patch.shape;
      if (patch.tabLayout) state.tabLayout = patch.tabLayout;
      if (patch.importSource !== undefined) {
        if (patch.importSource !== state.importSource) {
          pulse = 1;
          pulseHead = 0;
        }
        state.importSource = patch.importSource;
      }
      if (typeof patch.shieldEnabled === 'boolean') state.shieldEnabled = patch.shieldEnabled;
      if (patch.sleepPolicy) state.sleepPolicy = patch.sleepPolicy;
      if (typeof patch.cleanUrls === 'boolean') state.cleanUrls = patch.cleanUrls;
      if (patch.agentState) state.agentState = patch.agentState;
      redraw();
    },
    triggerPulse() {
      pulse = 1;
      pulseHead = 0;
      if (motion.matches) draw(0, 0);
    },
    redraw,
    destroy() {
      loop.stop();
      dark.removeEventListener('change', onDarkChange);
      motion.removeEventListener('change', start);
      removeEventListener('resize', onResize);
      if (state.trackPointer) {
        root.removeEventListener('pointermove', onPointerMove);
        root.removeEventListener('pointerleave', onPointerLeave);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Start page artworks (`renderArt`, `startLoop`)
//
// Sixteen styles (ART_CATALOG), drawn in ink alone on a transparent canvas, so
// the ground is the page's own. Dot size carries tone; `globalAlpha` is the
// only other lever, and it mixes ink into ground exactly as tokens.css does.
// Everything is a dot; there are no lines. Every style honours `shape`
// (round or square); `mark` also honours `pattern` and `density`.
//
// Options: { motion: 'gentle' | 'still', pattern, shape, density, ink,
// alpha (0..1), calm (quiet ellipse behind a centred input), t (seconds) }.
// ---------------------------------------------------------------------------

// Every artwork, in the order the Theme page shows them.
export const ART_CATALOG = Object.freeze(
  [
    ['mark', 'ass Mark'],
    ['topo', 'Topo'],
    ['orbital', 'Orbital'],
    ['waves', 'Waves'],
    ['grid', 'Grid'],
    ['constellation', 'Constellation'],
    ['dunes', 'Dunes'],
    ['helix', 'Helix'],
    ['moire', 'Moiré'],
    ['prism', 'Prism'],
    ['radar', 'Radar'],
    ['ripple', 'Ripple'],
    ['horizon', 'Horizon'],
    ['lissajous', 'Lissajous'],
    ['spiral', 'Spiral'],
    ['none', 'Minimal'],
  ].map(([id, label]) => Object.freeze({ id, label })),
);
export const ART_STYLES = Object.freeze(ART_CATALOG.map((a) => a.id));
// What a full-bleed backdrop is drawn with: faint, and quiet behind the input.
export const ART_BACKDROP = Object.freeze({ calm: true, alpha: 0.34 });
const FIELD_FRAME_MS = 40;

const readInkVar = () =>
  parseHex(getComputedStyle(document.documentElement).getPropertyValue('--ink')) || '#000000';

// A factor in [0.06, 1]: low inside an ellipse at the centre, 1 outside it.
function calmer(w, h) {
  const rx = Math.min(w * 0.36, 380);
  const ry = Math.min(h * 0.24, 170);
  const cx = w / 2;
  const cy = h / 2;
  return (x, y) => {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    return 0.06 + 0.94 * smoothstep(0.55, 1.3, Math.sqrt(dx * dx + dy * dy));
  };
}
const ONE = () => 1;

// Gaussian hills [x, y, spread, height] in units of min(w, h) from the centre.
const HILLS = [
  [-0.62, -0.3, 0.4, 1.0],
  [0.55, 0.22, 0.34, 0.86],
  [0.08, 0.7, 0.46, -0.6],
  [-0.18, -0.82, 0.28, 0.52],
  [1.0, -0.6, 0.44, 0.72],
  [-1.05, 0.55, 0.38, 0.64],
];
const TOPO_LEVELS = 7;

function drawTopo(ctx, w, h, t, o, calm) {
  const base = Math.min(w, h);
  const g = Math.max(clamp(base / 95, 2.4, 6.5), Math.sqrt((w * h) / 20000));
  const rise = g * 0.866;
  const rmax = g * 0.32;
  const hw = g * 0.62;
  const square = o.shape === 'square';
  const cx = w / 2;
  const cy = h / 2;
  const amps = HILLS.map((hill, k) => hill[3] * (1 + 0.07 * Math.sin(t * 0.32 + k * 1.7)));
  for (let j = 0, y = g / 2; y < h + g; j++, y += rise) {
    for (let x = (j & 1 ? g / 2 : 0) + g / 4; x < w + g; x += g) {
      const u = (x - cx) / base;
      const v = (y - cy) / base;
      let f = 0.16 * u - 0.1 * v;
      let fx = 0.16;
      let fy = -0.1;
      for (let k = 0; k < HILLS.length; k++) {
        const hill = HILLS[k];
        const dx = u - hill[0];
        const dy = v - hill[1];
        const s2 = hill[2] * hill[2];
        const e = amps[k] * Math.exp(-(dx * dx + dy * dy) / (2 * s2));
        f += e;
        fx -= (e * dx) / s2;
        fy -= (e * dy) / s2;
      }
      const level = f * TOPO_LEVELS;
      const frac = level - Math.floor(level);
      const dist = ((Math.min(frac, 1 - frac) / TOPO_LEVELS) / (Math.hypot(fx, fy) || 1e-3)) * base;
      if (dist >= hw) continue;
      const index = ((Math.round(level) % 4) + 4) % 4 === 0;
      const r = rmax * (index ? 1.3 : 1) * (1 - (dist / hw) * 0.55) * calm(x, y);
      addDot(ctx, x, y, r, square);
    }
  }
}

function drawOrbital2d(ctx, w, h, t, o, calm) {
  const base = Math.min(w, h);
  const cx = w / 2;
  const cy = h / 2;
  const pitch = clamp(base / 46, 3, 11);
  const rmax = pitch * 0.34;
  const square = o.shape === 'square';
  const reach = Math.hypot(w, h) / 2 + pitch;
  const gap = clamp(base * 0.075, 6, 56);
  let R = base * 0.15;
  for (let i = 0; R < reach; i++) {
    const dir = i & 1 ? -1 : 1;
    // Harmonic rates: ring i turns at 1 / (i + 1) of the innermost.
    const turn = (dir * t * 0.14) / (i + 1) + i * 0.9;
    const light = i * 0.7 + (dir * t * 0.09) / (i + 1);
    const n = Math.max(14, Math.round((TAU * R) / pitch));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + turn;
      const sheen = 0.5 + 0.5 * Math.cos(a - light);
      const x = cx + Math.cos(a) * R;
      const y = cy + Math.sin(a) * R;
      addDot(ctx, x, y, rmax * (0.32 + 0.68 * sheen ** 1.6) * calm(x, y), square);
    }
    if (i % 2 === 0) {
      const a = light + Math.PI * 0.08;
      const x = cx + Math.cos(a) * R;
      const y = cy + Math.sin(a) * R;
      addDot(ctx, x, y, rmax * 2.1 * calm(x, y), square);
    }
    R += gap * (1 + i * 0.05);
  }
}

function drawWaves(ctx, w, h, t, o, calm) {
  const base = Math.min(w, h);
  const p = clamp(base / 42, 3.4, 13);
  const rmax = p * 0.4;
  const k = TAU / (base * 0.62);
  const square = o.shape === 'square';
  const offset = o.pattern !== 'matrix';
  for (let j = 0, y = p / 2; y < h + p; j++, y += p) {
    const bend = Math.sin(y * k * 0.55 + t * 0.12) * 1.4;
    for (let x = (offset && j & 1 ? p / 2 : 0) + p / 2; x < w + p; x += p) {
      const s =
        Math.sin(x * k + bend + t * 0.25) * 0.62 +
        Math.sin(x * k * 0.43 - y * k * 0.8 - t * 0.17) * 0.38;
      const r = rmax * (0.5 + 0.5 * s) ** 2.2 * calm(x, y);
      addDot(ctx, x, y, r, square);
    }
  }
}

function drawGrid(ctx, w, h, t, o, calm) {
  const base = Math.min(w, h);
  const cx = w / 2;
  const horizon = h / 2;
  const square = o.shape === 'square';
  // A floor and a mirrored ceiling. Rows step by a constant ratio, so the gap
  // between rows stays equal to the gap between columns at every depth.
  const step = 0.12;
  const q = 1 / (1 - step);
  const near = h * 0.56;
  const far = Math.max(h * 0.03, 3);
  const rmax = clamp(base / 95, 1.2, 5);
  for (let i = 0, sy = near; sy > far; i++, sy /= q) {
    const gx = step * sy;
    const cols = Math.ceil(w / 2 / gx) + 1;
    const rRow = rmax * (sy / near) ** 0.9;
    for (let c = -cols; c <= cols; c++) {
      const x = cx + c * gx;
      const shimmer = 0.86 + 0.14 * Math.sin(c * 0.55 - i * 0.8 + t * 0.9);
      const r = rRow * shimmer;
      addDot(ctx, x, horizon + sy, r * calm(x, horizon + sy), square);
      addDot(ctx, x, horizon - sy, r * 0.55 * calm(x, horizon - sy), square);
    }
  }
}

// ---- Shared tools for the layered styles --------------------------------------
// Each draw function gets the base alpha `a0` and an ink gain as its seventh
// and eighth arguments. The layered styles follow the mark's rule: a dot's area
// follows how much light its patch catches. They gather dots with stip(), which
// sorts each dot into one of TONES alpha steps of ink, and paint them with
// stipFlush(): one path and one fill per step, however many dots there are.

const RAD = Math.PI / 180;
const frac = (v) => v - Math.floor(v);
const wrapAngle = (a) => ((a % TAU) + TAU) % TAU;
// 1 at a 1440 x 900 window, about 0.08 in a theme thumbnail.
const sizeOf = (w, h) => Math.sqrt(w * h) / 1138;
// A dot pitch in CSS px: `full` on a full window, never below `least`.
const pitchOf = (w, h, full, least) => Math.max(least, full * Math.min(1.25, sizeOf(w, h)));

const TONES = 10;
const STIP_CAP = 40000;
let STIP = null;
let stipCount = 0;
let stipCalm = ONE;
let stipW = 0;
let stipH = 0;

function stipBegin(w, h, calm) {
  if (!STIP) {
    STIP = {
      x: new Float32Array(STIP_CAP),
      y: new Float32Array(STIP_CAP),
      r: new Float32Array(STIP_CAP),
      next: new Int32Array(STIP_CAP),
      head: new Int32Array(TONES),
    };
  }
  STIP.head.fill(-1);
  stipCount = 0;
  stipCalm = calm;
  stipW = w;
  stipH = h;
}

// One dot: radius in CSS px, tone `a` in [0, 1]. Behind the calm centre a dot
// shrinks and fades, so the input never sits on busy art.
function stip(x, y, r, a) {
  if (x < -r || y < -r || x > stipW + r || y > stipH + r) return;
  if (stipCalm !== ONE) {
    const c = stipCalm(x, y);
    r *= 0.45 + 0.55 * c;
    a *= c;
  }
  if (r < 0.3 || a < 0.04 || stipCount >= STIP_CAP) return;
  const b = a >= 1 ? TONES - 1 : (a * TONES) | 0;
  const i = stipCount++;
  STIP.x[i] = x;
  STIP.y[i] = y;
  STIP.r[i] = r;
  STIP.next[i] = STIP.head[b];
  STIP.head[b] = i;
}

// Paints every tone step. Round dots under 0.62 px are drawn as squares of the
// same area: at that size they look the same and cost far less.
function stipFlush(ctx, a0, square, gain) {
  const { x: X, y: Y, r: R, next, head } = STIP;
  for (let b = 0; b < TONES; b++) {
    let i = head[b];
    if (i < 0) continue;
    ctx.globalAlpha = Math.min(1, (a0 * gain * (b + 1)) / TONES);
    ctx.beginPath();
    for (; i >= 0; i = next[i]) {
      const r = R[i];
      if (square || r < 0.62) {
        const s = r * (square ? 0.88 : 0.886);
        ctx.rect(X[i] - s, Y[i] - s, s * 2, s * 2);
      } else {
        ctx.moveTo(X[i] + r, Y[i]);
        ctx.arc(X[i], Y[i], r, 0, TAU);
      }
    }
    ctx.fill();
  }
  ctx.globalAlpha = a0;
  ctx.beginPath();
}

// Static geometry for a canvas size, kept for the few sizes in use at once
// (thumbnails, the preview, the start page).
const artCache = new Map();
function cachedArt(key, build) {
  let v = artCache.get(key);
  if (v) return v;
  v = build();
  if (artCache.size >= 12) artCache.delete(artCache.keys().next().value);
  artCache.set(key, v);
  return v;
}

// A stable value in [0, 1) for a pair of whole numbers.
const hash2 = (i, j) => {
  let n = Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

// A small seeded generator, so scattered points stay put from frame to frame.
const seeded = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
};

// ---- constellation: a living deep sky ------------------------------------------
// A Milky Way of star clouds, dark lanes and wisps crosses the field on a
// diagonal, its axis held off the centre toward the upper left; a deep scatter
// of pinpricks sits behind it at three depths; six real figures frame the
// field, each drawn from its stars' true positions: [RA deg, Dec deg, magnitude].
// In motion (t > 0) every star scintillates at its own rate, a slow swell runs
// along the band, the depths drift a little apart (and follow `o.pointer`,
// [x, y] in -1..1, when a page supplies one), and now and then a meteor
// crosses. At t = 0 (still motion or reduced motion) it is one composed frame.
const NAMED_STARS = [
  // Ursa Major 0-6
  [165.93, 61.75, 1.8], [165.46, 56.38, 2.37], [178.46, 53.69, 2.44], [183.86, 57.03, 3.3],
  [193.51, 55.96, 1.77], [200.98, 54.93, 2.2], [206.89, 49.31, 1.86],
  // Cassiopeia 7-11
  [2.29, 59.15, 2.28], [10.13, 56.54, 2.24], [14.18, 60.72, 2.15], [21.45, 60.24, 2.68],
  [28.6, 63.67, 3.35],
  // Cygnus 12-16
  [310.36, 45.28, 1.25], [305.56, 40.26, 2.23], [292.68, 27.96, 3.05], [311.55, 33.97, 2.48],
  [296.24, 45.13, 2.87],
  // Orion 17-23
  [88.79, 7.41, 0.5], [81.28, 6.35, 1.64], [85.19, -1.94, 1.77], [84.05, -1.2, 1.69],
  [83.0, -0.3, 2.23], [86.94, -9.67, 2.06], [78.63, -8.2, 0.13],
  // Lyra 24-28
  [279.23, 38.78, 0.03], [281.19, 37.6, 4.36], [282.52, 33.36, 3.5], [284.74, 32.69, 3.25],
  [283.63, 36.9, 4.3],
  // The Pleiades 29-36, a cluster with no figure lines
  [56.87, 24.11, 2.87], [57.29, 24.05, 3.62], [56.22, 24.11, 3.7], [56.46, 24.37, 3.87],
  [56.58, 23.95, 4.18], [56.3, 24.47, 4.29], [57.3, 24.14, 5.05], [56.2, 24.29, 5.45],
];
// Pairs of NAMED_STARS indices joined by a figure line.
const FIGURE_LINKS = [
  0, 1, 1, 2, 2, 3, 3, 0, 3, 4, 4, 5, 5, 6,
  7, 8, 8, 9, 9, 10, 10, 11,
  12, 13, 13, 14, 16, 13, 13, 15,
  17, 18, 17, 19, 18, 21, 19, 20, 20, 21, 19, 22, 21, 23,
  24, 25, 25, 26, 26, 27, 27, 28, 28, 25,
];
// Where each figure sits: [first star, star count, centre x and y (shares of w
// and h), size (share of min(w, h)), turn (radians)]. All six stay outside the
// calm ellipse, framing the field.
const FIGURES = [
  [0, 7, 0.17, 0.2, 0.36, -0.12], // Ursa Major, upper left
  [7, 5, 0.79, 0.13, 0.22, 0], // Cassiopeia, upper right
  [12, 5, 0.85, 0.8, 0.3, 0.2], // Cygnus, lower right
  [17, 7, 0.09, 0.58, 0.26, 0], // Orion, left
  [24, 5, 0.64, 0.88, 0.12, 0], // Lyra, below, beside Cygnus
  [29, 8, 0.91, 0.43, 0.085, 0], // the Pleiades, right
];
const PLEIADES = 5; // its row in FIGURES: drawn in a faint haze
// Lone first-magnitude beacons: [x, y, magnitude]. Arcturus at the top, where
// the Dipper's handle points; Sirius below Orion, where his belt points.
const BEACONS = [
  [0.47, 0.07, -0.05],
  [0.2, 0.84, -1.46],
];

// Each named star in its figure's own frame, about one unit across: a gnomonic
// projection about the figure's centre, east to the left and north up, as the
// sky is seen from below. Built on first use.
let FIG_UNIT = null;
function figureUnits() {
  if (FIG_UNIT) return FIG_UNIT;
  FIG_UNIT = new Float32Array(NAMED_STARS.length * 2);
  const dir = ([ra, dec]) => [
    Math.cos(dec * RAD) * Math.cos(ra * RAD),
    Math.cos(dec * RAD) * Math.sin(ra * RAD),
    Math.sin(dec * RAD),
  ];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  for (const [first, count] of FIGURES) {
    const v = [];
    const c = [0, 0, 0];
    for (let i = first; i < first + count; i++) {
      const p = dir(NAMED_STARS[i]);
      v.push(p);
      c[0] += p[0];
      c[1] += p[1];
      c[2] += p[2];
    }
    const cl = Math.hypot(c[0], c[1], c[2]);
    c[0] /= cl;
    c[1] /= cl;
    c[2] /= cl;
    const el = Math.hypot(c[0], c[1]);
    const e = [-c[1] / el, c[0] / el, 0]; // east: the pole crossed with the centre
    const n = [c[1] * e[2] - c[2] * e[1], c[2] * e[0] - c[0] * e[2], c[0] * e[1] - c[1] * e[0]];
    const uv = v.map((p) => {
      const d = dot(p, c);
      return [-dot(p, e) / d, -dot(p, n) / d];
    });
    const xs = uv.map((q) => q[0]);
    const ys = uv.map((q) => q[1]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const my = (Math.min(...ys) + Math.max(...ys)) / 2;
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    uv.forEach(([x, y], k) => {
      FIG_UNIT[(first + k) * 2] = (x - mx) / span;
      FIG_UNIT[(first + k) * 2 + 1] = (y - my) / span;
    });
  }
  return FIG_UNIT;
}

// The band's shape, in shares of min(w, h) along and across its axis.
// Star clouds, where it swells and thickens: [along, spread].
const SKY_CLOUDS = [
  [-0.95, 0.16], [-0.42, 0.2], [0.12, 0.14], [0.66, 0.22], [1.15, 0.15],
];
// Dark nebulae, where almost nothing shows: [along, across, radius].
const SKY_VOIDS = [
  [-0.66, 0.02, 0.07], [-0.08, -0.04, 0.045], [0.46, 0.05, 0.06], [0.98, -0.02, 0.08],
];
// Wisps beside the band: [from, to (along), offset (band widths), sway, wavelength].
const SKY_WISPS = [
  [-1.0, -0.35, 1.7, 0.035, 0.42],
  [-0.55, 0.15, -1.9, 0.03, 0.55],
  [0.05, 0.7, 2.1, 0.04, 0.38],
  [0.4, 1.1, -1.6, 0.03, 0.5],
  [-0.2, 0.35, 2.8, 0.025, 0.3],
];
// Pinpricks at three depths: [count at full size, least and most size, skew
// toward the least, share of the parallax offset].
const SKY_DEPTHS = [
  [1000, 0, 0.45, 2.4, 0.22],
  [320, 0.25, 0.75, 1.6, 0.5],
  [70, 0.6, 1, 1, 1],
];

// The Milky Way and the field stars for one canvas size, seeded so they stay
// put from frame to frame. The band runs from the lower left to the upper
// right, its axis held off the centre toward the upper left.
function constellationSky(w, h) {
  return cachedArt(`constellation|${w}|${h}`, () => {
    const rnd = seeded(1609);
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(TAU * rnd());
    const m = Math.min(w, h);
    const keep = clamp((w * h) / 1296000, 0.06, 1);
    const ax = 0.894;
    const ay = -0.447;
    const ox = w / 2 + ay * 0.3 * m;
    const oy = h / 2 - ax * 0.3 * m;
    const L = Math.hypot(w, h) * 0.62;
    const cloudAt = (u) => {
      let c = 0;
      for (const [cu, cs] of SKY_CLOUDS) c = Math.max(c, Math.exp(-((u / m - cu) ** 2) / (2 * cs * cs)));
      return 0.3 + 0.7 * c;
    };
    const voidAt = (u, v) => {
      let d = 0;
      for (const [vu, vv, vr] of SKY_VOIDS) {
        d = Math.max(d, 1 - smoothstep(0.55, 1, Math.hypot(u / m - vu, v / m - vv) / vr));
      }
      return d;
    };
    const widthAt = (cloud) => m * (0.05 + 0.05 * cloud);
    const meander = (u) => m * 0.035 * Math.sin((u / m) * 2.3 + 0.4);

    // Grains: [x, y, size, nearness to the core, place along the band].
    const band = [];
    const nb = Math.round(2600 * keep);
    const put = (u, v, q, core) => band.push(ox + ax * u - ay * v, oy + ay * u + ax * v, q, core, u / m);
    for (let tries = 0; band.length < nb * 5 && tries < nb * 12; tries++) {
      const u = (rnd() * 2 - 1) * L;
      const cloud = cloudAt(u);
      if (rnd() > cloud) continue;
      const sig = widthAt(cloud);
      const v0 = meander(u);
      const v = v0 + gauss() * sig * (rnd() < 0.18 ? 2.4 : 1); // some in a thin outer haze
      // The dark rift: a lane down the band that wanders and narrows.
      const rift = v0 + sig * (0.16 + 0.28 * Math.sin((u / m) * 3.7 + 1.1));
      const half = sig * (0.1 + 0.06 * (1 + Math.sin((u / m) * 5.3)));
      if (Math.abs(v - rift) < half && rnd() < 0.85) continue;
      if (rnd() < 0.93 * voidAt(u, v)) continue;
      const core = Math.exp(-((v - v0) ** 2) / (2 * sig * sig)) * cloud;
      if (rnd() < 0.07 * cloud) {
        // A knot: a few coarser grains bunched together.
        const spread = m * 0.006;
        for (let j = 3 + ((rnd() * 5) | 0); j > 0; j--) {
          put(u + gauss() * spread, v + gauss() * spread, 0.25 + 0.6 * rnd(), Math.min(1, core + 0.25));
        }
      } else {
        put(u, v, rnd() ** 1.8, core);
      }
    }
    const pitch = Math.max(1.6, 3.4 * Math.min(1.25, sizeOf(w, h)));
    for (const [u0, u1, off, sway, wave] of SKY_WISPS) {
      const len = (u1 - u0) * m;
      for (let d = 0; d < len; d += pitch) {
        const env = Math.sin((Math.PI * d) / len) ** 0.8;
        if (rnd() > 0.35 + 0.6 * env) continue;
        const u = u0 * m + d;
        const v = meander(u) + off * widthAt(cloudAt(u)) + Math.sin((u / m / wave) * TAU) * sway * m + gauss() * m * 0.004;
        put(u, v, 0.1 + 0.3 * rnd() * env, 0.45 * env);
      }
    }

    // Pinpricks: [x, y, size, phase, rate, depth].
    const field = [];
    for (const [n, lo, hi, skew, depth] of SKY_DEPTHS) {
      for (let j = Math.round(n * keep); j > 0; j--) {
        field.push(rnd() * w, rnd() * h, lo + (hi - lo) * rnd() ** skew, rnd() * TAU, 0.5 + 2 * rnd(), depth);
      }
    }
    return { band: new Float32Array(band), field: new Float32Array(field) };
  });
}

const CONST_SPOTS = new Float32Array(NAMED_STARS.length * 3); // x, y, line clearance
const AXIS_X = [1, 0, -1, 0]; // the four points of a sparkle
const AXIS_Y = [0, 1, 0, -1];

function drawConstellation(ctx, w, h, t, o, calm, a0, gain) {
  const sky = constellationSky(w, h);
  const unit = figureUnits();
  stipBegin(w, h, calm);
  const m = Math.min(w, h);
  const z = sizeOf(w, h);
  const small = z < 0.4; // a thumbnail or the theme preview: plainer stars, no meteor
  // No dot is a speck: the faintest full-window grain is about 0.8 CSS px across.
  const s = clamp(0.5 + 0.5 * z, 0.6, 1.3);
  const moving = t > 0;

  // Depth: each layer moves by its share of one offset, a slow drift plus the
  // pointer when the page supplies it. The nearest layer moves the most.
  let px = 0;
  let py = 0;
  if (moving) {
    const p = o.pointer;
    const pointed = Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
    const reach = Math.min(1, z);
    px = (5 * Math.sin(t * 0.031) + (pointed ? clamp(p[0], -1, 1) * 12 : 0)) * reach;
    py = (3.5 * Math.cos(t * 0.023) + (pointed ? clamp(p[1], -1, 1) * 8 : 0)) * reach;
  }
  const wrap = (v, n) => (v < 0 ? v + n : v >= n ? v - n : v);
  // Scintillation in [-1, 1]: two beats per star that never fall in step; 0 when still.
  const scint = (ph, rate) =>
    moving ? 0.65 * Math.sin(t * rate + ph) + 0.35 * Math.sin(t * rate * 2.31 + ph * 1.7) : 0;

  // Pinpricks, farthest first. Size and tone both breathe, so a twinkle
  // stays smooth across the tone steps.
  const F = sky.field;
  for (let i = 0; i < F.length; i += 6) {
    const q = F[i + 2];
    const d = F[i + 5];
    const amp = 0.1 + 0.35 * q;
    const tw = scint(F[i + 3], F[i + 4]);
    stip(
      wrap(F[i] - px * d, w),
      wrap(F[i + 1] - py * d, h),
      Math.max(0.32, s * (0.5 + 1.35 * q) * (1 + 0.25 * amp * tw)), // dims, never blinks out
      (0.18 + 0.62 * q) * (1 + amp * tw),
    );
  }

  // The Milky Way: grains sized and toned by how near the band's core they
  // lie, under a slow swell that travels along it; the coarsest grains glint.
  const B = sky.band;
  const bx = px * 0.4;
  const by = py * 0.4;
  for (let i = 0; i < B.length; i += 5) {
    const q = B[i + 2];
    const U = B[i + 4];
    let swell = 0.86 + 0.14 * Math.sin(U * 5.2 - t * 0.38) * Math.cos(U * 1.9 + t * 0.21);
    let r = s * (0.5 + 1.15 * q * q);
    if (moving && q > 0.72) {
      const tw = scint(i * 0.37, 0.9 + q);
      r *= 1 + 0.12 * tw;
      swell *= 1 + 0.2 * tw;
    }
    stip(B[i] - bx, B[i + 1] - by, r, (0.1 + 0.44 * B[i + 3]) * (0.62 + 0.38 * q) * swell);
  }

  // A star by magnitude. First magnitude: a core, a tight halftone halo and a
  // four-point sparkle that lengthens as the star flares. Second: a core with
  // four short points. The rest: plain dots. Returns the clearance a figure
  // line keeps from it.
  const halo = (x, y, R, n, r, a, ph) => {
    for (let k = 0; k < n; k++) {
      const b = (k / n) * TAU + ph;
      stip(x + R * Math.cos(b), y + R * Math.sin(b), r, a);
    }
  };
  const star = (x, y, mag, i) => {
    const tw = scint(TAU * hash2(i, 31), 0.55 + 1.5 * hash2(i, 47));
    const pulse = 1 + 0.12 * tw;
    const tone = 1 + 0.16 * tw;
    if (mag < 1) {
      const r = s * Math.min(3.8, 2.9 + 0.35 * (1 - mag)) * pulse;
      stip(x, y, r, tone);
      // The halo dots sit between the sparkle's points, never on them.
      halo(x, y, r * 1.95, 8, 0.8 * s, 0.6 * tone, Math.PI / 8);
      if (!small) halo(x, y, r * 2.9 + 2 * s, 12, 0.55 * s, 0.3 * tone, Math.PI / 12);
      const n = small ? 2 : 4;
      const step = 2.5 * s * (0.85 + 0.3 * tw);
      for (let k = 0; k < 4; k++) {
        for (let j = 1; j <= n; j++) {
          const f = j / n;
          const d = r * 1.25 + j * step;
          stip(x + AXIS_X[k] * d, y + AXIS_Y[k] * d, s * (1.05 - 0.6 * f), (0.9 - 0.62 * f) * tone);
        }
      }
      return r * 3.1 + 5 * s;
    }
    if (mag < 2.3) {
      // Up to 2.3, so Orion's three belt stars and the W's brightest share a tier.
      const r = s * (2.4 - 0.4 * (mag - 1)) * pulse;
      stip(x, y, r, 0.95 * tone);
      if (!small) {
        const d = r * 1.3 + 2.2 * s * (0.85 + 0.3 * tw);
        for (let k = 0; k < 4; k++) stip(x + AXIS_X[k] * d, y + AXIS_Y[k] * d, 0.6 * s, 0.42 * tone);
      }
      return r * 2.4 + 3 * s;
    }
    if (mag < 3.2) {
      const r = s * (1.75 - 0.3 * (mag - 2.1)) * pulse;
      stip(x, y, r, 0.86 * tone);
      return r + 4 * s;
    }
    const r = s * Math.max(0.85, 1.35 - 0.2 * (mag - 3.2)) * pulse;
    stip(x, y, r, 0.68 * tone);
    return r + 3.5 * s;
  };

  // The figures and beacons sit nearer than the band.
  const fx0 = px * 0.75;
  const fy0 = py * 0.75;
  for (const [first, count, fx, fy, size, rot] of FIGURES) {
    const ax = fx * w - fx0;
    const ay = fy * h - fy0;
    const k = size * m;
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    for (let i = first; i < first + count; i++) {
      const u = unit[i * 2];
      const v = unit[i * 2 + 1];
      const x = ax + k * (c * u - sn * v);
      const y = ay + k * (sn * u + c * v);
      CONST_SPOTS[i * 3] = x;
      CONST_SPOTS[i * 3 + 1] = y;
      CONST_SPOTS[i * 3 + 2] = star(x, y, NAMED_STARS[i][2], i);
    }
  }
  BEACONS.forEach(([x, y, mag], i) => star(x * w - fx0, y * h - fy0, mag, 40 + i));

  // The Pleiades' reflection haze: faint grains scattered about the cluster.
  {
    const [, , fx, fy, size] = FIGURES[PLEIADES];
    const k = size * m;
    for (let j = 0; j < 22; j++) {
      const a = TAU * hash2(j, 11);
      const d = k * 0.62 * Math.sqrt(hash2(j, 13));
      stip(
        fx * w - fx0 + Math.cos(a) * d,
        fy * h - fy0 + Math.sin(a) * d * 0.8,
        s * (0.45 + 0.4 * hash2(j, 17)),
        0.16 + 0.1 * hash2(j, 19),
      );
    }
  }

  // Sightlines: short dashes of fine dots, held back from each star by its
  // clearance, faint enough to read as geometry and never as wiring.
  const step = Math.max(2.8, 4.6 * s);
  for (let i = 0; i < FIGURE_LINKS.length; i += 2) {
    const a = FIGURE_LINKS[i] * 3;
    const b = FIGURE_LINKS[i + 1] * 3;
    const x1 = CONST_SPOTS[a];
    const y1 = CONST_SPOTS[a + 1];
    const len = Math.hypot(CONST_SPOTS[b] - x1, CONST_SPOTS[b + 1] - y1);
    if (!(len > 1)) continue;
    const ux = (CONST_SPOTS[b] - x1) / len;
    const uy = (CONST_SPOTS[b + 1] - y1) / len;
    let n = 0;
    for (let d = CONST_SPOTS[a + 2]; d < len - CONST_SPOTS[b + 2]; d += step) {
      if (n++ % 5 < 3) stip(x1 + ux * d, y1 + uy * d, 0.55 * s, 0.24);
    }
  }

  // Now and then a meteor: in about two of three seven-second windows, one
  // streak at a seeded time, place and angle, fading in and out along its path.
  if (moving && !small) {
    const P = 7;
    const LIFE = 1.1;
    const n = Math.floor(t / P);
    const p = (t - n * P - hash2(n, 3) * (P - LIFE)) / LIFE;
    if (p > 0 && p < 1 && hash2(n, 1) < 0.68) {
      const ang = 0.5 + 0.35 * hash2(n, 11); // radians below the horizontal
      const ux = Math.cos(ang) * (hash2(n, 9) < 0.5 ? 1 : -1);
      const uy = Math.sin(ang);
      const travel = 0.42 * m;
      const tail = 0.16 * m;
      const hx = w * (0.08 + 0.84 * hash2(n, 5)) + ux * travel * p;
      const hy = h * (0.04 + 0.3 * hash2(n, 7)) + uy * travel * p;
      const env = Math.sin(Math.PI * p);
      const gap = 2.6 * s;
      for (let d = 0; d < Math.min(travel * p, tail); d += gap) {
        const f = d / tail;
        stip(hx - ux * d, hy - uy * d, s * (1.5 - 1.1 * f), env * (1 - f) * 0.95);
      }
    }
  }

  // The backdrop's alpha is set for the dense fields; this sky is sparse, so
  // it is lifted until its anchor stars reach about 0.85 of the ink.
  stipFlush(ctx, a0, o.shape === 'square', gain * Math.max(1, 0.85 / Math.max(a0, 0.05)));
}

// ---- dunes: three receding ridges under a low sun on the right ---------------
// [baseline, amplitude (shares of h), wavelength (share of w), phase, pitch scale, haze]
const DUNES = [
  [0.43, 0.06, 0.42, 0.7, 0.62, 0.5],
  [0.62, 0.1, 0.7, 2.3, 0.8, 0.74],
  [0.88, 0.16, 1.1, 4.1, 1, 1],
];
let DUNE_CREST = new Float32Array(0);

// Ridged multifractal: each octave folds a skewed sine into a sharp crest and is
// weighted by the octave before it, so detail gathers on the ridges. 0 to ~1.3.
function ridged(u, ph) {
  let sum = 0;
  let amp = 1;
  let weight = 1;
  let f = 1;
  for (let k = 0; k < 4; k++) {
    const x = u * f + ph * (k + 1);
    let v = 1 - Math.abs(Math.sin(x + 0.42 * Math.sin(x)));
    v *= v * weight;
    weight = clamp(v * 1.8, 0, 1);
    sum += v * amp;
    amp *= 0.46;
    f *= 2.07;
  }
  return sum;
}

function drawDunes(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const p = pitchOf(w, h, 10.5, 1.7);
  const hex = o.pattern !== 'matrix';
  const drift = t * 0.008;
  const cs = 2; // crest sampling, px
  const cols = Math.ceil(w / cs) + 3;
  if (DUNE_CREST.length < cols * 3) DUNE_CREST = new Float32Array(cols * 3);
  const C = DUNE_CREST;
  for (let k = 0; k < 3; k++) {
    const [y0, amp, wl, ph] = DUNES[k];
    for (let i = 0; i < cols; i++) {
      const u = ((i * cs) / (w * wl)) * TAU + drift * (k + 1);
      C[k * cols + i] = h * y0 - h * amp * Math.min(1.2, ridged(u, ph) / 1.1);
    }
  }
  const col = (x) => clamp(Math.round(x / cs), 1, cols - 2);
  const crestAt = (k, x) => C[k * cols + col(x)];
  const slopeAt = (k, x) => {
    const i = k * cols + col(x);
    return (C[i + 1] - C[i - 1]) / (2 * cs);
  };
  const hidden = (k, x, y) => {
    for (let m = k + 1; m < 3; m++) if (y >= crestAt(m, x)) return true;
    return false;
  };

  // Haze over the far ridge, thickest at the skyline.
  {
    const q = p * 0.6;
    for (let j = 0, y = h * 0.2; y < h * 0.46; j++, y += q * 0.866) {
      for (let i = 0, x = j & 1 ? q / 2 : 0; x < w; i++, x += q) {
        const c0 = crestAt(0, x);
        if (y >= c0) continue;
        if (hash2(i, j) > 0.5 * Math.exp(-(c0 - y) / (h * 0.05))) continue;
        stip(x, y, q * 0.24, 0.3);
      }
    }
  }

  for (let k = 0; k < 3; k++) {
    const haze = DUNES[k][5];
    const q = p * DUNES[k][4];
    const rise = hex ? q * 0.866 : q;
    let top = Infinity;
    for (let i = 0; i < cols; i++) top = Math.min(top, C[k * cols + i]);
    for (let j = 0, y = Math.max(0, top); y < h + q; j++, y += rise) {
      for (let x = hex && j & 1 ? q / 2 : 0; x < w + q; x += q) {
        const c = crestAt(k, x);
        if (y < c || hidden(k, x, y)) continue;
        const below = k < 2 ? Math.min(crestAt(k + 1, x), h) : h;
        const depth = clamp((y - c) / Math.max(q, below - c), 0, 1);
        // The face's turn toward the sun, read from the crest a little upwind,
        // so the line between sun and shade leans down the slope.
        const lit = smoothstep(-0.1, 0.12, slopeAt(k, x + (y - c) * 0.8));
        // Windward faces take full dots that ease toward the trough; slip faces
        // keep only a fine stipple.
        let light = lerp(0.08 + 0.1 * (1 - depth), 0.96 - 0.42 * depth, lit);
        // Wind ripples: shaded grooves parallel to the crest on the lit faces.
        const rp = frac((y - c) / (q * 3.2) + 0.22 * Math.sin(x / (q * 9) + k * 1.7) - t * 0.04);
        if (rp < 0.22) light *= 1 - 0.5 * lit;
        stip(x, y, q * 0.5 * Math.sqrt(light), (0.42 + 0.58 * light) * haze);
      }
    }
    // The crest: a crisp edge of light along each ridge.
    for (let x = 0; x < w; x += q * 0.55) {
      const c = crestAt(k, x);
      if (!hidden(k, x, c)) stip(x, c, q * 0.3, haze);
    }
  }
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// ---- helix: a double helix in perspective, running up the diagonal ------------
// World units are pixels at the focal depth on a 900 px tall window.
const HELIX_R = 118;
const HELIX_PITCH = 430;
const HELIX_GROOVE = 0.78 * Math.PI; // the second strand trails: major and minor grooves
const HELIX_D = norm(1, -0.56, 0.6); // the axis, receding toward the top right
const HELIX_N1 = norm(HELIX_D[1], -HELIX_D[0], 0);
const HELIX_N2 = [
  HELIX_D[1] * HELIX_N1[2] - HELIX_D[2] * HELIX_N1[1],
  HELIX_D[2] * HELIX_N1[0] - HELIX_D[0] * HELIX_N1[2],
  HELIX_D[0] * HELIX_N1[1] - HELIX_D[1] * HELIX_N1[0],
];
const HELIX_L = norm(-0.5, -0.72, -0.48); // toward the light: up, left, in front

function drawHelix(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const S = Math.min(w, h) / 900;
  const [Dx, Dy, Dz] = HELIX_D;
  const [ax1, ay1, az1] = HELIX_N1;
  const [ax2, ay2, az2] = HELIX_N2;
  const [Lx, Ly, Lz] = HELIX_L;
  const k = TAU / HELIX_PITCH;
  const phase = t * 0.22;
  const S0 = -1500;
  const S1 = 1800;
  let px = 0;
  let py = 0;
  let pk = 0;
  let fog = 0;
  // Pinhole camera at the origin looking down +z; the focal depth is 1000.
  const put = (x, y, z) => {
    if (z < 160) return false;
    pk = (S * 1000) / z;
    px = w / 2 + x * pk;
    py = h / 2 + y * pk;
    fog = clamp((z - 380) / 1320, 0, 1);
    return true;
  };

  // Backbones: each strand a ribbon three dots wide, lit by its outward normal.
  // The inside of the far turn shows through, dimmer.
  for (let s = S0; s <= S1; s += 5.2) {
    const cx = 30 + s * Dx;
    const cy = 40 + s * Dy;
    const cz = 1000 + s * Dz;
    for (let j = 0; j < 2; j++) {
      const th = k * s + phase + j * HELIX_GROOVE;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      const nx = c * ax1 + sn * ax2;
      const ny = c * ay1 + sn * ay2;
      const nz = c * az1 + sn * az2;
      const bx = cx + HELIX_R * nx;
      const by = cy + HELIX_R * ny;
      const bz = cz + HELIX_R * nz;
      const facing = -(nx * bx + ny * by + nz * bz);
      const lam = nx * Lx + ny * Ly + nz * Lz;
      const shade = facing > 0 ? 0.2 + 0.8 * Math.max(0, lam) : 0.1 + 0.42 * Math.max(0, -lam);
      const back = facing > 0 ? 1 : 0.55;
      for (let v = -1; v <= 1; v++) {
        if (!put(bx + v * 7 * Dx, by + v * 7 * Dy, bz + v * 7 * Dz)) continue;
        const edge = v === 0 ? 1 : 0.78;
        stip(px, py, pk * (0.7 + 1.9 * shade) * edge, (0.3 + 0.7 * shade) * (1 - 0.62 * fog) * back);
      }
    }
  }

  // Base pairs: 10.5 a turn, each a dotted chord split in the middle.
  const bp = HELIX_PITCH / 10.5;
  for (let s = Math.ceil(S0 / bp) * bp; s <= S1; s += bp) {
    const cx = 30 + s * Dx;
    const cy = 40 + s * Dy;
    const cz = 1000 + s * Dz;
    const th = k * s + phase;
    const c1 = Math.cos(th);
    const s1 = Math.sin(th);
    const c2 = Math.cos(th + HELIX_GROOVE);
    const s2 = Math.sin(th + HELIX_GROOVE);
    const Ax = cx + HELIX_R * (c1 * ax1 + s1 * ax2);
    const Ay = cy + HELIX_R * (c1 * ay1 + s1 * ay2);
    const Az = cz + HELIX_R * (c1 * az1 + s1 * az2);
    const Bx = cx + HELIX_R * (c2 * ax1 + s2 * ax2);
    const By = cy + HELIX_R * (c2 * ay1 + s2 * ay2);
    const Bz = cz + HELIX_R * (c2 * az1 + s2 * az2);
    for (let q = 0.14; q < 0.88; q += 0.068) {
      if (Math.abs(q - 0.5) < 0.05) continue;
      if (!put(Ax + (Bx - Ax) * q, Ay + (By - Ay) * q, Az + (Bz - Az) * q)) continue;
      stip(px, py, pk * 0.55, 0.5 * (1 - 0.6 * fog));
    }
  }

  // A faint outer veil: a three-start helix of the other hand, wider and slower.
  const vk = -TAU / (HELIX_PITCH * 2.6);
  for (let st = 0; st < 3; st++) {
    for (let s = S0; s <= S1; s += 15) {
      const th = vk * s - phase * 0.5 + (st * TAU) / 3;
      const c = Math.cos(th) * HELIX_R * 2.25;
      const sn = Math.sin(th) * HELIX_R * 2.25;
      if (
        !put(
          30 + s * Dx + c * ax1 + sn * ax2,
          40 + s * Dy + c * ay1 + sn * ay2,
          1000 + s * Dz + c * az1 + sn * az2,
        )
      )
        continue;
      stip(px, py, Math.max(0.45, pk * 0.5), 0.22 * (1 - 0.5 * fog));
    }
  }
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// ---- moire: two ring lattices and a grating, beating against each other -------
// The second lattice's wavenumber is the first's times phi^(1/8); the sources
// sit on a 3-4-5 (Pythagorean) diagonal and the grating runs at the golden angle.
const MOIRE_BEAT = Math.pow((1 + Math.sqrt(5)) / 2, 1 / 8);
const MOIRE_TILT = Math.atan2(3, 4);

function drawMoire(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const base = Math.min(w, h);
  const p = pitchOf(w, h, 8.8, 1.6);
  const hex = o.pattern !== 'matrix';
  const rise = hex ? p * 0.866 : p;
  const rmax = p * 0.54;
  const cx = w / 2;
  const cy = h / 2;
  const k1 = TAU / Math.max(3.3 * p, base * 0.036);
  const k2 = k1 * MOIRE_BEAT;
  const k3 = k1 * 0.5;
  const sep = base * 0.15;
  const drift = MOIRE_TILT + t * 0.025;
  const ax = cx - sep * Math.cos(drift);
  const ay = cy - sep * Math.sin(drift);
  const bx = cx + sep * 0.8 * Math.cos(drift + 0.3);
  const by = cy + sep * 0.8 * Math.sin(drift + 0.3);
  const gx = Math.cos(GOLDEN_ANGLE) * k3;
  const gy = Math.sin(GOLDEN_ANGLE) * k3;
  const ph1 = -t * 0.5;
  const ph2 = t * 0.38;
  const ph3 = t * 0.16;
  const aperture = Math.hypot(w, h) * 0.5;
  for (let j = 0, y = p / 2; y < h + p; j++, y += rise) {
    for (let x = hex && j & 1 ? p : p / 2; x < w + p; x += p) {
      const a = 0.5 + 0.5 * Math.cos(k1 * Math.hypot(x - ax, y - ay) + ph1);
      const b = 0.5 + 0.5 * Math.cos(k2 * Math.hypot(x - bx, y - by) + ph2);
      const g = 0.5 + 0.5 * Math.cos(gx * x + gy * y + ph3);
      // Where crests of both lattices coincide the dots swell; the grating
      // carves a slower third beat through them.
      let v = smoothstep(0.1, 0.8, a * b * (0.7 + 0.3 * g));
      // A round aperture: the field thins toward the corners.
      v *= 1 - smoothstep(0.72, 1.02, Math.hypot(x - cx, y - cy) / aperture);
      if (v < 0.02) continue;
      stip(x, y, rmax * Math.sqrt(v), 0.32 + 0.68 * v);
    }
  }
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// ---- prism: an upright glass prism in isometric view, splitting a beam --------
// World: x and z on the floor, y up; the prism's triangle has circumradius 1.
// Its faces are vertical, so a level beam refracts in its own plane and the
// path below is exact for those indices (dispersion widened so it reads).
const PRISM_H = 2.35;
const PRISM_YAW = -65 * RAD; // the near faces face 115 and -5 degrees
const PRISM_L = norm(-0.7, 0.85, 0.45); // toward the light: left, up
const PRISM_BEAM_Y = 1.25;
const GLASS = [1.44, 1.47, 1.5, 1.53, 1.56, 1.59, 1.62]; // red to violet
const PRISM_V = [0, 1, 2].map((i) => {
  const a = PRISM_YAW + (i * TAU) / 3;
  return [Math.cos(a), Math.sin(a)];
});

// A ray o + t d against the segment a-b; the distance t, or Infinity.
function rayEdge(ox, oz, dx, dz, a, b) {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-9) return Infinity;
  const wx = a[0] - ox;
  const wz = a[1] - oz;
  const tt = (wx * ez - wz * ex) / den;
  const s = (wx * dz - wz * dx) / den;
  return tt > 1e-6 && s >= 0 && s <= 1 ? tt : Infinity;
}

// Snell's law in 2D; n is a unit normal facing against d. Null past the critical angle.
function refract2(dx, dz, nx, nz, eta) {
  const ci = -(dx * nx + dz * nz);
  const k = 1 - eta * eta * (1 - ci * ci);
  if (k < 0) return null;
  const f = eta * ci - Math.sqrt(k);
  return [eta * dx + f * nx, eta * dz + f * nz];
}

// The outward normal of edge i (from vertex i to i + 1).
const prismNormal = (i) => {
  const m = PRISM_YAW + ((i + 0.5) * TAU) / 3;
  return [Math.cos(m), Math.sin(m)];
};

// The beam's path, worked out once: where it enters, and per band where it
// leaves and which way it goes.
let PRISM_PATH = null;
function prismPath() {
  if (PRISM_PATH) return PRISM_PATH;
  const d = [0.97, -0.24];
  const dl = Math.hypot(d[0], d[1]);
  d[0] /= dl;
  d[1] /= dl;
  // Aim a little above the middle of the lit face (edge 1).
  const a = PRISM_V[1];
  const b = PRISM_V[2];
  const aimX = a[0] + (b[0] - a[0]) * 0.42;
  const aimZ = a[1] + (b[1] - a[1]) * 0.42;
  const ox = aimX - d[0] * 14;
  const oz = aimZ - d[1] * 14;
  let tIn = Infinity;
  let eIn = -1;
  for (let i = 0; i < 3; i++) {
    const tt = rayEdge(ox, oz, d[0], d[1], PRISM_V[i], PRISM_V[(i + 1) % 3]);
    if (tt < tIn) {
      tIn = tt;
      eIn = i;
    }
  }
  const inX = ox + d[0] * tIn;
  const inZ = oz + d[1] * tIn;
  const [nx, nz] = prismNormal(eIn);
  const bands = [];
  for (const n of GLASS) {
    const d1 = refract2(d[0], d[1], nx, nz, 1 / n);
    if (!d1) continue;
    let tOut = Infinity;
    let eOut = -1;
    for (let i = 0; i < 3; i++) {
      if (i === eIn) continue;
      const tt = rayEdge(inX, inZ, d1[0], d1[1], PRISM_V[i], PRISM_V[(i + 1) % 3]);
      if (tt < tOut) {
        tOut = tt;
        eOut = i;
      }
    }
    if (eOut < 0) continue;
    const [mx, mz] = prismNormal(eOut);
    const d2 = refract2(d1[0], d1[1], -mx, -mz, n);
    if (!d2) continue;
    const l2 = Math.hypot(d2[0], d2[1]);
    bands.push([inX + d1[0] * tOut, inZ + d1[1] * tOut, d2[0] / l2, d2[1] / l2]);
  }
  PRISM_PATH = { ox, oz, inX, inZ, bands };
  return PRISM_PATH;
}

function drawPrism(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const base = Math.min(w, h);
  const p = pitchOf(w, h, 6.6, 1.5);
  const hex = o.pattern !== 'matrix';
  const u = base * 0.15;
  const ox = w * 0.7;
  const oy = h * 0.72;
  const C30 = Math.cos(Math.PI / 6);
  const SX = (X, Z) => ox + (X - Z) * C30 * u;
  const SY = (X, Y, Z) => oy + ((X + Z) * 0.5 - Y) * u;
  const [Lx, Ly, Lz] = PRISM_L;
  const V = PRISM_V;
  const HU = PRISM_H * u;

  // The faces the viewer sees: two sides (parallelograms) and the top.
  const sides = [];
  for (let i = 0; i < 3; i++) {
    const [nx, nz] = prismNormal(i);
    if (nx + nz <= 0) continue;
    const a = V[i];
    const b = V[(i + 1) % 3];
    const x0 = SX(a[0], a[1]);
    const y0 = SY(a[0], 0, a[1]);
    sides.push([x0, y0, SX(b[0], b[1]) - x0, SY(b[0], 0, b[1]) - y0, 0.06 + 0.8 * Math.max(0, nx * Lx + nz * Lz)]);
  }
  const top = V.map(([x, z]) => [SX(x, z), SY(x, PRISM_H, z)]);
  const inTop = (x, y) => {
    let sign = 0;
    for (let i = 0; i < 3; i++) {
      const [x1, y1] = top[i];
      const [x2, y2] = top[(i + 1) % 3];
      const c = (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
      if (c === 0) continue;
      if (sign === 0) sign = Math.sign(c);
      else if (Math.sign(c) !== sign) return false;
    }
    return true;
  };
  // Side face coordinates: s along the floor edge, v up the face, both 0..1.
  let fs = 0;
  let fv = 0;
  const onSide = (f, x, y) => {
    fs = (x - f[0]) / f[2];
    fv = -(y - f[1] - fs * f[3]) / HU;
    return fs >= 0 && fs <= 1 && fv >= 0 && fv <= 1;
  };
  const onPrism = (x, y) => inTop(x, y) || sides.some((f) => onSide(f, x, y));

  // The floor: an isometric lattice fading out round the prism, with the
  // prism's shadow cast along the light as a crisp patch of small dots.
  const shadow = [];
  for (const [x, z] of V) {
    shadow.push([x, z], [x - (Lx / Ly) * PRISM_H, z - (Lz / Ly) * PRISM_H]);
  }
  const hull = convexHull(shadow);
  const inHull = (x, z) => {
    for (let i = 0; i < hull.length; i++) {
      const [x1, z1] = hull[i];
      const [x2, z2] = hull[(i + 1) % hull.length];
      if ((x2 - x1) * (z - z1) - (z2 - z1) * (x - x1) < 0) return false;
    }
    return true;
  };
  const pf = p * 1.5;
  const g = pf / u;
  const RF = 2.3;
  const nF = Math.ceil(RF / g);
  for (let i = -nF; i <= nF; i++) {
    for (let j = -nF; j <= nF; j++) {
      const X = i * g;
      const Z = j * g;
      const d = Math.hypot(X, Z);
      if (d > RF) continue;
      const x = SX(X, Z);
      const y = SY(X, 0, Z);
      if (onPrism(x, y)) continue;
      let fl = 0.46 * (1 - smoothstep(RF * 0.4, RF, d));
      if (inHull(X, Z)) fl *= 0.18;
      stip(x, y, pf * 0.5 * Math.sqrt(fl), 0.3 + 0.6 * fl);
    }
  }

  // The glass: halftone faces, lighter toward the top, a glint crossing slowly.
  const glint = frac(0.12 + t * 0.018) * 1.8 - 0.4;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [X, Z] of V) {
    x0 = Math.min(x0, SX(X, Z));
    x1 = Math.max(x1, SX(X, Z));
    y0 = Math.min(y0, SY(X, PRISM_H, Z));
    y1 = Math.max(y1, SY(X, 0, Z));
  }
  const rise = hex ? p * 0.866 : p;
  for (let j = 0, y = y0; y <= y1; j++, y += rise) {
    for (let x = x0 + (hex && j & 1 ? p / 2 : 0); x <= x1; x += p) {
      let light = -1;
      if (inTop(x, y)) {
        light = 0.82 + 0.1 * Math.sin((x - x0) / (x1 - x0 || 1) * Math.PI);
      } else {
        for (const f of sides) {
          if (!onSide(f, x, y)) continue;
          const sheen = 0.5 * Math.exp(-(((fs + fv * 0.3 - glint) / 0.06) ** 2));
          light = Math.min(1, f[4] * (0.72 + 0.28 * fv) + sheen * (0.4 + f[4]));
          break;
        }
      }
      if (light < 0) continue;
      stip(x, y, p * 0.5 * Math.sqrt(light), 0.4 + 0.6 * light);
    }
  }

  // Edges, crisp: the top triangle, the sides' floor edges and the near uprights.
  const edge = (xa, ya, xb, yb, a) => {
    const len = Math.hypot(xb - xa, yb - ya);
    const n = Math.max(1, Math.round(len / (p * 0.5)));
    for (let i = 0; i <= n; i++) stip(xa + ((xb - xa) * i) / n, ya + ((yb - ya) * i) / n, p * 0.3, a);
  };
  for (let i = 0; i < 3; i++) edge(...top[i], ...top[(i + 1) % 3], 1);
  const uprights = new Set();
  for (let i = 0; i < 3; i++) {
    const [nx, nz] = prismNormal(i);
    if (nx + nz <= 0) continue;
    const a = V[i];
    const b = V[(i + 1) % 3];
    edge(SX(a[0], a[1]), SY(a[0], 0, a[1]), SX(b[0], b[1]), SY(b[0], 0, b[1]), 0.7);
    uprights.add(i).add((i + 1) % 3);
  }
  for (const i of uprights) {
    const [X, Z] = V[i];
    edge(SX(X, Z), SY(X, 0, Z), SX(X, Z), SY(X, PRISM_H, Z), 0.95);
  }

  // The beam: three coherent rows in, a faint path through the glass, then a
  // fan of seven bands, red sparse and broad to violet fine and close.
  const path = prismPath();
  const run = (xa, za, xb, zb, yOff, gap, r, a, fade) => {
    const sxa = SX(xa, za);
    const sya = SY(xa, PRISM_BEAM_Y + yOff, za);
    const dx = SX(xb, zb) - sxa;
    const dy = SY(xb, PRISM_BEAM_Y + yOff, zb) - sya;
    const len = Math.hypot(dx, dy);
    const shift = (t * 14) % gap;
    for (let d = shift; d < len; d += gap) {
      const k = fade ? Math.exp(-d / fade) : 1;
      stip(sxa + (dx * d) / len, sya + (dy * d) / len, r * (0.6 + 0.4 * k), a * k);
    }
  };
  for (const yOff of [-0.05, 0, 0.05]) {
    run(path.ox, path.oz, path.inX, path.inZ, yOff, p * 0.62, p * 0.3, yOff ? 0.7 : 0.95, 0);
  }
  path.bands.forEach(([ex, ez, dx, dz], b) => {
    const v = path.bands.length - 1 - b; // 0 for violet, the most bent
    run(path.inX, path.inZ, ex, ez, 0, p * 0.7, p * 0.24, 0.45, 0);
    run(ex, ez, ex + dx * 16, ez + dz * 16, 0, p * (0.55 + 0.14 * v), p * (0.2 + 0.035 * v), 0.95, u * 6);
  });
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// Convex hull of [x, z] points (monotone chain), anticlockwise.
function convexHull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// ---- radar: sonar over a coast, logarithmic rings, a sweep with persistence ----
// Terrain in units of min(w, h) from the radar's origin.
// [x, y, spread along, spread across, angle, height]
const ECHO_BLOBS = [
  [-0.78, -0.22, 0.34, 0.16, 0.5, 1.0],
  [-0.46, 0.3, 0.22, 0.12, -0.4, 0.8],
  [0.36, -0.42, 0.26, 0.14, 1.1, 0.9],
  [0.52, 0.26, 0.18, 0.18, 0, 0.7],
  [-0.1, -0.6, 0.3, 0.1, -0.2, 0.75],
  [-1.15, 0.45, 0.3, 0.22, 0.9, 0.95],
  [0.15, 0.55, 0.12, 0.25, 0.3, 0.6],
];
// [x, y, rim radius, rim width, depth]
const ECHO_CRATERS = [
  [0.36, -0.42, 0.08, 0.025, 0.5],
  [-0.8, -0.2, 0.11, 0.03, 0.45],
  [-1.1, 0.5, 0.07, 0.02, 0.4],
];
const ECHO_SEA = 0.32;
const ECHO_TIER = 0.12;

function echoAt(x, y) {
  let e = 0.09 * Math.sin(x * 9.1 + 1.3) * Math.sin(y * 7.7 - 0.6) + 0.05 * Math.sin(x * 23 - y * 19 + 0.4);
  for (const [bx, by, su, sv, an, ht] of ECHO_BLOBS) {
    const dx = x - bx;
    const dy = y - by;
    const c = Math.cos(an);
    const s = Math.sin(an);
    const pu = (dx * c + dy * s) / su;
    const pv = (dy * c - dx * s) / sv;
    e += ht * Math.exp(-0.5 * (pu * pu + pv * pv));
  }
  for (const [cx, cy, rc, wc, dep] of ECHO_CRATERS) {
    const d = Math.hypot(x - cx, y - cy);
    e += dep * Math.exp(-(((d - rc) / wc) ** 2)) - dep * 0.8 * Math.exp(-((d / (rc * 0.8)) ** 2));
  }
  return e;
}

// Rings, ticks and spokes as [x, y, r, a]; echoes and open water as [x, y, angle, r, a].
function radarStatic(w, h, p) {
  return cachedArt(`radar:${w}:${h}:${p}`, () => {
    const base = Math.min(w, h);
    const ox = w * 0.62;
    const oy = h * 0.56;
    const far = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy));
    const on = (x, y) => x > -p && x < w + p && y > -p && y < h + p;
    const grid = [];
    let scale = 0;
    for (let n = 0, R = base * 0.045; R < far; n++, R *= 1.42) {
      const major = n % 3 === 2;
      if (!scale && R > base * 0.33) scale = R;
      const m = Math.ceil((TAU * R) / (p * 1.6));
      for (let i = 0; i < m; i++) {
        const a = (i / m) * TAU;
        const x = ox + Math.cos(a) * R;
        const y = oy + Math.sin(a) * R;
        if (on(x, y)) grid.push(x, y, p * (major ? 0.3 : 0.2), major ? 0.62 : 0.36);
      }
    }
    for (let s = 0; s < 12; s++) {
      const a = (s / 12) * TAU;
      for (let d = base * 0.045; d < far; d += p * 2.4) {
        const x = ox + Math.cos(a) * d;
        const y = oy + Math.sin(a) * d;
        if (on(x, y)) grid.push(x, y, p * 0.17, s % 3 === 0 ? 0.42 : 0.26);
      }
    }
    // The bearing scale: every 2 degrees, longer at 10, longest at the cardinals.
    for (let deg = 0; deg < 360; deg += 2) {
      const a = deg * RAD - Math.PI / 2;
      const len = deg % 90 === 0 ? 5 : deg % 10 === 0 ? 2.5 : 1;
      for (let j = 0; j < len; j += 0.5) {
        const d = scale + p * (0.9 + j);
        const x = ox + Math.cos(a) * d;
        const y = oy + Math.sin(a) * d;
        if (on(x, y)) grid.push(x, y, p * (deg % 90 === 0 ? 0.3 : 0.22), deg % 10 === 0 ? 0.8 : 0.5);
      }
    }
    // Echoes, sampled on rings so the sweep reads them in order.
    const land = [];
    const water = [];
    for (let ri = 0, r = p * 1.5; r < far; ri++, r += p) {
      const m = Math.floor((TAU * r) / p);
      const off = (ri & 1) * 0.5;
      for (let i = 0; i < m; i++) {
        const a = ((i + off) / m) * TAU;
        const x = ox + Math.cos(a) * r;
        const y = oy + Math.sin(a) * r;
        if (!on(x, y)) continue;
        const e = echoAt((x - ox) / base, (y - oy) / base);
        if (e < ECHO_SEA) {
          if (hash2(i, ri) < 0.16) water.push(x, y, a, p * 0.2, 0.55);
          continue;
        }
        const tier = (e - ECHO_SEA) / ECHO_TIER;
        const level = Math.min(4, Math.floor(tier));
        const contour = tier - Math.floor(tier) < 0.18;
        land.push(x, y, a, p * (0.2 + 0.075 * level) * (contour ? 1.15 : 1), contour ? 1 : 0.55 + 0.1 * level);
      }
    }
    return {
      ox,
      oy,
      far,
      grid: Float32Array.from(grid),
      land: Float32Array.from(land),
      water: Float32Array.from(water),
    };
  });
}

function drawRadar(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const p = pitchOf(w, h, 7.2, 1.6);
  const R = radarStatic(w, h, p);
  const { ox, oy, far, grid, land, water } = R;
  for (let i = 0; i < grid.length; i += 4) stip(grid[i], grid[i + 1], grid[i + 2], grid[i + 3]);
  // The sweep turns clockwise; what it passes glows, then fades like phosphor.
  const sweep = -0.95 + t * 0.32;
  for (let i = 0; i < land.length; i += 5) {
    const glow = Math.exp(-wrapAngle(sweep - land[i + 2]) / 2.1);
    stip(land[i], land[i + 1], land[i + 3] * (0.5 + 0.5 * glow), land[i + 4] * (0.18 + 0.82 * glow));
  }
  for (let i = 0; i < water.length; i += 5) {
    const since = wrapAngle(sweep - water[i + 2]);
    if (since < 0.9) stip(water[i], water[i + 1], water[i + 3], water[i + 4] * Math.exp(-since / 0.3));
  }
  const ca = Math.cos(sweep);
  const sa = Math.sin(sweep);
  const cb = Math.cos(sweep - 0.014);
  const sb = Math.sin(sweep - 0.014);
  for (let d = p * 2; d < far; d += p * 0.8) {
    stip(ox + ca * d, oy + sa * d, p * 0.34, 1);
    stip(ox + cb * d, oy + sb * d, p * 0.24, 0.45);
  }
  // Contacts, bracketed while they are fresh.
  const rnd = seeded(5);
  const base = Math.min(w, h);
  for (let i = 0; i < 6; i++) {
    const a = rnd() * TAU;
    const d = base * (0.22 + rnd() * 0.5);
    const glow = Math.exp(-wrapAngle(sweep - a) / 1.6);
    const x = ox + Math.cos(a) * d;
    const y = oy + Math.sin(a) * d;
    stip(x, y, p * 0.55 * (0.4 + 0.6 * glow), 0.4 + 0.6 * glow);
    if (glow < 0.25) continue;
    const q = p * 2.2;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) stip(x + sx * q, y + sy * q, p * 0.2, glow);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    stip(ox + Math.cos(a) * p * 0.9, oy + Math.sin(a) * p * 0.9, p * 0.2, 0.8);
  }
  stip(ox, oy, p * 0.4, 1);
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// ---- ripple: three phased emitters on a hexagonal halftone ---------------------
// v = sum of sin(k r_i - w t + phi_i) / sqrt(r_i + c), with phases a third of a
// turn apart. The distances and weights are fixed for a size, so they are kept.
const RIPPLE_SOURCES = [
  [0.16, 0.74],
  [0.84, 0.18],
  [0.9, 0.9],
];

function rippleStatic(w, h, p, hex) {
  return cachedArt(`ripple:${w}:${h}:${p}:${hex}`, () => {
    const base = Math.min(w, h);
    const k = TAU / Math.max(3.4 * p, base * 0.072);
    const src = RIPPLE_SOURCES.map(([sx, sy]) => [sx * w, sy * h]);
    const rise = hex ? p * 0.866 : p;
    const cells = [];
    for (let j = 0, y = p / 2; y < h + p; j++, y += rise) {
      for (let i = 0, x = hex && j & 1 ? p : p / 2; x < w + p; i++, x += p) {
        cells.push(x, y, hash2(i, j));
        let sum = 0;
        for (const [sx, sy] of src) {
          const r = Math.hypot(x - sx, y - sy);
          const a = 1 / Math.sqrt(r / base + 0.05);
          cells.push(k * r, a);
          sum += a;
        }
        cells.push(1.7 / sum);
      }
    }
    return { cells: Float32Array.from(cells), src, lambda: TAU / k };
  });
}

function drawRipple(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const p = pitchOf(w, h, 9, 1.6);
  const { cells, src, lambda } = rippleStatic(w, h, p, o.pattern !== 'matrix');
  const rmax = p * 0.54;
  const om = t * 0.85;
  const ph2 = (TAU / 3) - om;
  const ph3 = (2 * TAU) / 3 - om;
  for (let i = 0; i < cells.length; i += 10) {
    const v =
      (cells[i + 4] * Math.sin(cells[i + 3] - om) +
        cells[i + 6] * Math.sin(cells[i + 5] + ph2) +
        cells[i + 8] * Math.sin(cells[i + 7] + ph3)) *
      cells[i + 9];
    // Crests bloom into beads; troughs keep a thin mist.
    const crest = smoothstep(0.12, 0.9, v);
    if (crest > 0.02) stip(cells[i], cells[i + 1], rmax * crest ** 0.65, 0.5 + 0.5 * crest);
    else if (v < 0 && cells[i + 2] < 0.4) stip(cells[i], cells[i + 1], p * 0.18, 0.16 - 0.1 * v);
  }
  // The emitters: a bright core inside a ring of fine dots.
  for (const [sx, sy] of src) {
    stip(sx, sy, p * 0.6, 1);
    const R = lambda * 0.35;
    for (let m = 0; m < 12; m++) {
      const a = (m / 12) * TAU;
      stip(sx + Math.cos(a) * R, sy + Math.sin(a) * R, p * 0.2, 0.75);
    }
  }
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// ---- horizon: a perspective plain running to terraced ranges -----------------
// [height (share of h), wavelength (share of w), phase, terrace step (share of h),
//  light, pitch scale], farthest first.
const RANGES = [
  [0.27, 0.42, 0.4, 0.024, 0.4, 0.6],
  [0.2, 0.3, 2.2, 0.02, 0.56, 0.72],
  [0.14, 0.22, 4.0, 0.016, 0.76, 0.86],
  [0.085, 0.16, 5.3, 0.012, 0.95, 1],
];
const HORIZON_AT = 0.62;

// The ranges, the haze and the horizon line do not move, so they are kept as
// [x, y, r, a] for a size.
function horizonStatic(w, h, p, hex) {
  return cachedArt(`horizon:${w}:${h}:${p}:${hex}`, () => {
    const yh = h * HORIZON_AT;
    const cs = 2;
    const cols = Math.ceil(w / cs) + 3;
    const M = new Float32Array(cols * RANGES.length);
    // Low in the middle, so a valley opens behind the page's input.
    const env = (x) => 0.16 + 0.84 * smoothstep(0.05, 0.46, Math.abs(x / w - 0.5));
    let peak = 0;
    RANGES.forEach(([ht, wl, ph], k) => {
      for (let i = 0; i < cols; i++) {
        const x = i * cs;
        const m = h * ht * env(x) * Math.min(1.2, ridged((x / (w * wl)) * TAU, ph) / 1.1);
        M[k * cols + i] = m;
        peak = Math.max(peak, m);
      }
    });
    const col = (x) => clamp(Math.round(x / cs), 1, cols - 2);
    const out = [];
    for (let k = 0; k < RANGES.length; k++) {
      const [, , , step, light0, ps] = RANGES[k];
      const q = p * ps;
      const rise = hex ? q * 0.866 : q;
      const T = h * step;
      for (let j = 0, y = yh - peak; y < yh; j++, y += rise) {
        for (let x = hex && j & 1 ? q / 2 : 0; x < w + q; x += q) {
          const i = col(x);
          const hy = yh - y;
          if (hy > M[k * cols + i]) continue;
          // A nearer range in front hides this one.
          let front = false;
          for (let n = k + 1; n < RANGES.length; n++) if (hy <= M[n * cols + i]) front = true;
          if (front) continue;
          const slope = (M[k * cols + i - 1] - M[k * cols + i + 1]) / (2 * cs);
          const lit = smoothstep(-0.15, 0.15, -slope); // faces turned to a light on the left
          const rel = hy / (M[k * cols + i] || 1);
          // Terrace edges catch the light; treads between them stay finer.
          const edge = frac(hy / T) < 0.26;
          const light = light0 * (edge ? 0.55 + 0.45 * lit : 0.16 + 0.42 * lit) * (0.72 + 0.28 * rel);
          out.push(x, y, q * 0.5 * Math.sqrt(light), (0.35 + 0.65 * light) * (0.45 + 0.55 * light0));
        }
      }
    }
    // Haze: a fine stipple thickening down to the horizon.
    const hq = p * 0.6;
    for (let j = 0, y = yh - h * 0.12; y < yh; j++, y += hq * 0.866) {
      for (let i = 0, x = j & 1 ? hq / 2 : 0; x < w; i++, x += hq) {
        if (hash2(i + 101, j) < 0.35 * Math.exp(-(yh - y) / (h * 0.03))) out.push(x, y, hq * 0.25, 0.3);
      }
    }
    for (let x = 0; x < w; x += p * 0.5) out.push(x, yh, p * 0.3, 0.85);
    return Float32Array.from(out);
  });
}

function drawHorizon(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const p = pitchOf(w, h, 7, 1.5);
  const ranges = horizonStatic(w, h, p, o.pattern !== 'matrix');
  for (let i = 0; i < ranges.length; i += 4) stip(ranges[i], ranges[i + 1], ranges[i + 2], ranges[i + 3]);
  // The plain: a square grid seen from eye height 1. A row at depth z lies at
  // yh + f / z and its columns at cx + f X / z, so it runs to the vanishing
  // point; dots shrink with distance and fade into the haze.
  const yh = h * HORIZON_AT;
  const cx = w / 2;
  const f = (h - yh) * 1.6;
  const tile = 0.5;
  const drift = (t * 0.25) % tile;
  const sub = 4;
  for (let j = 0; ; j++) {
    const z = 1.6 + j * tile - drift;
    const gap = (f * tile) / (z * z);
    if (gap < 1.6) break;
    const y = yh + f / z;
    const fog = 1 - Math.exp(-z / 7);
    const r = Math.min(p * 0.5, p * 0.42 * (2.4 / z) ** 0.85);
    const a = 0.95 * (1 - 0.8 * fog);
    const half = Math.ceil(((w / 2) * z) / (f * tile)) + 1;
    for (let c = -half; c <= half; c++) {
      const X = c * tile;
      stip(cx + (f * X) / z, y, r, a);
      // Finer dots along both lines, where there is room for them.
      if (gap < p * 2) continue;
      for (let s = 1; s < sub; s++) {
        const zz = z + (tile * s) / sub;
        stip(cx + (f * X) / zz, yh + f / zz, r * 0.45, a * 0.6);
        stip(cx + (f * (X + (tile * s) / sub)) / z, y, r * 0.45, a * 0.6);
      }
    }
  }
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// ---- lissajous: the (3, 4, 5) Lissajous knot as a tube of dotted rings --------
// c(u) = (1.62 sin(3u + 0.7), sin(4u), sin(5u)), widened in x to suit the page.
// Rings follow parallel-transport frames (no flips at inflections), with the
// closing twist spread along the loop so the tube meets itself cleanly.
const KNOT_RINGS = 1400;
const KNOT_SIDES = 8;
const KNOT_TUBE = 0.075;
const KNOT_L = norm(-0.45, -0.6, 0.66); // toward the light, camera space (y down)
const KNOT_HALF = norm(KNOT_L[0], KNOT_L[1], KNOT_L[2] + 1);
let KNOT = null;
let KNOT_ZB = new Float32Array(0);

function knot() {
  if (KNOT) return KNOT;
  const N = KNOT_RINGS;
  const C = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = (i / N) * TAU;
    C[i * 3] = 1.62 * Math.sin(3 * u + 0.7);
    C[i * 3 + 1] = Math.sin(4 * u);
    C[i * 3 + 2] = Math.sin(5 * u);
  }
  const at = (i, k) => C[(((i % N) + N) % N) * 3 + k];
  const T = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const v = norm(at(i + 1, 0) - at(i - 1, 0), at(i + 1, 1) - at(i - 1, 1), at(i + 1, 2) - at(i - 1, 2));
    T.set(v, i * 3);
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const tan = (i) => [T[i * 3], T[i * 3 + 1], T[i * 3 + 2]];
  const transport = (n, tv) => {
    const d = dot(n, tv);
    return norm(n[0] - d * tv[0], n[1] - d * tv[1], n[2] - d * tv[2]);
  };
  const Ns = new Array(N);
  Ns[0] = transport([0, 0, 1], tan(0));
  for (let i = 1; i < N; i++) Ns[i] = transport(Ns[i - 1], tan(i));
  const t0 = tan(0);
  const end = transport(Ns[N - 1], t0);
  const twist = Math.atan2(dot(cross(end, Ns[0]), t0), dot(end, Ns[0]));
  const M = KNOT_SIDES;
  const P = new Float32Array(N * M * 6);
  for (let i = 0; i < N; i++) {
    const tv = tan(i);
    const phi = (twist * i) / N;
    const n0 = Ns[i];
    const b0 = cross(tv, n0);
    const n = [0, 1, 2].map((k) => Math.cos(phi) * n0[k] + Math.sin(phi) * b0[k]);
    const b = cross(tv, n);
    for (let j = 0; j < M; j++) {
      const th = (TAU * (j + (i & 1) * 0.5)) / M;
      const o = (i * M + j) * 6;
      for (let k = 0; k < 3; k++) {
        const nk = Math.cos(th) * n[k] + Math.sin(th) * b[k];
        P[o + k] = C[i * 3 + k] + KNOT_TUBE * nk;
        P[o + 3 + k] = nk;
      }
    }
  }
  KNOT = { C, P };
  return KNOT;
}

function drawLissajous(ctx, w, h, t, o, calm, a0, gain) {
  const { C, P } = knot();
  stipBegin(w, h, calm);
  const sc = Math.min(w * 0.27, h * 0.4);
  const cx = w / 2;
  const cy = h / 2;
  const yaw = 0.62 + t * 0.045;
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const cp = Math.cos(0.38);
  const sp = Math.sin(0.38);
  const cam = 4.2;
  const [Lx, Ly, Lz] = KNOT_L;
  const [Hx, Hy, Hz] = KNOT_HALF;
  // A coarse depth buffer of the tube's front surface, so a strand passing
  // behind another is hidden rather than shown through it.
  const cell = Math.max(3, 5 * sizeOf(w, h));
  const gw = Math.ceil(w / cell) + 1;
  const gh = Math.ceil(h / cell) + 1;
  if (KNOT_ZB.length < gw * gh) KNOT_ZB = new Float32Array(gw * gh);
  const zb = KNOT_ZB;
  zb.fill(-1e9, 0, gw * gh);
  for (let i = 0; i < KNOT_RINGS; i++) {
    const x = C[i * 3];
    const y = C[i * 3 + 1];
    const z = C[i * 3 + 2];
    const x1 = x * cyw + z * syw;
    const z1 = z * cyw - x * syw;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    const k = cam / (cam - z2);
    const rr = KNOT_TUBE * sc * k * 0.92;
    const gx = (cx + x1 * sc * k) / cell;
    const gy = (cy + y2 * sc * k) / cell;
    const span = rr / cell;
    const front = z2 + KNOT_TUBE;
    for (let b = Math.max(0, Math.floor(gy - span)); b <= Math.min(gh - 1, Math.ceil(gy + span)); b++) {
      for (let a = Math.max(0, Math.floor(gx - span)); a <= Math.min(gw - 1, Math.ceil(gx + span)); a++) {
        const ix = b * gw + a;
        if (zb[ix] < front) zb[ix] = front;
      }
    }
  }
  const rk = sc * 0.0085;
  for (let o6 = 0; o6 < P.length; o6 += 6) {
    const nx = P[o6 + 3];
    const ny = P[o6 + 4];
    const nz = P[o6 + 5];
    const nz1 = nz * cyw - nx * syw;
    const nzc = ny * sp + nz1 * cp;
    if (nzc < 0.02) continue; // the far side of the tube
    const nxc = nx * cyw + nz * syw;
    const nyc = ny * cp - nz1 * sp;
    const x = P[o6];
    const y = P[o6 + 1];
    const z = P[o6 + 2];
    const x1 = x * cyw + z * syw;
    const z1 = z * cyw - x * syw;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    const k = cam / (cam - z2);
    const sx = cx + x1 * sc * k;
    const sy = cy + y2 * sc * k;
    const gx = Math.floor(sx / cell);
    const gy = Math.floor(sy / cell);
    if (gx >= 0 && gy >= 0 && gx < gw && gy < gh && zb[gy * gw + gx] > z2 + KNOT_TUBE * 1.25) continue;
    const lam = Math.max(0, nxc * Lx + nyc * Ly + nzc * Lz);
    const spec = Math.max(0, nxc * Hx + nyc * Hy + nzc * Hz) ** 20;
    const light = Math.min(1, 0.12 + 0.7 * lam + 0.45 * spec);
    const depth = clamp((z2 + 1.3) / 2.6, 0, 1);
    stip(sx, sy, rk * k * (0.35 + 0.85 * light), (0.3 + 0.7 * light) * (0.45 + 0.55 * depth));
  }
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

// ---- spiral: phyllotaxis round a nautilus of logarithmic chambers -------------
// Seed i sits at angle i * 137.507764 deg and radius c * i^0.6, so seeds spread a
// little as they bloom out. Seeds of one parastichy family share i mod F; the
// phase (i * q mod F) / F, with q the inverse of the neighbouring Fibonacci
// number mod F, steps by 1/F from arm to arm, so cos(K * TAU * phase) lays K
// smooth ridges across the F arms. The 21 and 34 families wind opposite ways.
const PHYLLO_E = 0.6;
const NAUTILUS_B = Math.log(3) / TAU; // the shell grows threefold a turn
const NAUTILUS_TURNS = 3;
const NAUTILUS_SEPTA = 12;
const inverseMod = (a, m) => {
  for (let q = 1; q < m; q++) if ((a * q) % m === 1) return q;
  return 1;
};
const PARASTICHY = [
  [21, inverseMod(13, 21), 3],
  [34, inverseMod(21, 34), 5],
];

function drawSpiral(ctx, w, h, t, o, calm, a0, gain) {
  stipBegin(w, h, calm);
  const base = Math.min(w, h);
  const fx = w * 0.66;
  const fy = h * 0.6;
  const reach = Math.hypot(Math.max(fx, w - fx), Math.max(fy, h - fy)) + 8;
  const out = pitchOf(w, h, 16, 3.2); // spacing at the rim
  const spread = Math.sqrt(TAU * PHYLLO_E);
  const total = Math.min(24000, Math.ceil(((reach * spread) / out) ** 2));
  const c = reach / total ** PHYLLO_E;
  const spin = t * 0.01;
  const shell = base * 0.36;
  const a = shell / Math.exp(NAUTILUS_B * TAU * NAUTILUS_TURNS);
  const [[F1, q1, K1], [F2, q2, K2]] = PARASTICHY;
  for (let i = 1; i <= total; i++) {
    const r = c * i ** PHYLLO_E;
    const th = i * GOLDEN_ANGLE + spin;
    const x = fx + Math.cos(th) * r;
    const y = fy + Math.sin(th) * r;
    if (x < -8 || x > w + 8 || y < -8 || y > h + 8) continue;
    const gap = c * spread * i ** (PHYLLO_E - 0.5);
    let light;
    // Inside the shell: whorl number n along the log spiral r = a e^(b (th + TAU n)).
    const tw = wrapAngle(th);
    const n = r > a ? (Math.log(r / a) / NAUTILUS_B - tw) / TAU : -1;
    if (n >= 0 && n < NAUTILUS_TURNS) {
      const fw = frac(n);
      const wall = Math.min(fw, 1 - fw) * 0.667 * r; // px to the nearest coil wall
      const q = ((tw + 0.9 * fw) * NAUTILUS_SEPTA) / TAU; // septa curve with the whorl
      const fq = frac(q);
      const septum = Math.min(fq, 1 - fq) * (TAU / NAUTILUS_SEPTA) * r;
      const body = n > NAUTILUS_TURNS - 0.25; // the living chamber has no septa
      if (wall < gap * 0.7) light = 1;
      else if (!body && septum < gap * 0.55) light = 0.85;
      else light = (0.22 + 0.48 * fq) * (0.6 + (0.4 * n) / NAUTILUS_TURNS);
    } else {
      const p1 = ((i * q1) % F1) / F1;
      const p2 = ((i * q2) % F2) / F2;
      const ridge =
        (0.5 + 0.5 * Math.cos(TAU * K1 * p1 + t * 0.15)) * (0.5 + 0.5 * Math.cos(TAU * K2 * p2 - t * 0.11));
      const bloom = smoothstep(shell * 0.9, shell * 1.3, r) * (1 - 0.5 * smoothstep(reach * 0.6, reach, r));
      light = (0.1 + 0.78 * ridge ** 0.8) * (0.35 + 0.65 * bloom);
    }
    stip(x, y, gap * 0.42 * Math.sqrt(light), 0.3 + 0.7 * light);
  }
  stipFlush(ctx, a0, o.shape === 'square', gain);
}

const FIELDS = {
  topo: drawTopo,
  orbital: drawOrbital2d,
  waves: drawWaves,
  grid: drawGrid,
  constellation: drawConstellation,
  dunes: drawDunes,
  helix: drawHelix,
  moire: drawMoire,
  prism: drawPrism,
  radar: drawRadar,
  ripple: drawRipple,
  horizon: drawHorizon,
  lissajous: drawLissajous,
  spiral: drawSpiral,
};

// Draws one frame of a style onto a canvas, sized for the screen it is on.
export function renderArt(canvas, style, opts = {}) {
  const [ctx, w, h] = fitCanvas(canvas);
  if (!w || !h || style === 'none') return;
  const draw = FIELDS[style];
  if (style !== 'mark' && !draw) return;
  ctx.save();
  const ink = parseHex(opts.ink) || readInkVar();
  ctx.fillStyle = ink;
  const a0 = clamp(opts.alpha ?? 1, 0, 1);
  ctx.globalAlpha = a0;
  if (draw) {
    // A light ink on a dark ground reads brighter than the same alpha of a dark
    // ink on a light one, so the layered styles draw it a little fainter.
    const n = parseInt(ink.slice(1), 16);
    const lum = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    ctx.beginPath();
    draw(ctx, w, h, opts.t || 0, opts, opts.calm ? calmer(w, h) : ONE, a0, lum > 0.5 ? 0.88 : 1);
    ctx.fill();
  } else {
    drawDotArt(ctx, w / 2, h / 2, Math.min(w, h) * 0.48, {
      pattern: opts.pattern || 'honeycomb',
      shape: opts.shape || 'round',
      n: (opts.density ?? 9) * 3 - 2,
      lights: [KEY_LIGHT],
      amb: 0.5,
    });
  }
  ctx.restore();
}

export const renderMark = (canvas, opts = {}) => renderArt(canvas, 'mark', opts);
export const renderOrbital = (canvas, opts = {}) => renderArt(canvas, 'orbital', opts);

// Runs a style on a canvas and returns stop(). With motion 'still', reduced
// motion or 'none', it draws one frame and runs no animation frame at all; it
// draws again only on a resize or a light/dark change. In motion it draws at
// about 25 fps and pauses while the tab is hidden or the canvas is off screen.
// 'mark' in motion is the hero: its light follows the pointer.
// A new ink or ground set by the page (not the system) needs stop() and a new
// startLoop(), since nothing here watches the page's own style.
export function startLoop(canvas, style, opts = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const t0 = performance.now();
  let ink = readInkVar();
  let hero = null;

  const moving = () => opts.motion === 'gentle' && !reduce.matches && style !== 'none';
  const at = (t) => renderArt(canvas, style, { ...opts, ink, t });
  const now = () => (moving() ? (performance.now() - t0) / 1000 : 0);
  const loop = ticker(canvas, FIELD_FRAME_MS, () => at(now()));
  const run = () => {
    loop.stop();
    if (hero) {
      hero.destroy();
      hero = null;
    }
    if (!moving()) {
      at(0);
    } else if (style === 'mark') {
      hero = mountDotArtHero(canvas, {
        pattern: opts.pattern,
        shape: opts.shape,
        density: opts.density,
        mode: 'idle',
        trackPointer: opts.trackPointer !== false,
      });
    } else {
      at(now());
      loop.start();
    }
  };
  // The hero handles its own resize and theme changes.
  const onResize = () => {
    if (!hero) at(now());
  };
  const onDark = () => {
    ink = readInkVar();
    if (!hero) at(now());
  };

  reduce.addEventListener('change', run);
  dark.addEventListener('change', onDark);
  addEventListener('resize', onResize);
  run();

  return function stop() {
    loop.stop();
    if (hero) {
      hero.destroy();
      hero = null;
    }
    reduce.removeEventListener('change', run);
    dark.removeEventListener('change', onDark);
    removeEventListener('resize', onResize);
  };
}

// Runs a style on a canvas and returns a controller: setStyle(style),
// setMotion('gentle' | 'still'), update(opts) and destroy(). An unknown style
// draws nothing. Other options pass to startLoop as they are.
export function mount(canvas, initial = {}) {
  let opts = { style: 'mark', motion: 'gentle', ...initial };
  let stop = () => {};
  const run = () => {
    stop();
    const { style, ...rest } = opts;
    stop = startLoop(canvas, ART_STYLES.includes(style) ? style : 'none', rest);
  };
  run();
  return {
    setStyle(style) {
      opts = { ...opts, style };
      run();
    },
    setMotion(motion) {
      opts = { ...opts, motion };
      run();
    },
    update(patch) {
      opts = { ...opts, ...patch };
      run();
    },
    destroy() {
      stop();
      stop = () => {};
    },
  };
}

// The same functions for a classic script, which cannot import.
window.AssDotArt = Object.freeze({
  TAU,
  HEIGHT,
  CLEFT,
  IDLE_FRAME_MS,
  KEY_LIGHT,
  ART_STYLES,
  ART_CATALOG,
  STYLES: ART_CATALOG,
  ART_BACKDROP,
  mount,
  norm,
  parseHex,
  grid,
  layout,
  fitCanvas,
  drawDotArt,
  drawPatternSwatch,
  mountDotArtHero,
  mountDotArtScene,
  renderArt,
  renderMark,
  renderOrbital,
  startLoop,
});
