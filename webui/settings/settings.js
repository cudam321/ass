// ass://settings — Settings.
//
// Registered messages on this page: ass.getTheme, ass.setTheme, ass.resetTheme,
// ass.getSettings, ass.setSettings, ass.stopAllAgents, ass.getAgentAuditLog,
// ass.importBrowser, ass.getInstalledBrowsers, ass.exportBundle,
// ass.clearBrowsingData, ass.toggleSidebar, ass.openCommandBar,
// ass.getStartPrefs.
// Listeners: 'ass-settings-changed', 'ass-theme-changed'.
//
// Each control carries its setting's name in data-key. A change sends a patch
// with that one key, and the page is drawn again from the snapshot the browser
// returns, so what is shown is what was stored.

const live = typeof chrome !== 'undefined' && typeof chrome.send === 'function';
const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const send = (method, ...args) => assTheme.sendWithPromise(method, ...args);

if (!live) {
  const tone = new URLSearchParams(location.search).get('tone');
  if (tone === 'light' || tone === 'dark') assTheme.apply({ ...assTheme.DEFAULT, tone });
}

const frame = document.querySelector('.sh-frame');
if (frame && assTheme.isModal) {
  frame.setAttribute('role', 'dialog');
  frame.setAttribute('aria-modal', 'true');
  frame.setAttribute('aria-labelledby', 'title');
}

// The browser's own defaults (BuildSettingsSnapshot), used only for a preview
// opened without the browser behind it.
const PREVIEW = {
  startup_behavior: 'restore',
  copy_clean_url: true,
  copy_markdown: true,
  reader_font: 'serif',
  reader_auto_clean: false,
  download_drag_autoclear: true,
  tab_layout: 'sidebar',
  compact_hover: false,
  sidebar_width: 260,
  sidebar_side: 'left',
  swipe_sensitivity: 0.72,
  art_style: 'mark',
  art_motion: 'gentle',
  auto_archive: '24h',
  split_edge_drag: true,
  duplicate_shield: true,
  shield_level: 'standard',
  strip_tracking_params: true,
  private_strict_shield: true,
  strict_pq_mode: false,
  strict_pq_allowlist: [],
  pq_cnsa2_enabled: false,
  secure_dns_mode: 'automatic',
  secure_dns_templates: '',
  ech_enabled: true,
  sleep_policy: 'balanced',
  ram_inspector: false,
  agent_enabled: false,
  agent_scope: 'this_tab',
  connections: [],
  audit_log: [],
  sync_server_url: '',
  sync_device_name: 'macbook-pro',
  sync_last_revision: 0,
  sync_last_tls: '',
  sync_paired: false,
  sync_kdf: 'argon2id',
  search_engine: 'google',
  shortcut_sidebar: true,
  shortcut_command_bar: true,
  peek_enabled: true,
};

// The same templates the address field uses.
const ENGINES = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  kagi: 'https://kagi.com/search?q=',
  startpage: 'https://www.startpage.com/do/search?q=',
  brave: 'https://search.brave.com/search?q=',
};

const SCOPE_NOTES = {
  this_tab: 'Each agent works in one tab of its own, after you approve it.',
  localhost: 'Agents open only 127.0.0.1 and localhost addresses, in up to 8 tabs of their own.',
  full_session: 'Agents open any web address, in up to 8 tabs of their own.',
};

const DOH_NOTES = {
  automatic: 'Encrypts your website lookups automatically whenever your Wi-Fi or provider supports it.',
  secure: 'Always routes website lookups privately through the provider you choose above.',
  off: 'Uses your Mac’s default network lookup. Your Wi-Fi or ISP can see which sites you visit.',
};

const INFO_TIPS = {
  strip_links: {
    body: 'Strips hidden tracking codes from links when you open or copy them so advertisers can’t follow where you clicked from.',
    tech: 'Under the hood: removes utm_*, fbclid, gclid, and similar parameters',
    href: 'https://assbrowser.com/docs/privacy#clean-links',
  },
  strict_pq: {
    body: 'Attackers can record encrypted web traffic today and unlock it with future quantum computers. Turning this on stops before any data leaves your Mac on older sites—without making your browser stand out.',
    tech: 'Under the hood: post-handshake check (X25519MLKEM768 / ML-KEM-1024)',
    href: 'https://assbrowser.com/docs/security#quantum-safe-browsing',
  },
  cnsa2: {
    body: 'Asks websites for heavier government-grade quantum encryption whenever they support it, and falls back smoothly on normal sites.',
    tech: 'Under the hood: CNSA 2.0 profile (ML-KEM-1024 + AES-256-GCM)',
    href: 'https://assbrowser.com/docs/security#maximum-encryption',
  },
  doh: {
    body: 'Hides which websites you visit from public Wi-Fi and your internet provider by encrypting both address lookups and site names during connection setup.',
    tech: 'Under the hood: DNS-over-HTTPS (DoH) + Encrypted Client Hello (ECH)',
    href: 'https://assbrowser.com/docs/privacy#private-dns',
  },
  sync_pair: {
    body: 'In-person link creates a one-time code to paste on a nearby Mac. Remote link lets you pair safely over chat or email using a short shared PIN.',
    tech: 'Under the hood: 256-bit local URI + SAS · remote ML-KEM-1024 + ML-DSA-87',
    href: 'https://assbrowser.com/docs/sync#linking-devices',
  },
  sync_crypto: {
    body: 'Your sync password unlocks a random key on your Mac using a memory-hard lock that resists guessing, and sync traffic uses quantum-safe encryption.',
    tech: 'Under the hood: Vault v2 · Argon2id (64 MiB) + ChaCha20-Poly1305 + PQ TLS',
    href: 'https://assbrowser.com/docs/sync#encryption',
  },
  agent_sock: {
    body: 'Lets local AI tools on this Mac ask for permission to help in your tabs. Nothing is exposed to your Wi-Fi or the internet, and every connection asks you first.',
    tech: 'Under the hood: local Unix socket agent.sock (mode 0600, user-only)',
    href: 'https://assbrowser.com/docs/agents',
  },
  updates: {
    body: 'Every update must pass two completely different quantum-safe locks before installing, so even a future math breakthrough can’t sneak in a fake update or older vulnerable build.',
    tech: 'Under the hood: dual required ML-DSA-87 + SLH-DSA-SHAKE-256f signatures',
    href: 'https://assbrowser.com/docs/security#updates',
  },
  mtc: {
    body: 'Website ID cards (certificates) will transition to quantum-safe Merkle Tree Certificates starting in 2027. Ass already includes the engine support so you’re ready as sites roll it out.',
    tech: 'Under the hood: Chrome Root Store (compiled in) · kVerifyMTCs ready',
    href: 'https://assbrowser.com/docs/security#quantum-certificates',
  },
};

