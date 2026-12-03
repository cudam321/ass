// ass://agents — AI Agents.
//
// Registered messages on this page: ass.getTheme, ass.openCommandBar,
// ass.getSettings, ass.setSettings (only agent_enabled and agent_scope apply
// here), ass.stopAllAgents, ass.getAgentAuditLog. Listeners:
// 'ass-settings-changed' (agent switch, scope, connections, approvals) and
// 'ass-theme-changed'. ass.closeSelf closes this tab (no reply).

import { mountDotArtHero } from '../dot-art.js';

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
  frame.setAttribute('aria-labelledby', 'ag-title');
}

const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
};

const SCOPES = {
  this_tab: {
    label: 'One tab',
    note: 'Each agent works in one tab of its own, after you approve it.',
  },
  localhost: {
    label: 'Local sites only',
    note: 'Agents open only 127.0.0.1 and localhost addresses, in up to 8 tabs of their own.',
  },
  full_session: {
    label: 'Any website',
    note: 'Agents open any web address, in up to 8 tabs of their own.',
  },
};

const BRIDGE = '/path/to/ass_mcp';
const JSON_CONFIG = `{
  "mcpServers": {
    "ass": {
      "command": "${BRIDGE}",
      "args": []
    }
  }
}`;
const CLIENTS = {
  mcp: { where: 'Add to your MCP client config', code: JSON_CONFIG },
  cursor: { where: 'Add to ~/.cursor/mcp.json', code: JSON_CONFIG },
  gemini: { where: 'Add to ~/.gemini/settings.json', code: JSON_CONFIG },
  codex: {
    where: 'Add to ~/.codex/config.toml',
    code: `[mcp_servers.ass]\ncommand = "${BRIDGE}"\nargs = []`,
  },
  antigravity: { where: "Add to Antigravity's MCP server config", code: JSON_CONFIG },
};

let snap = null;
let log = [];

// ---- Status chip (shown only while saving or after a failure) -------------
const status = $('status');
let statusTimer = 0;
function setStatus(state, text) {
  clearTimeout(statusTimer);
  status.hidden = false;
  status.dataset.state = state;
  status.textContent = text;
  status.title = text;
  if (state === 'saved') statusTimer = setTimeout(() => (status.hidden = true), 1800);
}
const failed = (what, reason) => setStatus('error', what + ': ' + String(reason));

// ---- Closing ----------------------------------------------------------------
function closeSelf() {
  if (live) chrome.send('ass.closeSelf', []);
}
for (const b of $$('[data-close]')) b.addEventListener('click', closeSelf);
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
  e.preventDefault();
  closeSelf();
});

// ---- Canonical 96px dotted mark (11 across, honeycomb, round) ---------------
const connections = () => (snap && Array.isArray(snap.connections) ? snap.connections : []);

function presence() {
  if (!snap || !snap.agent_enabled) return 'off';
  return connections().some((c) => c.approved) ? 'connected' : 'listening';
}

const osDark = matchMedia('(prefers-color-scheme: dark)');
const readInk = () =>
  getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() ||
  (osDark.matches ? '#ffffff' : '#0a0a0a');

let heroMode = presence() === 'connected' ? 'agent' : 'idle';
const hero = mountDotArtHero($('orbital'), {
  fixedDots: 11,
  pattern: 'honeycomb',
  shape: 'round',
  ink: readInk(),
  mode: heroMode,
  trackPointer: false,
});

function syncHeroInk() {
  const ink = readInk();
  if (typeof hero.setInk === 'function') hero.setInk(ink);
  else hero.update({ ink });
}

osDark.addEventListener('change', syncHeroInk);