// The Theme page's names for the start page artworks (ART_CATALOG in
// webui/dot-art.js, which this page does not load).
const ART_NAMES = {
  mark: 'ass Mark',
  topo: 'Topo',
  orbital: 'Orbital',
  waves: 'Waves',
  grid: 'Grid',
  constellation: 'Constellation',
  dunes: 'Dunes',
  helix: 'Helix',
  moire: 'Moiré',
  prism: 'Prism',
  radar: 'Radar',
  ripple: 'Ripple',
  horizon: 'Horizon',
  lissajous: 'Lissajous',
  spiral: 'Spiral',
  aurora: 'Aurora',
  caustics: 'Caustics',
  eclipse: 'Eclipse',
  pendulum: 'Pendulum',
  vortex: 'Vortex',
  flock: 'Flock',
  quasicrystal: 'Quasicrystal',
  rings: 'Rings',
  turing: 'Turing',
  rain: 'Rain',
  'custom-image': 'Your picture, as dots',
  'custom-photo': 'Your picture',
  none: 'Minimal',
};

let snap = null;

// ---- Status chip --------------------------------------------------------
const status = $('status');
let statusTimer = 0;
function setStatus(state, text) {
  clearTimeout(statusTimer);
  status.dataset.state = state;
  status.textContent = text;
  status.title = text;
}
const saved = (text = 'Saved locally') => setStatus('saved', text);

// ---- Closing ----------------------------------------------------------------
// ass.closeSelf closes this tab; the browser sends no reply to it.
function closeSelf() {
  if (live) chrome.send('ass.closeSelf', []);
}
for (const b of $$('[data-close]')) b.addEventListener('click', closeSelf);
// Cross-links to Theme and AI Agents swap the sheet through the browser
// (it opens or focuses that page); the href stays for the bridge-less preview.
for (const a of $$('[data-open-page]')) {
  a.addEventListener('click', (e) => {
    if (!live) return;
    e.preventDefault();
    chrome.send('ass.start.openPage', [{ page: a.dataset.openPage }]);
  });
}
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
  e.preventDefault();
  closeSelf();
});
const failed = (what, reason) => setStatus('error', what + ': ' + String(reason));

// ---- Sections -------------------------------------------------------------
const tabs = $$('.sh-tab');
const panes = new Map(tabs.map((t) => [t.dataset.pane, $('pane-' + t.dataset.pane)]));

function select(id, { focus = false, hash = true } = {}) {
  if (typeof closeInfoPop === 'function') closeInfoPop();
  if (!panes.has(id)) id = 'general';
  for (const t of tabs) {
    const on = t.dataset.pane === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  for (const [key, pane] of panes) pane.hidden = key !== id;
  const pane = panes.get(id);
  $('title').textContent = pane.dataset.title;
  $('sub').textContent = pane.dataset.sub;
  $('sub').title = pane.dataset.sub;
  $('body').scrollTop = 0;
  if (hash && location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  if (id === 'import') loadBrowsers();
}

for (const t of tabs) t.addEventListener('click', () => select(t.dataset.pane));
$('tabs').addEventListener('keydown', (e) => {
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  let j = -1;
  if (e.key === 'ArrowDown') j = (i + 1) % tabs.length;
  else if (e.key === 'ArrowUp') j = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = tabs.length - 1;
  if (j < 0) return;
  e.preventDefault();
  select(tabs[j].dataset.pane, { focus: true });
});
addEventListener('hashchange', () => select(location.hash.slice(1), { hash: false }));

const formatRangeOut = (key, value) => (
  key === 'swipe_sensitivity'
    ? Math.round(Number(value) * 100) + '%'
    : value + ' px'
);

// ---- Drawing from the snapshot --------------------------------------------
function render() {
  if (!snap) return;
  for (const sw of $$('.switch[data-key]')) {
    sw.setAttribute('aria-checked', String(snap[sw.dataset.key] === true));
  }
  for (const seg of $$('.sh-seg[data-key]')) {
    for (const b of seg.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === snap[seg.dataset.key]));
    }
  }
  for (const range of $$('input[type="range"][data-key]')) {
    if (document.activeElement !== range) range.value = String(snap[range.dataset.key]);
    const out = document.querySelector(`[data-out="${range.dataset.key}"]`);
    if (out) out.textContent = formatRangeOut(range.dataset.key, range.value);
  }
  for (const input of $$('input.sh-input[data-key]')) {
    if (document.activeElement !== input) {
      input.value = String(snap[input.dataset.key] ?? '');
      input.removeAttribute('aria-invalid');
    }
  }

  $('engine-preview').textContent =
    (ENGINES[snap.search_engine] || ENGINES.google) + 'ass+browser';
  // A picture of the user's own does not move, so it has no motion to name.
  $('art-badge').textContent =
    (ART_NAMES[snap.art_style] || ART_NAMES.mark) +
    (snap.art_style === 'custom-image' || snap.art_style === 'custom-photo'
      ? ''
      : ' · ' + (snap.art_motion === 'still' ? 'Still' : 'Gentle'));
  $('scope-note').textContent = SCOPE_NOTES[snap.agent_scope] || '';

  // Strict PQ per-site allowlist.
  const allow = Array.isArray(snap.strict_pq_allowlist) ? snap.strict_pq_allowlist : [];
  const allowWrap = $('pq-allow-wrap');
  const allowList = $('pq-allow-list');
  allowWrap.hidden = allow.length === 0;
  allowList.replaceChildren(...allow.map((host) => {
    const chip = document.createElement('span');
    chip.className = 'pq-chip';
    chip.setAttribute('role', 'listitem');
    const name = document.createElement('span');
    name.className = 'pq-chip-host';
    name.textContent = host;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'pq-chip-rm';
    rm.setAttribute('aria-label', 'Remove ' + host);
    rm.title = 'Remove ' + host;
    rm.textContent = '×';
    rm.addEventListener('click', () => {
      if (!live) {
        snap = { ...snap, strict_pq_allowlist: allow.filter((h) => h !== host) };
        render();
        setStatus('preview', 'Preview only · not saved');
        return;
      }
      setStatus('saving', 'Saving…');
      send('ass.setSettings', { strict_pq_allowlist_remove: host }).then(
        (next) => { snap = next; render(); saved(); },
        (reason) => failed('Not saved', reason),
      );
    });
    chip.append(name, rm);
    return chip;
  }));

  // Secure DNS (DoH & ECH).
  const dnsMode = snap.secure_dns_mode || 'automatic';
  $('doh-custom-wrap').hidden = dnsMode !== 'secure';
  $('doh-note').textContent = DOH_NOTES[dnsMode] || DOH_NOTES.automatic;
  const tpl = String(snap.secure_dns_templates || '').trim();
  for (const btn of $$('#doh-presets [data-doh]')) {
    btn.classList.toggle('solid', btn.dataset.doh === tpl);
  }

  const conns = Array.isArray(snap.connections) ? snap.connections : [];
  const approved = conns.filter((c) => c.approved).length;
  const waiting = conns.filter((c) => c.pending_approval).length;
  let summary;
  if (!snap.agent_enabled) summary = 'Agents are off. No agent can connect.';
  else if (!conns.length) summary = 'No agent is connected.';
  else {
    summary = approved + ' connected';
    if (waiting) summary += ' · ' + waiting + ' waiting for your approval';
  }
  $('clients-summary').textContent = summary;
  $('stop-all').disabled = !live || conns.length === 0;

  // Sync status line (non-secret metadata).
  const syncStatus = $('sync-status');
  if (syncStatus) {
    const rev = Number(snap.sync_last_revision) || 0;
    const tls = String(snap.sync_last_tls || '').trim();
    if (rev > 0) {
      syncStatus.textContent = tls ? `Rev ${rev} · ${tls}` : `Synced · Rev ${rev}`;
    } else if (snap.sync_paired) {
      syncStatus.textContent = 'Device paired (256-bit vault key ready)';
    } else {
      syncStatus.textContent = 'Not synced yet';
    }
  }

  // Dual PQ Update & Trust Feed + MTC status (manual-only, 0 startup requests).
  const feedEl = $('updater-feed');
  if (feedEl && snap.updater_feed_url) {
    try {
      feedEl.textContent = new URL(snap.updater_feed_url).host;
    } catch {
      feedEl.textContent = String(snap.updater_feed_url);
    }
  }
  const mtcEl = $('updater-mtc');
  if (mtcEl && snap.updater_mtc) {
    const crs = Number(snap.updater_mtc.crsVersion) || 0;
    const anchors = Number(snap.updater_mtc.anchorCount) || 0;
    if (snap.updater_mtc.enabled && anchors > 0) {
      mtcEl.textContent = `Active · ${anchors} quantum roots`;
    } else {
      mtcEl.textContent = crs > 0 ? `Ready (trust store v${crs}) · waiting for 2027 web rollout` : 'Ready · waiting for 2027 web rollout';
    }
  }
  const updStatus = $('updater-status');
  if (updStatus && !updStatus.dataset.liveMessage) {
    const epoch = Number(snap.updater_last_epoch) || 0;
    const ver = String(snap.updater_last_app_version || '').trim();
    if (epoch > 0) {
      const parts = [`Up to date · check #${epoch}`];
      if (ver) parts.push(`v${ver}`);
      parts.push('Double-locked');
      updStatus.textContent = parts.join(' · ');
    } else {
      updStatus.textContent = 'Not checked yet.';
    }
  }
}