// ---- Drawing from the snapshot ----------------------------------------------
function render() {
  if (!snap) return;
  const state = presence();
  const conns = connections();
  const approved = conns.filter((c) => c.approved).length;
  const waiting = conns.filter((c) => c.pending_approval).length;

  $('master').setAttribute('aria-checked', String(snap.agent_enabled === true));
  $('stop-all').disabled = !live || conns.length === 0;

  const pill = $('socket-pill');
  pill.dataset.state = state;
  $('socket-label').textContent = state === 'off' ? 'Socket off' : '0600 · Active';

  const readout = $('readout');
  readout.dataset.state = state;
  readout.textContent =
    state === 'off' ? 'Off' : state === 'listening' ? 'Listening' : 'Working';
  const nextMode = state === 'connected' ? 'agent' : 'idle';
  if (nextMode !== heroMode) {
    heroMode = nextMode;
    hero.update({ mode: heroMode });
  }

  const first = conns.find((c) => c.approved);
  $('session-title').textContent = first
    ? 'Active session · ' + (first.client_name || 'Unnamed client')
    : waiting ? 'Waiting for your approval' : 'No active session';
  $('session-sub').textContent = first
    ? (first.peer_program || 'Unknown program') +
      (first.peer_pid ? ' · process ' + first.peer_pid : '') +
      (approved > 1 ? ' · ' + (approved - 1) + ' more connected' : '')
    : waiting ? waiting + ' waiting. Approve or deny it in the sidebar.'
      : snap.agent_enabled ? 'Listening on agent.sock. No agent is connected.'
        : 'Agents are off. No agent can connect.';

  const scope = SCOPES[snap.agent_scope] || SCOPES.this_tab;
  $('scope-readout').textContent = scope.label;
  $('scope-note').textContent = scope.note;
  for (const b of $('scope').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.value === snap.agent_scope));
  }

  $('clients-readout').textContent = conns.length
    ? approved + ' approved' + (waiting ? ' · ' + waiting + ' waiting' : '')
    : 'None';

  renderClients(conns);
  if (Array.isArray(snap.audit_log)) {
    log = snap.audit_log;
    renderLog();
  }
}

function renderClients(conns) {
  const body = $('clients-body');
  const rows = conns.map((c) => {
    const tr = el('tr');
    const name = el('td', '', c.client_name || 'Unnamed client');
    if (c.client_name) name.title = c.client_name;
    const prog = el('td', '', c.peer_program || '—');
    if (c.peer_program) prog.title = c.peer_program;
    tr.append(
      name,
      prog,
      el('td', 'num', c.peer_pid ? String(c.peer_pid) : '—'),
      el('td', '', c.approved ? 'Approved' : c.pending_approval ? 'Waiting for you' : 'Not approved'),
    );
    return tr;
  });
  body.replaceChildren(...rows);
  $('clients-empty').hidden = rows.length > 0;
  $('clients-empty').textContent = snap.agent_enabled
    ? 'No client is connected.'
    : 'Agents are off. Turn on 0600 Opt-in to let a client connect.';
}