// ---- Saving one setting ---------------------------------------------------
function save(key, value) {
  if (!snap) return Promise.resolve();
  const before = snap[key];
  snap = { ...snap, [key]: value };
  render();
  if (!live) {
    setStatus('preview', 'Preview only · not saved');
    return Promise.resolve();
  }
  setStatus('saving', 'Saving…');
  return send('ass.setSettings', { [key]: value }).then(
    (next) => {
      snap = next;
      render();
      if (next[key] !== value) {
        failed('Not saved', 'the browser kept ' + JSON.stringify(next[key]));
      } else {
        saved();
      }
    },
    (reason) => {
      snap = { ...snap, [key]: before };
      render();
      failed('Not saved', reason);
    },
  );
}

for (const sw of $$('.switch[data-key]')) {
  sw.addEventListener('click', () => {
    if (snap) save(sw.dataset.key, snap[sw.dataset.key] !== true);
  });
}
for (const seg of $$('.sh-seg[data-key]')) {
  for (const b of seg.querySelectorAll('button')) {
    b.addEventListener('click', () => save(seg.dataset.key, b.dataset.value));
  }
}
for (const range of $$('input[type="range"][data-key]')) {
  const out = document.querySelector(`[data-out="${range.dataset.key}"]`);
  range.addEventListener('input', () => {
    if (out) out.textContent = formatRangeOut(range.dataset.key, range.value);
  });
  range.addEventListener('change', () => save(range.dataset.key, Number(range.value)));
}

// Sync server: https://, or http:// on loopback; empty turns sync off.
function syncUrlProblem(v) {
  if (!v) return null;
  let u;
  try {
    u = new URL(v);
  } catch {
    return 'Enter a full address, like https://sync.example.com';
  }
  if (u.protocol === 'https:' && u.hostname) return null;
  if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
    return null;
  }
  return 'Use https://, or http:// on 127.0.0.1 or localhost';
}

const syncUrl = $('sync-url');
syncUrl.addEventListener('change', () => {
  const v = syncUrl.value.trim();
  const problem = syncUrlProblem(v);
  if (problem) {
    syncUrl.setAttribute('aria-invalid', 'true');
    failed('Not saved', problem);
    return;
  }
  syncUrl.removeAttribute('aria-invalid');
  // The browser stores its canonical form of the address; show that.
  if (!snap) return;
  const before = snap.sync_server_url;
  if (!live) {
    snap = { ...snap, sync_server_url: v };
    setStatus('preview', 'Preview only · not saved');
    return;
  }
  setStatus('saving', 'Saving…');
  send('ass.setSettings', { sync_server_url: v }).then(
    (next) => {
      snap = next;
      syncUrl.value = next.sync_server_url;
      render();
      saved();
    },
    (reason) => {
      snap = { ...snap, sync_server_url: before };
      syncUrl.setAttribute('aria-invalid', 'true');
      failed('Not saved', reason);
    },
  );
});

const deviceName = $('device-name');
deviceName.addEventListener('change', () => {
  const v = deviceName.value.trim();
  if (!v || v.length > 64) {
    deviceName.setAttribute('aria-invalid', 'true');
    failed('Not saved', 'a device name has 1 to 64 characters');
    return;
  }
  deviceName.removeAttribute('aria-invalid');
  save('sync_device_name', v).then(() => {
    if (snap) deviceName.value = snap.sync_device_name;
  });
});
for (const input of [syncUrl, deviceName]) {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    else if (e.key === 'Escape' && snap) {
      e.preventDefault();
      input.value = String(snap[input.dataset.key] ?? '');
      input.removeAttribute('aria-invalid');
      input.blur();
    }
  });
}

// ---- Strict PQ allowlist & Secure DNS (DoH) -------------------------------
$('pq-allow-clear').addEventListener('click', () => {
  if (!snap) return;
  if (!live) {
    snap = { ...snap, strict_pq_allowlist: [] };
    render();
    setStatus('preview', 'Preview only · not saved');
    return;
  }
  setStatus('saving', 'Saving…');
  send('ass.setSettings', { strict_pq_allowlist_clear: true }).then(
    (next) => { snap = next; render(); saved(); },
    (reason) => failed('Not saved', reason),
  );
});

const dohTemplates = $('doh-templates');
function saveDohTemplates(v) {
  const trimmed = v.trim();
  if (!trimmed && snap && snap.secure_dns_mode === 'secure') {
    dohTemplates.setAttribute('aria-invalid', 'true');
    failed('Not saved', 'Enter a DoH URL or switch Secure DNS to Automatic');
    return;
  }
  if (trimmed) {
    let u;
    try {
      u = new URL(trimmed.split(/\s+/)[0]);
    } catch {
      dohTemplates.setAttribute('aria-invalid', 'true');
      failed('Not saved', 'Enter a full https:// DoH template URL');
      return;
    }
    if (u.protocol !== 'https:' || !u.hostname) {
      dohTemplates.setAttribute('aria-invalid', 'true');
      failed('Not saved', 'DoH provider URL must start with https://');
      return;
    }
  }
  dohTemplates.removeAttribute('aria-invalid');
  if (!snap) return;
  if (!live) {
    snap = { ...snap, secure_dns_templates: trimmed };
    render();
    setStatus('preview', 'Preview only · not saved');
    return;
  }
  setStatus('saving', 'Saving…');
  send('ass.setSettings', { secure_dns_templates: trimmed }).then(
    (next) => { snap = next; dohTemplates.value = next.secure_dns_templates; render(); saved(); },
    (reason) => { dohTemplates.setAttribute('aria-invalid', 'true'); failed('Not saved', reason); },
  );
}
dohTemplates.addEventListener('change', () => saveDohTemplates(dohTemplates.value));
dohTemplates.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') dohTemplates.blur();
  else if (e.key === 'Escape' && snap) {
    e.preventDefault();
    dohTemplates.value = String(snap.secure_dns_templates ?? '');
    dohTemplates.removeAttribute('aria-invalid');
    dohTemplates.blur();
  }
});
for (const btn of $$('#doh-presets [data-doh]')) {
  btn.addEventListener('click', () => {
    const url = btn.dataset.doh;
    dohTemplates.value = url;
    if (!snap) return;
    if (!live) {
      snap = { ...snap, secure_dns_mode: 'secure', secure_dns_templates: url };
      render();
      setStatus('preview', 'Preview only · not saved');
      return;
    }
    setStatus('saving', 'Saving…');
    send('ass.setSettings', { secure_dns_mode: 'secure', secure_dns_templates: url }).then(
      (next) => { snap = next; render(); saved(); },
      (reason) => failed('Not saved', reason),
    );
  });
}

// ---- Vault v2 Sync & Device Pairing ----------------------------------------
const syncNowBtn = $('sync-now-btn');
const syncStatusEl = $('sync-status');
const pairOutBox = $('pair-output');
const pairOutTitle = $('pair-output-title');
const pairSasEl = $('pair-sas');
const pairOutVal = $('pair-output-val');
const pairOutNote = $('pair-output-note');
const pairResEl = $('pair-result');

syncNowBtn.addEventListener('click', () => {
  if (!live) {
    syncStatusEl.textContent = 'Preview · Rev 1 · TLS 1.3 · X25519MLKEM768';
    return;
  }
  const passphrase = $('sync-passphrase').value;
  const bearer_token = $('sync-token').value.trim();
  syncNowBtn.disabled = true;
  syncStatusEl.textContent = 'Syncing over PQ TLS…';
  send('ass.sync.now', { passphrase, bearer_token }).then(
    (res) => {
      syncNowBtn.disabled = false;
      $('sync-passphrase').value = '';
      snap = {
        ...snap,
        sync_last_revision: res.revision || 0,
        sync_last_tls: res.tls || '',
        sync_paired: true,
      };
      render();
      saved(`Synced rev ${res.revision}`);
    },
    (reason) => {
      syncNowBtn.disabled = false;
      syncStatusEl.textContent = String(reason);
      failed('Sync failed', reason);
    },
  );
});

$('pair-local-btn').addEventListener('click', () => {
  if (!live) {
    pairOutBox.hidden = false;
    pairOutTitle.textContent = 'Local 256-bit pairing URI';
    pairSasEl.textContent = 'SAS 482910';
    pairOutVal.value = 'ass-pair://v1?s=preview&k=preview&t=preview&c=482910';
    pairOutNote.textContent = 'Matches 6-digit SAS code on the receiving device.';
    return;
  }
  const bearer_token = $('sync-token').value.trim();
  send('ass.sync.createLocalPair', { bearer_token }).then(
    (res) => {
      pairOutBox.hidden = false;
      pairOutTitle.textContent = 'Local 256-bit pairing URI';
      pairSasEl.textContent = res.sas_code ? 'SAS ' + res.sas_code : '';
      pairOutVal.value = res.uri || '';
      pairOutNote.textContent = 'Transfer locally. Confirm the 6-digit SAS code matches on the other device.';
    },
    (reason) => {
      pairResEl.textContent = String(reason);
      failed('Pairing failed', reason);
    },
  );
});

$('pair-pq-start-btn').addEventListener('click', () => {
  if (!live) {
    pairOutBox.hidden = false;
    pairOutTitle.textContent = 'Remote PQ pairing request (ML-KEM-1024 + ML-DSA-87)';
    pairSasEl.textContent = 'SAS 731042';
    pairOutVal.value = 'preview-mlkem1024-mldsa87-request';
    pairOutNote.textContent = 'Send to your existing device with a shared 6+ character PIN.';
    return;
  }
  send('ass.sync.pqPairStart', {}).then(
    (res) => {
      pairOutBox.hidden = false;
      pairOutTitle.textContent = 'Remote PQ request (' + (res.alg || 'ML-KEM-1024 + ML-DSA-87') + ')';
      pairSasEl.textContent = res.sas_code ? 'SAS ' + res.sas_code : '';
      pairOutVal.value = res.request_b64 || '';
      pairOutNote.textContent = 'Send to your existing device and confirm SAS code matches.';
    },
    (reason) => {
      pairResEl.textContent = String(reason);
      failed('PQ pairing failed', reason);
    },
  );
});

$('pair-copy-btn').addEventListener('click', () => {
  if (!pairOutVal.value) return;
  navigator.clipboard.writeText(pairOutVal.value).then(
    () => saved('Pairing code copied'),
    () => {},
  );
});