function formatTime(raw) {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function renderLog() {
  const q = $('filter').value.trim().toLowerCase();
  const entries = q
    ? log.filter((e) =>
      ['time', 'agent_id', 'tool', 'tab', 'address', 'outcome']
        .some((k) => String(e[k] ?? '').toLowerCase().includes(q)))
    : log;
  const rows = entries.map((e) => {
    const tr = el('tr');
    const truncated = e.outcome === 'truncated';
    if (truncated) tr.className = 'truncated';
    const time = el('td', 'num', formatTime(e.time));
    if (e.time) time.title = e.time;
    const addr = el('td', 'addr', e.address || '—');
    if (e.address) addr.title = e.address;
    const outcomeCell = el('td');
    const outcome = el('span', 'outcome', e.outcome || 'ok');
    outcome.dataset.ok = String(!e.outcome || e.outcome === 'ok');
    outcomeCell.append(outcome);
    const tool = el('td', '', e.tool || '—');
    if (e.tool) tool.title = e.tool;
    tr.append(
      time,
      el('td', 'num', e.agent_id ? String(e.agent_id) : '—'),
      tool,
      el('td', 'num', e.tab ? String(e.tab) : '—'),
      addr,
      outcomeCell,
    );
    return tr;
  });
  $('log-body').replaceChildren(...rows);
  $('log-empty').hidden = rows.length > 0;
  $('log-empty').textContent = log.length
    ? 'No entry matches the filter.'
    : 'Nothing yet. Each call an agent makes is written here.';
  $('log-count').textContent = log.length
    ? (q ? rows.length + ' of ' : '') + log.length + (log.length === 1 ? ' entry' : ' entries') +
      ', newest first. The log keeps the latest 100.'
    : '';
}

// ---- Saving -------------------------------------------------------------------
function save(key, value) {
  if (!snap) return;
  const before = snap[key];
  snap = { ...snap, [key]: value };
  render();
  if (!live) {
    setStatus('preview', 'Preview only · not saved');
    return;
  }
  setStatus('saving', 'Saving…');
  send('ass.setSettings', { [key]: value }).then(
    (next) => {
      snap = next;
      render();
      if (next[key] !== value) failed('Not saved', 'the browser kept the old value');
      else setStatus('saved', 'Saved');
    },
    (reason) => {
      snap = { ...snap, [key]: before };
      render();
      failed('Not saved', reason);
    },
  );
}

$('master').addEventListener('click', () => {
  if (snap) save('agent_enabled', snap.agent_enabled !== true);
});
for (const b of $('scope').querySelectorAll('button')) {
  b.addEventListener('click', () => save('agent_scope', b.dataset.value));
}
$('stop-all').addEventListener('click', () => {
  setStatus('saving', 'Stopping…');
  send('ass.stopAllAgents').then(
    (next) => {
      snap = next;
      render();
      setStatus('saved', 'All agents stopped');
    },
    (reason) => failed('Not stopped', reason),
  );
});

// ---- Tabs -----------------------------------------------------------------------
const tabs = $$('.ag-tab-btn');
const panes = new Map(tabs.map((t) => [t.dataset.pane, $('pane-' + t.dataset.pane)]));

function select(id, { focus = false, hash = true } = {}) {
  if (!panes.has(id)) id = 'overview';
  for (const t of tabs) {
    const on = t.dataset.pane === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  for (const [key, pane] of panes) pane.hidden = key !== id;
  $('scroll').scrollTop = 0;
  if (hash && location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  if (id === 'activity') refreshLog();
}
for (const t of tabs) t.addEventListener('click', () => select(t.dataset.pane));
$('tabs').addEventListener('keydown', (e) => {
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  let j = -1;
  if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
  else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = tabs.length - 1;
  if (j < 0) return;
  e.preventDefault();
  select(tabs[j].dataset.pane, { focus: true });
});
addEventListener('hashchange', () => select(location.hash.slice(1), { hash: false }));

// ---- Connect: client snippets and copying -----------------------------------------
const clientButtons = $$('#clients button');
function showClient(id) {
  const c = CLIENTS[id] || CLIENTS.mcp;
  for (const b of clientButtons) b.setAttribute('aria-pressed', String(b.dataset.client === id));
  $('client-where').textContent = c.where;
  $('code-client').textContent = c.code;
  $('copy-note').textContent = '';
}
for (const b of clientButtons) b.addEventListener('click', () => showClient(b.dataset.client));

function selectText(node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

for (const b of $$('[data-copy]')) {
  b.addEventListener('click', () => {
    const source = $(b.dataset.copy);
    const note = $('copy-note');
    const fallback = () => {
      selectText(source);
      note.textContent = 'Could not reach the clipboard. The text is selected: press ⌘C.';
    };
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      fallback();
      return;
    }
    navigator.clipboard.writeText(source.textContent).then(() => {
      note.textContent = 'Copied to the clipboard.';
      const label = b.textContent;
      b.textContent = 'Copied';
      setTimeout(() => (b.textContent = label), 1400);
    }, fallback);
  });
}

// ---- Activity log ---------------------------------------------------------------
function refreshLog() {
  if (!live) return;
  send('ass.getAgentAuditLog').then(
    (entries) => {
      log = Array.isArray(entries) ? entries : [];
      renderLog();
    },
    (reason) => failed('Log not read', reason),
  );
}
$('filter').addEventListener('input', renderLog);
$('to-activity').addEventListener('click', () => select('activity', { focus: true }));
$('refresh').addEventListener('click', refreshLog);

// ---- Start ------------------------------------------------------------------------
const adoptTheme = (t) => {
  if (assTheme.apply(t)) syncHeroInk();
};
assTheme.addWebUIListener('ass-theme-changed', adoptTheme);
assTheme.addWebUIListener('ass-settings-changed', (next) => {
  snap = next;
  render();
});

showClient('mcp');
select(location.hash.slice(1), { hash: false });

if (live) {
  send('ass.getTheme').then(adoptTheme, () => {});
  send('ass.getSettings').then(
    (s) => {
      snap = s;
      render();
    },
    (reason) => failed('Could not load', reason),
  );
} else {
  snap = { agent_enabled: false, agent_scope: 'this_tab', connections: [], audit_log: [] };
  render();
  setStatus('preview', 'Preview only');
}