$('pair-import-btn').addEventListener('click', () => {
  const uri = $('pair-import-input').value.trim();
  if (!uri) return;
  if (!live) {
    pairResEl.textContent = 'Preview · paired (SAS verified)';
    return;
  }
  send('ass.sync.importLocalPair', { uri }).then(
    (res) => {
      $('pair-import-input').value = '';
      if (res.settings) snap = res.settings;
      render();
      pairResEl.textContent = `Paired to ${res.server_url} · SAS ${res.sas_code}`;
      saved('Device paired');
    },
    (reason) => {
      pairResEl.textContent = String(reason);
      failed('Pairing failed', reason);
    },
  );
});

// ---- Appearance -------------------------------------------------------------
const wireTheme = (t) => ({
  colors: t.colors ? { ink: t.colors.ink, ground: t.colors.ground } : null,
  pattern: t.pattern,
  shape: t.shape,
  density: t.density,
  radius: t.radius,
});
let savedTheme = wireTheme(assTheme.current);
let settingsColorStudio = null;
let pickerSyncing = false;

function syncColorStudio(t) {
  if (!settingsColorStudio || pickerSyncing) return;
  pickerSyncing = true;
  try {
    settingsColorStudio.setValue(
      t.colors ? { mode: 'custom', ink: t.colors.ink, ground: t.colors.ground } : { mode: 'system' },
    );
  } finally {
    pickerSyncing = false;
  }
}

function renderTheme(opts = {}) {
  const t = assTheme.current;
  if (opts.syncPicker !== false) syncColorStudio(t);
  $('pair-note').textContent = t.colors
    ? t.colors.ink + ' on ' + t.colors.ground + ' · ' +
    (Math.floor(assTheme.ratio(t.colors.ink, t.colors.ground) * 10) / 10).toFixed(1) + ' : 1'
    : 'Black and white, following the system';
  const radius = $('radius');
  if (document.activeElement !== radius) radius.value = String(t.radius);
  $('radius-out').textContent = radius.value + ' px';
  renderBuildPill();
  drawMark();
}

// Rail pill: the tone the page is drawn in. The browser is named ass on every
// label; the engine's major version shows only under Advanced, as a number.
// The user agent carries only the major version (the rest reads 0.0.0).
const major = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1];
function renderBuildPill() {
  const tone = document.documentElement.dataset.polarity ||
    document.documentElement.dataset.tone ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  $('build-pill').textContent = (tone === 'dark' ? 'Dark' : 'Light') + ' theme';
}

const adoptTheme = (t) => {
  if (!assTheme.apply(t)) return;
  savedTheme = wireTheme(assTheme.current);
  renderTheme();
};

function commitTheme(next) {
  assTheme.apply({ ...next, muted: undefined });
  renderTheme();
  if (!live) {
    savedTheme = next;
    setStatus('preview', 'Preview only · not saved');
    return;
  }
  setStatus('saving', 'Saving…');
  send('ass.setTheme', next).then(
    (result) => {
      adoptTheme(result);
      saved();
    },
    (reason) => {
      assTheme.apply({ ...savedTheme, muted: undefined });
      renderTheme();
      failed('Theme not saved', reason);
    },
  );
}

const studioHost = $('settings-color-studio');
if (studioHost && window.assColorPicker) {
  const t0 = assTheme.current;
  settingsColorStudio = window.assColorPicker.mount(studioHost, {
    compact: true,
    allowInherit: false,
    value: t0.colors ? { mode: 'custom', ink: t0.colors.ink, ground: t0.colors.ground } : { mode: 'system' },
    onPreview: (v) => {
      if (pickerSyncing) return;
      const colors = v && v.ink && v.ground ? { ink: v.ink, ground: v.ground } : null;
      assTheme.apply({ ...wireTheme(assTheme.current), colors, muted: undefined });
      renderTheme({ syncPicker: false });
    },
    onChange: (v) => {
      if (pickerSyncing) return;
      const colors = v && v.ink && v.ground ? { ink: v.ink, ground: v.ground } : null;
      commitTheme({ ...wireTheme(assTheme.current), colors });
    },
  });
}
$('radius').addEventListener('input', () => {
  const r = Number($('radius').value);
  assTheme.apply({ ...wireTheme(assTheme.current), radius: r, muted: undefined });
  $('radius-out').textContent = r + ' px';
});
$('radius').addEventListener('change', () => {
  commitTheme({ ...wireTheme(assTheme.current), radius: Number($('radius').value) });
});

// The small filled mark in the rail (docs/DESIGN.md: under 80 px it is filled).
function drawMark() {
  const canvas = $('mark');
  const dpr = Math.min(devicePixelRatio || 1, 3);
  const w = canvas.clientWidth || 28;
  const h = canvas.clientHeight || 24;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim();
  const scale = Math.min(w, h) * 0.5;
  const cx = w / 2;
  const cy = h / 2;
  const H = 2 / 1.18;
  const lobeH = 0.4 * H;
  const bowlB = H - lobeH;
  const pt = 2.4;
  const pb = 2.5;
  const depth = 0.21;
  const ratio = (1 - (1 - depth / 0.4) ** pt) ** (1 / pt);
  const c = ratio / (1 + ratio);
  const a = 1 - c;
  const y0 = lobeH - H / 2;
  const pw = (v, p) => Math.sign(v) * Math.abs(v) ** (2 / p);
  const steps = 48;
  ctx.beginPath();
  let started = false;
  const add = (x, y) => {
    const sx = cx + x * scale;
    const sy = cy - y * scale;
    if (started) ctx.lineTo(sx, sy);
    else {
      ctx.moveTo(sx, sy);
      started = true;
    }
  };
  for (let i = 0; i < steps; i++) {
    const u = (i / steps) * Math.PI;
    add(pw(Math.cos(u), pb), y0 + bowlB * pw(Math.sin(u), pb));
  }
  const end = Math.acos(-((c / a) ** (pt / 2)));
  const lobe = [];
  for (let i = 0; i <= steps; i++) {
    const u = (i / steps) * end;
    lobe.push([c + a * pw(Math.cos(u), pt), y0 - lobeH * pw(Math.sin(u), pt)]);
  }
  for (const [lx, ly] of lobe) add(-lx, ly);
  for (let i = steps - 1; i > 0; i--) add(lobe[i][0], lobe[i][1]);
  ctx.closePath();
  ctx.fillStyle = ink;
  ctx.fill();
}

// ---- Clear browsing data --------------------------------------------------
const KINDS = { cache: 'cached files', cookies: 'cookies and site data', history: 'history' };
const chosen = () =>
  Object.fromEntries($$('[data-clear]').map((c) => [c.dataset.clear, c.checked]));

function closeConfirm() {
  $('clear-confirm').hidden = true;
  $('clear-idle').hidden = false;
}

$('clear-ask').addEventListener('click', () => {
  const pick = chosen();
  const names = Object.keys(pick).filter((k) => pick[k]).map((k) => KINDS[k]);
  if (!names.length) {
    $('clear-result').textContent = 'Choose at least one kind of data.';
    return;
  }
  $('clear-result').textContent = '';
  $('clear-question').textContent =
    'Clear ' + names.join(', ') + ' from all time? This cannot be undone.';
  $('clear-idle').hidden = true;
  $('clear-confirm').hidden = false;
  $('clear-cancel').focus();
});
$('clear-cancel').addEventListener('click', () => {
  closeConfirm();
  $('clear-ask').focus();
});
$('clear-confirm').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    closeConfirm();
    $('clear-ask').focus();
  }
});
$('clear-go').addEventListener('click', () => {
  const go = $('clear-go');
  if (!live) {
    closeConfirm();
    $('clear-result').textContent = 'Preview only. Nothing was cleared.';
    return;
  }
  go.disabled = true;
  $('clear-cancel').disabled = true;
  go.textContent = 'Clearing…';
  send('ass.clearBrowsingData', chosen()).then(
    () => {
      $('clear-result').textContent = 'Cleared at ' + new Date().toLocaleTimeString() + '.';
    },
    (reason) => {
      $('clear-result').textContent = 'Not cleared: ' + String(reason);
    },
  ).finally(() => {
    go.disabled = false;
    $('clear-cancel').disabled = false;
    go.textContent = 'Clear';
    closeConfirm();
    $('clear-ask').focus();
  });
});

// ---- AI Agents --------------------------------------------------------------
$('stop-all').addEventListener('click', () => {
  setStatus('saving', 'Stopping agents…');
  send('ass.stopAllAgents').then(
    (next) => {
      snap = next;
      render();
      saved('All agents stopped');
    },
    (reason) => failed('Not stopped', reason),
  );
});

// ---- Import & Handover ------------------------------------------------------
const pills = $$('.sh-import-btn');
let source = null;
let browsersLoaded = false;
let installedCount = null;

function renderPills() {
  for (const p of pills) p.setAttribute('aria-pressed', String(p.dataset.source === source));
  const pill = pills.find((p) => p.dataset.source === source);
  $('import-go').disabled = !pill;
  $('import-hint').textContent = pill
    ? 'Imports from ' + pill.querySelector('.pill-name').textContent + ' on this Mac.'
    : installedCount === null
      ? 'Could not check which browsers are on this Mac.'
      : installedCount
        ? 'Choose a source browser above.'
        : 'No other browser found on this Mac.';
}

function loadBrowsers() {
  if (browsersLoaded) return;
  browsersLoaded = true;
  const show = (found) => {
    installedCount = found ? 0 : null;
    for (const p of pills) {
      const known = found && typeof found[p.dataset.source] === 'boolean';
      const installed = known && found[p.dataset.source];
      if (installed) installedCount += 1;
      p.dataset.installed = String(installed);
      p.disabled = !installed;
      const name = p.querySelector('.pill-name').textContent;
      p.title = name + ': ' + (known ? installed ? 'installed' : 'not installed' : 'unknown');
    }
    if (source && !pills.find((p) => p.dataset.source === source && !p.disabled)) source = null;
    renderPills();
  };
  if (!live) {
    show(null);
    return;
  }
  send('ass.getInstalledBrowsers').then(show, () => show(null));
}

for (const p of pills) {
  p.addEventListener('click', () => {
    source = source === p.dataset.source ? null : p.dataset.source;
    renderPills();
  });
}

function runImport(from, button) {
  const result = $('import-result');
  if (!live) {
    result.textContent = 'Preview only. Nothing was imported.';
    return;
  }
  button.disabled = true;
  result.textContent = 'Working…';
  send('ass.importBrowser', { source: from }).then(
    (res) => {
      result.textContent = res && res.message ? res.message : 'The browser accepted the request.';
    },
    (reason) => {
      result.textContent = 'Not imported: ' + String(reason);
    },
  ).finally(() => {
    button.disabled = from !== 'ass_bundle' && !source;
  });
}

$('import-go').addEventListener('click', () => {
  if (source) runImport(source, $('import-go'));
});
$('bundle-import').addEventListener('click', () => runImport('ass_bundle', $('bundle-import')));
$('bundle-export').addEventListener('click', () => {
  const result = $('import-result');
  if (!live) {
    result.textContent = 'Preview only. Nothing was exported.';
    return;
  }
  const button = $('bundle-export');
  button.disabled = true;
  result.textContent = 'Working…';
  send('ass.exportBundle').then(
    (res) => {
      result.textContent = res && res.message ? res.message : 'The browser accepted the request.';
    },
    (reason) => {
      result.textContent = 'Not exported: ' + String(reason);
    },
  ).finally(() => {
    button.disabled = false;
  });
});

// ---- Build & Dual PQ Updater ----------------------------------------------
$('build-info').textContent = major ? 'ass · web engine ' + major : 'ass';

// ---- Consumer info tooltips (`?` buttons) ---------------------------------
const infoPop = $('info-pop');
const infoPopBody = $('info-pop-body');
const infoPopTech = $('info-pop-tech');
const infoPopLink = $('info-pop-link');
let activeInfoBtn = null;

function closeInfoPop() {
  if (!infoPop) return;
  if (activeInfoBtn) {
    activeInfoBtn.setAttribute('aria-expanded', 'false');
    activeInfoBtn = null;
  }
  infoPop.dataset.open = 'false';
  infoPop.dataset.instant = 'false';
  infoPop.inert = true;
  infoPop.setAttribute('aria-hidden', 'true');
}

function openInfoPop(btn) {
  if (!infoPop || !btn) return;
  const key = btn.dataset.info;
  const spec = INFO_TIPS[key];
  if (!spec) return;
  const wasOpen = infoPop.dataset.open === 'true';
  if (activeInfoBtn === btn && wasOpen) {
    closeInfoPop();
    return;
  }
  if (activeInfoBtn) activeInfoBtn.setAttribute('aria-expanded', 'false');
  activeInfoBtn = btn;
  btn.setAttribute('aria-expanded', 'true');
  infoPopBody.textContent = spec.body;
  infoPopTech.textContent = spec.tech;
  infoPopLink.href = spec.href;

  infoPop.dataset.instant = wasOpen ? 'true' : 'false';
  const r = btn.getBoundingClientRect();
  const popW = Math.min(296, window.innerWidth - 24);
  const left = Math.max(12, Math.min(r.left, window.innerWidth - popW - 12));
  const below = r.bottom + 8;
  const top = below + 150 > window.innerHeight ? Math.max(12, r.top - 148) : below;
  infoPop.style.left = `${Math.round(left)}px`;
  infoPop.style.top = `${Math.round(top)}px`;
  infoPop.inert = false;
  infoPop.setAttribute('aria-hidden', 'false');
  infoPop.dataset.open = 'true';
}

for (const btn of $$('.info-btn')) {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openInfoPop(btn);
  });
}
document.addEventListener('click', (e) => {
  if (!activeInfoBtn) return;
  if (infoPop.contains(e.target) || activeInfoBtn.contains(e.target)) return;
  closeInfoPop();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && activeInfoBtn) {
    e.stopPropagation();
    const prev = activeInfoBtn;
    closeInfoPop();
    prev.focus({ preventScroll: true });
  }
});
const shBody = document.querySelector('.sh-body');
if (shBody) shBody.addEventListener('scroll', closeInfoPop, { passive: true });

const updaterCheckBtn = $('updater-check');
if (updaterCheckBtn) {
  updaterCheckBtn.addEventListener('click', () => {
    const out = $('updater-status');
    if (!live) {
      out.dataset.liveMessage = '1';
      out.textContent = 'Preview only · no network request sent.';
      return;
    }
    updaterCheckBtn.disabled = true;
    updaterCheckBtn.setAttribute('aria-busy', 'true');
    out.dataset.liveMessage = '1';
    out.textContent = 'Checking dual PQ feed (ML-DSA-87 + SLH-DSA-SHAKE-256f)…';
    send('ass.updater.check').then(
      (res) => {
        if (res && res.settings) {
          snap = res.settings;
        }
        if (res && res.ok) {
          out.textContent = res.message || `Verified epoch ${res.epoch}`;
        } else {
          out.textContent = (res && res.message) ? res.message : 'Update verification failed.';
        }
        render();
      },
      (reason) => {
        out.textContent = 'Update check failed: ' + String(reason);
      },
    ).finally(() => {
      updaterCheckBtn.disabled = false;
      updaterCheckBtn.removeAttribute('aria-busy');
    });
  });
}

// ---- Start ----------------------------------------------------------------
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', renderTheme);
assTheme.addWebUIListener('ass-theme-changed', adoptTheme);
assTheme.addWebUIListener('ass-settings-changed', (next) => {
  snap = next;
  render();
});

// The artwork is chosen on the Theme page; its name here is read again when
// this tab comes back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !live || !snap) return;
  send('ass.getStartPrefs').then(
    (p) => {
      if (!snap || !p) return;
      snap = { ...snap, art_style: p.art_style, art_motion: p.art_motion };
      render();
    },
    () => { },
  );
});

select(location.hash.slice(1), { hash: false });
renderTheme();

if (live) {
  setStatus('saving', 'Loading…');
  send('ass.getSettings').then(
    (s) => {
      snap = s;
      if (s.theme) adoptTheme(s.theme);
      render();
      saved();
    },
    (reason) => failed('Could not load settings', reason),
  );
} else {
  snap = { ...PREVIEW };
  render();
  setStatus('preview', 'Preview only');
}
