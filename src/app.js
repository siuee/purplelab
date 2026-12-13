/* PURPLELAB UI. Vanilla JS, no dependencies, no network. All untrusted text is rendered with textContent. */
{
'use strict';
const PL = globalThis.PL;
const KEY = 'purplelab.workspace.v1';
const MAX_RUNS = 5;
const MAX_IMPORTS = 5;
const W = 180, H = 74;
const clone = o => JSON.parse(JSON.stringify(o));
const $ = (s, r = document) => r.querySelector(s);
const nowISO = () => new Date().toISOString();
const uid = p => p + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
const fmtPct = x => x === null ? 'N/A' : (x * 100).toFixed(1).replace(/\.0$/, '') + '%';
const TRUTH = { T: '✓ true', F: '✗ false', U: '? unknown' };
const vclock = ms => { const s = Math.floor(ms / 1000); return 'T+' + String(Math.floor(s / 3600)).padStart(2, '0') + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const vtime = iso => iso ? iso.slice(11, 19) : '';

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const opt = (value, text, sel) => h('option', { value, selected: sel }, text);
function fill(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false)); return el; }

// ---------- toasts and modal ----------
function toast(msg, kind) {
  const d = h('div', { class: kind || '' }, msg), box = $('#toast');
  box.append(d);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => d.remove(), kind === 'e' ? 7000 : 3500);
}
function confirmBox(title, body, okText, danger) {
  return new Promise(res => {
    const m = $('#modal'), prev = document.activeElement;
    const close = v => { m.classList.remove('on'); m.onkeydown = null; fill(m); if (prev && prev.focus) prev.focus(); res(v); };
    const cancel = h('button', { onclick: () => close(false) }, 'Cancel');
    const ok = h('button', { class: danger ? 'warn' : 'pri', onclick: () => close(true) }, okText || 'OK');
    fill(m, h('div', { class: 'box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'mt' }, h('h2', { id: 'mt' }, title), h('p', { class: 'mut' }, body), h('div', { class: 'row', style: 'justify-content:flex-end' }, cancel, ok)));
    m.classList.add('on');
    m.onkeydown = e => { if (e.key === 'Escape') close(false); if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === ok ? cancel : ok).focus(); } };
    cancel.focus();
  });
}

// ---------- persistence ----------
const store = { ok: true, msg: '', at: null };
function freshWorkspace() {
  const sc = PL.beginnerScenario(), d = PL.starterRuleDraft();
  return { schema: PL.SCHEMA, schemaVersion: PL.SCHEMA_VERSION, createdAt: nowISO(), scenarios: [sc],
    rules: [{ id: 'rule-starter', enabled: true, draft: clone(d), versions: [{ version: 1, savedAt: nowISO(), rule: clone(d) }] }],
    runs: [], cases: [], evaluations: [], academy: { lessons: {} }, settings: { reducedMotion: 'system', speed: 20, savedViews: [] }, progress: {}, activeScenarioId: sc.id };
}
function loadWorkspace() {
  let text = null;
  try { text = localStorage.getItem(KEY); } catch (e) { store.ok = false; store.msg = 'Browser storage is blocked here. Work is kept only until you close the page: export a backup in Settings.'; return freshWorkspace(); }
  if (!text) return freshWorkspace();
  const r = PL.parseWorkspace(text);
  if (!r.ok) { setTimeout(() => toast('Saved workspace could not be read, so the demo was loaded instead: ' + r.errors[0], 'e'), 300); return freshWorkspace(); }
  for (const run of r.ws.runs) if (run.status === 'playing') run.status = 'paused';
  if (r.migratedFrom) setTimeout(() => toast('Your saved workspace was upgraded from format v' + r.migratedFrom + ' to v' + PL.SCHEMA_VERSION + '. Nothing was removed.'), 300);
  return r.ws;
}
let saveTimer = null;
let deskSaving = Promise.resolve(true);
function deskSave() {
  const text = JSON.stringify(ws);
  deskSaving = deskSaving.then(() => DESK.save(text)).then(r => {
    if (r && r.ok) { store.ok = true; store.at = new Date(); store.msg = ''; } else { store.ok = false; store.msg = 'Not saved: ' + ((r && r.errors && r.errors[0]) || 'the database refused the write.'); }
    renderSave(); return store.ok;
  }, e => { store.ok = false; store.msg = 'Not saved: ' + String(e && e.message || e).slice(0, 120); renderSave(); return false; });
  return deskSaving;
}
// Saves at once and reports whether it worked (used for all-or-nothing steps such as imports).
async function saveNow() { if (DESK) { clearTimeout(saveTimer); return deskSave(); } save(true); return store.ok; }
function save(now) {
  clearTimeout(saveTimer);
  if (DESK) { if (now) deskSave(); else saveTimer = setTimeout(deskSave, 350); return; }
  const go = () => {
    try { localStorage.setItem(KEY, JSON.stringify(ws)); store.ok = true; store.at = new Date(); store.msg = ''; }
    catch (e) { store.ok = false; store.msg = /quota/i.test(String(e && e.name) + e) ? 'Not saved: browser storage is full. Delete old runs or export a backup in Settings.' : 'Not saved: browser storage is blocked here. Export a backup in Settings.'; }
    renderSave();
  };
  if (now) go(); else saveTimer = setTimeout(go, 350);
}
function renderMode() {
  const b = $('#modeBadge'); if (!b) return;
  const imp = ws.runs.filter(r => r.kind === 'import');
  const real = imp.some(r => r.source.provenance === 'authorized_import');
  b.textContent = real ? 'SIMULATION + AUTHORIZED IMPORT · provenance on every record' : imp.length ? 'SIMULATION + FIXTURE REPLAY · no real data' : 'SIMULATION MODE · synthetic data only';
  b.classList.toggle('imp', real);
  b.title = real ? 'This workspace holds log data you imported and confirmed you may use. Every imported record is marked "authorized import". Nothing is collected live and nothing goes over the network.'
    : 'All data is generated in this app or replayed from bundled synthetic fixtures. Nothing runs on your computer and nothing goes over the network.';
}
function renderSave() {
  renderMode();
  const el = $('#save');
  el.classList.toggle('bad', !store.ok);
  el.textContent = store.ok ? (store.at ? (DESK ? 'Saved to the local database at ' : 'Saved in this browser at ') + store.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : (DESK ? 'Local database on this computer' : 'Local workspace (this browser only)')) : store.msg;
  el.title = el.textContent;
}

const DESK = window.PLDesktop || null; // present only in the desktop app (narrow, validated API)
let ws = DESK ? freshWorkspace() : loadWorkspace();
const ui = {
  page: 'home', sel: null, connectFrom: null, zoom: 1, valid: null, inspector: true,
  tel: { runId: null, q: '', eid: '', host: '', node: '', frozen: null, labels: false, selEvent: null },
  det: { ruleId: ws.rules[0] ? ws.rules[0].id : null, dataset: 'fx-train', target: 'draft', result: null, filter: 'all', open: null, cmpA: '', cmpB: '', cmp: null },
  al: { run: '', disp: '', sel: null },
  att: { q: '', tactic: '', sel: 'T1082' },
  cs: { sel: null, node: null },
  cov: { sel: 'T1082' },
};
const undo = { past: [], future: [] };
let live = null; // { runner, run }
const FIX = PL.fixtures();
let dl = null;

const cur = () => ws.scenarios.find(s => s.id === ws.activeScenarioId) || ws.scenarios[0];
const progress = k => { if (!ws.progress[k]) { ws.progress[k] = nowISO(); save(); } };
function applyMotion() {
  const m = ws.settings.reducedMotion;
  const sys = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.toggle('rm', m === 'on' || (m === 'system' && sys));
}

// ---------- navigation ----------
const PAGES = [
  { id: 'home', ic: 'H', t: 'Home' },
  { id: 'studio', ic: 'S', t: 'Scenario Studio' },
  { id: 'telemetry', ic: 'T', t: 'Telemetry Explorer' },
  { id: 'detection', ic: 'D', t: 'Detection Studio' },
  { id: 'alerts', ic: 'A', t: 'Alerts' },
  { id: 'cases', ic: 'C', t: 'SOC cases' },
  { id: 'coverage', ic: 'V', t: 'Coverage' },
  { id: 'attack', ic: 'M', t: 'ATT&CK subset' },
  { id: 'academy', ic: 'L', t: 'Academy' },
  { id: 'reports', ic: 'R', t: 'Reports' },
  { id: 'lab', ic: 'I', t: 'Lab and import' },
  { id: 'workspace', ic: 'W', t: 'Settings & backup' },
];
const LATER = [];
function renderNav() {
  fill($('#nav'), PAGES.map(p => h('button', { 'aria-current': ui.page === p.id ? 'page' : null, onclick: () => go(p.id), title: p.t },
    h('span', { class: 'ic', 'aria-hidden': 'true' }, p.ic), h('span', { class: 'tx' }, p.t))),
    LATER.length ? h('hr') : null,
    LATER.map(([t, m]) => h('button', { disabled: true, title: t + ' is planned for milestone ' + m + ' and not built yet.' },
      h('span', { class: 'ic', 'aria-hidden': 'true' }, '·'), h('span', { class: 'tx' }, t, h('small', null, 'Not built yet · planned ' + m)))));
}
function go(id) { location.hash = id; }
function focusHeading() { const h1 = document.querySelector('#p-' + ui.page + ' h1'); if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); } }
function route() {
  const id = (location.hash || '#home').slice(1);
  ui.page = PAGES.some(p => p.id === id) ? id : 'home';
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === 'p-' + ui.page));
  renderNav();
  if (ui.page !== 'academy') stopNarration();
  render();
  if (ui.page === 'studio') progress('visitedStudio');
  focusHeading();
}
function render() {
  ({ home: renderHome, studio: renderStudio, telemetry: renderTelemetry, detection: renderDetection, alerts: renderAlerts, cases: renderCases, coverage: renderCoverage, attack: renderAttack, academy: renderAcademy, reports: renderReports, lab: renderLab, workspace: renderWorkspace })[ui.page]();
}

// ---------- home ----------
function journey() {
  const runs = ws.runs, rules = ws.rules;
  return [
    ['Open the beginner scenario in Scenario Studio', !!ws.progress.visitedStudio, 'studio'],
    ['Add a card by dragging it from the palette, or with its Add button', !!ws.progress.addedCard, 'studio'],
    ['Validate the scenario', !!ws.progress.validated, 'studio'],
    ['Run it and let it finish (or step through it)', runs.some(r => r.status === 'done'), 'studio'],
    ['Inspect an event and its process lineage', !!ws.progress.inspectedEvent, 'telemetry'],
    ['Improve the starter rule and save a new version', rules.some(r => r.versions.length > 1) || rules.some(r => r.id !== 'rule-starter' && r.versions.length), 'detection'],
    ['Test a rule against the labeled training fixture', !!ws.progress.tested, 'detection'],
    ['Triage an alert with a disposition and a note', runs.some(r => r.alerts.some(a => a.disposition !== 'new' && a.notes.trim())), 'alerts'],
    ['Open a case for an alert and write a hypothesis', ws.cases.some(c => c.alertRefs.length && c.hypothesis.trim()), 'cases'],
    ['Review the coverage matrix for a technique', !!ws.progress.viewedCoverage, 'coverage'],
  ];
}
function renderHome() {
  const j = journey(), done = j.filter(x => x[1]).length;
  const alerts = ws.runs.reduce((n, r) => n + r.alerts.length, 0), triaged = ws.runs.reduce((n, r) => n + r.alerts.filter(a => a.disposition !== 'new').length, 0);
  fill($('#p-home'),
    h('div', { class: 'hero' },
      h('div', null,
        h('h1', null, 'Build a scenario, watch its telemetry, write the rule that catches it.'),
        h('p', { class: 'mut' }, 'PURPLELAB is a detection-engineering workbench that runs entirely in this page. You assemble a fictional scenario from cards, a seeded simulator turns it into Sysmon-like records, and you build and test detection rules with forms. Nothing here runs commands, touches your computer or makes network requests.'),
        h('div', { class: 'banner' }, 'Simulation mode. Every event is synthetic and labeled as such. A detection here is a teaching result, not evidence of real-world coverage.'),
        h('div', { class: 'stats' },
          [[ws.scenarios.length, 'scenarios'], [ws.runs.length, 'saved runs'], [ws.rules.length, 'rules'], [triaged + ' / ' + alerts, 'alerts triaged']].map(([n, t]) => h('div', { class: 'stat' }, h('b', null, n), h('span', { class: 'mut small' }, t)))),
        h('div', { class: 'row', style: 'margin-top:14px' },
          h('button', { class: 'pri', onclick: () => { ws.activeScenarioId = (ws.scenarios.find(s => s.id === 'sc-beginner') || ws.scenarios[0]).id; go('studio'); } }, 'Start the guided exercise'),
          h('button', { onclick: () => go(j.find(x => !x[1]) ? j.find(x => !x[1])[2] : 'detection') }, 'Resume where I left off'),
          h('button', { onclick: () => go('academy') }, 'Open the Academy'),
          h('button', { class: 'warn', onclick: resetDemo }, 'Reset demo'))),
      h('div', { class: 'pane' },
        h('h2', null, 'Beginner journey · ' + done + ' of ' + j.length + ' done'),
        h('p', { class: 'mut small' }, 'Steps are checked from what is actually in your workspace, not from button clicks alone.'),
        h('ol', { class: 'steps' }, j.map(([t, ok, pg], i) => h('li', null,
          h('span', { class: 'st ' + (ok ? 'done' : 'todo') }, ok ? '✓ Done' : 'Step ' + (i + 1)),
          h('span', { class: 'tx' }, t),
          h('button', { class: 'sm', onclick: () => go(pg), 'aria-label': 'Go to: ' + t }, 'Go')))))));
}
async function resetDemo() {
  if (!(await confirmBox('Reset the demo?', 'This replaces every scenario, rule, run and note in this browser with the original demo. Export a backup first if you want to keep anything.', 'Reset', true))) return;
  stopLive(true);
  ws = freshWorkspace(); undo.past = []; undo.future = []; ui.sel = null; ui.det.ruleId = ws.rules[0].id; ui.det.result = null; ui.tel.runId = null; ui.al.sel = null; ui.cs.sel = null;
  save(true); applyMotion(); render(); toast('Demo workspace restored.');
}

// ---------- scenario studio ----------
function snapshot(sc) { return JSON.stringify({ id: sc.id, nodes: sc.nodes, edges: sc.edges, title: sc.title, seed: sc.seed, settings: sc.settings }); }
function mutate(fn, opts) {
  const sc = cur();
  const before = snapshot(sc);
  fn(sc);
  if (snapshot(sc) === before) return;
  if (!opts || opts.undo !== false) { undo.past.push(before); if (undo.past.length > 100) undo.past.shift(); undo.future = []; }
  sc.dirty = true; ui.valid = null;
  save(); renderStudio();
}
function restore(snap) { const s = JSON.parse(snap), sc = cur(); if (s.id !== sc.id) return; Object.assign(sc, { nodes: s.nodes, edges: s.edges, title: s.title, seed: s.seed, settings: s.settings, dirty: true }); }
function doUndo() { if (!undo.past.length) return toast('Nothing to undo.'); undo.future.push(snapshot(cur())); restore(undo.past.pop()); ui.valid = null; save(); renderStudio(); }
function doRedo() { if (!undo.future.length) return toast('Nothing to redo.'); undo.past.push(snapshot(cur())); restore(undo.future.pop()); ui.valid = null; save(); renderStudio(); }
const nodeById = id => cur().nodes.find(n => n.id === id);
function nextNodeId() { const sc = cur(); let i = sc.nodes.length + 1; while (sc.nodes.some(n => n.id === 'n' + i)) i++; return 'n' + i; }

function addNode(kind, x, y, after) {
  let newId = null;
  mutate(sc => {
    const id = nextNodeId(), host = after ? after.params.host : 'LAB-WS01';
    const n = PL.newNode(kind, id, Math.max(0, Math.round(x)), Math.max(0, Math.round(y)), host);
    sc.nodes.push(n); newId = id;
    if (after) {
      if (after.kind === 'end') {
        sc.edges = sc.edges.map(e => e.to === after.id ? { from: e.from, to: id } : e);
        sc.edges.push({ from: id, to: after.id });
      } else {
        const outs = sc.edges.filter(e => e.from === after.id);
        sc.edges = sc.edges.filter(e => e.from !== after.id);
        sc.edges.push({ from: after.id, to: id });
        outs.forEach(e => sc.edges.push({ from: id, to: e.to }));
      }
    }
  });
  ui.sel = newId; progress('addedCard'); renderStudio();
  const el = document.querySelector('.node[data-id="' + newId + '"]'); if (el) el.focus();
  toast((PL.KINDS[kind].label) + ' added' + (after ? ' after "' + after.params.label + '".' : '.'));
}
function addAfterSelected(kind) {
  const sc = cur();
  const after = nodeById(ui.sel) || sc.nodes.find(n => n.kind === 'start');
  let x = after ? after.x + (after.kind === 'end' ? -40 : 220) : 100, y = after ? after.y + (after.kind === 'end' ? 110 : 0) : 100;
  while (sc.nodes.some(n => Math.abs(n.x - x) < 60 && Math.abs(n.y - y) < 50)) y += 90;
  addNode(kind, x, y, after);
}
function wouldCycle(sc, from, to) {
  const adj = new Map(); sc.edges.forEach(e => { if (!adj.has(e.from)) adj.set(e.from, []); adj.get(e.from).push(e.to); });
  const seen = new Set([to]), q = [to];
  while (q.length) { const c = q.shift(); if (c === from) return true; for (const t of adj.get(c) || []) if (!seen.has(t)) { seen.add(t); q.push(t); } }
  return false;
}
function tryConnect(from, to) {
  ui.connectFrom = null;
  const sc = cur(), a = nodeById(from), b = nodeById(to);
  if (!a || !b) return renderStudio();
  let why = null;
  if (from === to) why = 'A card cannot connect to itself.';
  else if (a.kind === 'end') why = 'End is the last card, so it cannot connect onward.';
  else if (b.kind === 'start') why = 'Start is the first card, so nothing can connect into it.';
  else if (sc.edges.some(e => e.from === from && e.to === to)) why = 'These cards are already connected.';
  else if (wouldCycle(sc, from, to)) why = 'That connection would create a loop. Connections set the order of steps, so they cannot loop back.';
  if (why) { toast('Connection rejected: ' + why, 'w'); return renderStudio(); }
  mutate(s => s.edges.push({ from, to }));
  toast('Connected "' + a.params.label + '" → "' + b.params.label + '".');
}
function removeNode(id) {
  const n = nodeById(id); if (!n) return;
  if (n.kind === 'start' || n.kind === 'end') return toast('Start and End are required, so they cannot be removed.', 'w');
  mutate(sc => {
    const ins = sc.edges.filter(e => e.to === id).map(e => e.from), outs = sc.edges.filter(e => e.from === id).map(e => e.to);
    sc.nodes = sc.nodes.filter(x => x.id !== id);
    sc.edges = sc.edges.filter(e => e.from !== id && e.to !== id);
    if (ins.length === 1 && outs.length === 1 && !sc.edges.some(e => e.from === ins[0] && e.to === outs[0])) sc.edges.push({ from: ins[0], to: outs[0] });
  });
  ui.sel = null; renderStudio(); toast('Removed "' + n.params.label + '". Undo is available.');
}
function duplicateNode(id) {
  const n = nodeById(id); if (!n) return;
  if (n.kind === 'start' || n.kind === 'end') return toast('A scenario has exactly one ' + n.params.label + ' card.', 'w');
  let nid;
  mutate(sc => { nid = nextNodeId(); const c = clone(n); c.id = nid; c.x += 30; c.y += 90; c.params.label = (n.params.label + ' copy').slice(0, 60); sc.nodes.push(c); });
  ui.sel = nid; renderStudio(); const el = document.querySelector('.node[data-id="' + nid + '"]'); if (el) el.focus();
  toast('Duplicated. Connect the copy to place it in the flow.');
}
function tidy() {
  mutate(sc => {
    const v = PL.validateScenario(sc);
    const order = v.order.length === sc.nodes.length ? v.order : sc.nodes.map(n => n.id);
    const depth = {};
    order.forEach(id => { depth[id] = Math.max(0, ...sc.edges.filter(e => e.to === id).map(e => (depth[e.from] ?? -1) + 1)); });
    const col = {};
    order.forEach(id => { const d = depth[id] || 0; col[d] = (col[d] || 0) + 1; const n = sc.nodes.find(x => x.id === id); n.x = 40 + d * 220; n.y = 60 + (col[d] - 1) * 120; });
  });
  toast('Cards arranged in run order.');
}
function fit() {
  const sc = cur(), wrap = $('#wrap');
  if (!sc.nodes.length) return;
  const maxX = Math.max(...sc.nodes.map(n => n.x)) + W + 40, maxY = Math.max(...sc.nodes.map(n => n.y)) + H + 40;
  ui.zoom = Math.max(0.4, Math.min(1.4, Math.min(wrap.clientWidth / maxX, wrap.clientHeight / maxY)));
  wrap.scrollTo(0, 0); renderStudio();
}
function zoomBy(d) { ui.zoom = Math.max(0.4, Math.min(1.6, Math.round((ui.zoom + d) * 10) / 10)); renderStudio(); }
function validateNow() {
  ui.valid = PL.validateScenario(cur());
  progress('validated');
  toast(ui.valid.ok ? 'Scenario is valid and ready to run.' : 'Validation found ' + ui.valid.errors.length + ' problem(s).', ui.valid.ok ? '' : 'e');
  renderStudio();
}

function renderStudio() {
  if (ui.page !== 'studio') return;
  const sc = cur(), root = $('#p-studio');
  if (!root.dataset.built) buildStudio(root);
  // scenario bar
  fill($('#scsel'), ws.scenarios.map(s => opt(s.id, s.title + (s.dirty ? ' (edited)' : ''), s.id === sc.id)));
  $('#screv').textContent = 'Revision ' + sc.revision + (sc.dirty ? ' · unsaved edits' : ' · saved');
  $('#undoB').disabled = !undo.past.length; $('#redoB').disabled = !undo.future.length;
  $('#zoomL').textContent = Math.round(ui.zoom * 100) + '%';
  $('.studio').classList.toggle('noinsp', !ui.inspector);
  $('#inspB').textContent = ui.inspector ? 'Hide inspector' : 'Show inspector';
  renderCanvas(); renderInspector(); renderRunbar();
}
function buildStudio(root) {
  root.dataset.built = '1';
  const groups = {};
  Object.entries(PL.KINDS).forEach(([k, d]) => { if (k === 'start' || k === 'end') return; (groups[d.group] = groups[d.group] || []).push([k, d]); });
  fill(root,
    h('div', { class: 'sbar' },
      h('label', { for: 'scsel' }, 'Scenario'), h('select', { id: 'scsel', onchange: e => { stopLive(true); ws.activeScenarioId = e.target.value; ui.sel = null; undo.past = []; undo.future = []; ui.valid = null; save(); renderStudio(); } }),
      h('span', { id: 'screv', class: 'tag' }),
      h('h1', { class: 'sr' }, 'Scenario Studio'), h('button', { onclick: newScenario }, 'New'), h('select', { id: 'tplsel', 'aria-label': 'Scenario template' }, PL.templates().map(t => opt(t.id, t.title))), h('button', { id: 'tplB', onclick: fromTemplate, title: 'Create a new scenario from the chosen template' }, 'From template'), h('button', { onclick: dupScenario }, 'Duplicate'), h('button', { class: 'warn', onclick: delScenario }, 'Delete'),
      h('span', { class: 'mut' }, '|'),
      h('button', { id: 'undoB', onclick: doUndo, title: 'Ctrl+Z' }, 'Undo'), h('button', { id: 'redoB', onclick: doRedo, title: 'Ctrl+Y' }, 'Redo'),
      h('button', { onclick: () => zoomBy(-0.1), 'aria-label': 'Zoom out' }, '−'), h('span', { id: 'zoomL', class: 'mono small' }), h('button', { onclick: () => zoomBy(0.1), 'aria-label': 'Zoom in' }, '+'),
      h('button', { onclick: fit }, 'Fit'), h('button', { onclick: tidy }, 'Tidy layout'),
      h('span', { style: 'flex:1' }),
      h('button', { onclick: validateNow }, 'Validate'), h('button', { onclick: saveRevision }, 'Save revision'),
      h('button', { id: 'inspB', class: 'ghost', onclick: () => { ui.inspector = !ui.inspector; renderStudio(); } })),
    h('div', { class: 'studio' },
      h('aside', { class: 'palette', 'aria-label': 'Card palette' },
        h('h3', null, 'Cards'),
        h('p', { class: 'small mut' }, 'Drag a card onto the canvas, or press Add to insert it after the selected card (click a card, or Tab to it and press Enter).'),
        Object.entries(groups).map(([g, items]) => [h('div', { class: 'pal-g' }, g), items.map(([k, d]) => h('div', { class: 'pal-item', draggable: 'true', 'data-kind': k, title: d.desc,
          ondragstart: e => { e.dataTransfer.setData('text/plain', k); e.dataTransfer.effectAllowed = 'copy'; } },
          h('span', null, d.label, d.attack ? h('span', { class: 'mut mono' }, ' ' + d.attack) : null),
          h('button', { class: 'sm', 'aria-label': 'Add ' + d.label + ' after the selected card', onclick: () => addAfterSelected(k) }, 'Add')))])),
      h('div', { class: 'wrap', id: 'wrap', 'aria-label': 'Scenario canvas' },
        h('div', { id: 'canvas', ondragover: e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }, ondrop: onDrop })),
      h('aside', { class: 'insp', id: 'insp', 'aria-label': 'Inspector' })),
    h('div', { class: 'runbar', id: 'runbar' }));
  const wrap = $('#wrap');
  wrap.addEventListener('pointermove', onConnectMove);
  wrap.addEventListener('pointerup', onConnectUp);
  wrap.addEventListener('click', e => { if (e.target.id === 'canvas' || e.target.id === 'wrap' || e.target.id === 'edges') { ui.sel = null; if (ui.connectFrom) { ui.connectFrom = null; toast('Connection cancelled.'); } renderStudio(); } });
}
function onDrop(e) {
  e.preventDefault();
  const kind = e.dataTransfer.getData('text/plain');
  if (!Object.prototype.hasOwnProperty.call(PL.KINDS, kind) || kind === 'start' || kind === 'end') return toast('Only cards from the palette can be dropped here.', 'w');
  const r = $('#canvas').getBoundingClientRect();
  addNode(kind, (e.clientX - r.left) / ui.zoom - W / 2, (e.clientY - r.top) / ui.zoom - H / 2, null);
}
function edgePath(a, b) {
  const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, dx = Math.max(40, Math.abs(x2 - x1) / 2);
  return 'M' + x1 + ',' + y1 + ' C' + (x1 + dx) + ',' + y1 + ' ' + (x2 - dx) + ',' + y2 + ' ' + x2 + ',' + y2;
}
function drawEdges() {
  const sc = cur(), svg = $('#edges'), NS = 'http://www.w3.org/2000/svg';
  svg.replaceChildren();
  const defs = document.createElementNS(NS, 'defs'), mk = document.createElementNS(NS, 'marker');
  mk.setAttribute('id', 'arr'); mk.setAttribute('viewBox', '0 0 10 10'); mk.setAttribute('refX', '10'); mk.setAttribute('refY', '5'); mk.setAttribute('markerWidth', '7'); mk.setAttribute('markerHeight', '7'); mk.setAttribute('orient', 'auto');
  const tri = document.createElementNS(NS, 'path'); tri.setAttribute('d', 'M0,0 L10,5 L0,10 z'); tri.setAttribute('fill', '#7c8799'); mk.append(tri); defs.append(mk); svg.append(defs);
  for (const e of sc.edges) {
    const a = nodeById(e.from), b = nodeById(e.to); if (!a || !b) continue;
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', edgePath(a, b)); p.setAttribute('marker-end', 'url(#arr)'); svg.append(p);
  }
  const t = document.createElementNS(NS, 'path'); t.setAttribute('class', 'tmp'); t.setAttribute('id', 'tmpEdge'); svg.append(t);
}
function renderCanvas() {
  const sc = cur(), cv = $('#canvas');
  const maxX = Math.max(1600, ...sc.nodes.map(n => n.x + W + 200)), maxY = Math.max(1000, ...sc.nodes.map(n => n.y + H + 200));
  cv.style.width = maxX + 'px'; cv.style.height = maxY + 'px'; cv.style.transform = 'scale(' + ui.zoom + ')';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'edges'; svg.setAttribute('aria-hidden', 'true');
  const active = live && live.run.scenarioId === sc.id ? live.runner.activeNode() : null;
  fill(cv, svg, sc.nodes.map(n => {
    const k = PL.KINDS[n.kind];
    const meta = k.emits ? n.params.host + ' · ' + n.params.eventCount + ' ev · ' + n.params.durationSec + 's' : (n.kind === 'start' || n.kind === 'end' ? '' : n.params.durationSec + 's');
    const el = h('div', { class: 'node' + (ui.sel === n.id ? ' sel' : '') + (active === n.id ? ' active' : '') + (ui.connectFrom === n.id ? ' src' : ''),
      'data-id': n.id, 'data-g': k.group, tabindex: '0', role: 'group',
      'aria-label': n.params.label + ', ' + k.label + (active === n.id ? ', running now' : '') + '. Enter selects, arrow keys move, Delete removes, C connects, Ctrl+D duplicates.',
      style: 'left:' + n.x + 'px;top:' + n.y + 'px' },
      h('div', { class: 'k' }, k.group + (k.attack ? ' · ' + k.attack : '') + (active === n.id ? ' · running' : '')),
      h('div', { class: 'l' }, n.params.label),
      h('div', { class: 'm' }, meta),
      n.kind !== 'start' ? h('button', { class: 'port in', 'aria-label': 'Input of ' + n.params.label + (ui.connectFrom ? ': connect here' : ''), onclick: e => { e.stopPropagation(); if (ui.connectFrom) tryConnect(ui.connectFrom, n.id); else toast('Pick the output port (right side) of the card you want to connect from first.'); } }) : null,
      n.kind !== 'end' ? h('button', { class: 'port out', 'aria-label': 'Output of ' + n.params.label + ': start a connection', onpointerdown: e => startConnect(e, n.id),
        onclick: e => { e.stopPropagation(); } , onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); beginConnectMode(n.id); } } }) : null);
    el.addEventListener('pointerdown', e => startDrag(e, n.id));
    el.addEventListener('keydown', e => nodeKey(e, n.id));

    return el;
  }));
  drawEdges();
}
let drag = null;
function startDrag(e, id) {
  if (e.target.closest('.port')) return;
  if (ui.connectFrom) { e.preventDefault(); tryConnect(ui.connectFrom, id); return; }
  const n = nodeById(id), el = e.currentTarget;
  drag = { id, el, sx: e.clientX, sy: e.clientY, x0: n.x, y0: n.y, moved: false, before: snapshot(cur()) };
  el.setPointerCapture(e.pointerId);
  el.onpointermove = ev => {
    const dx = (ev.clientX - drag.sx) / ui.zoom, dy = (ev.clientY - drag.sy) / ui.zoom;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    drag.moved = true; n.x = Math.max(0, Math.round(drag.x0 + dx)); n.y = Math.max(0, Math.round(drag.y0 + dy));
    el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; drawEdges();
  };
  el.onpointerup = () => {
    el.onpointermove = el.onpointerup = null;
    const d = drag; drag = null;
    if (d.moved) { undo.past.push(d.before); undo.future = []; cur().dirty = true; save(); }
    ui.sel = id; renderStudio();
    const f = document.querySelector('.node[data-id="' + id + '"]'); if (f) f.focus({ preventScroll: true });
  };
}
let conn = null;
function startConnect(e, id) {
  e.stopPropagation(); e.preventDefault();
  conn = { id, sx: e.clientX, sy: e.clientY, moved: false };
}
function onConnectMove(e) {
  if (!conn) return;
  if (Math.abs(e.clientX - conn.sx) + Math.abs(e.clientY - conn.sy) > 4) conn.moved = true;
  const a = nodeById(conn.id), r = $('#canvas').getBoundingClientRect();
  const x = (e.clientX - r.left) / ui.zoom, y = (e.clientY - r.top) / ui.zoom;
  $('#tmpEdge').setAttribute('d', edgePath(a, { x, y: y - H / 2 }));
}
function onConnectUp(e) {
  if (!conn) return;
  const c = conn; conn = null;
  $('#tmpEdge').setAttribute('d', '');
  if (!c.moved) return beginConnectMode(c.id);
  const t = document.elementFromPoint(e.clientX, e.clientY), tn = t && t.closest('.node');
  if (tn) tryConnect(c.id, tn.dataset.id); else toast('Drop the connection on a card to link them.', 'w');
}
function beginConnectMode(id) {
  ui.connectFrom = id; renderStudio();
  toast('Connecting from "' + nodeById(id).params.label + '": click a card, or Tab to a card and press Enter. Esc cancels.');
  const f = document.querySelector('.node[data-id="' + id + '"]'); if (f) f.focus();
}
function nodeKey(e, id) {
  if (e.target.closest('.port')) return;
  const n = nodeById(id), step = e.shiftKey ? 50 : 10;
  const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (mv) {
    e.preventDefault();
    mutate(() => { n.x = Math.max(0, n.x + mv[0]); n.y = Math.max(0, n.y + mv[1]); });
    const f = document.querySelector('.node[data-id="' + id + '"]'); if (f) f.focus({ preventScroll: false });
  } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeNode(id); const s = $('#canvas .node'); if (s) s.focus(); }
  else if (e.key === 'Enter' && ui.connectFrom && ui.connectFrom !== id) { e.preventDefault(); tryConnect(ui.connectFrom, id); }
  else if ((e.key === 'Enter' || e.key === ' ') && !ui.connectFrom) { e.preventDefault(); ui.sel = id; document.querySelectorAll('.node.sel').forEach(x => x.classList.remove('sel')); e.currentTarget.classList.add('sel'); renderInspector(); toast('Selected "' + n.params.label + '". Palette Add buttons insert after it.'); }
  else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); beginConnectMode(id); }
  else if (e.key.toLowerCase() === 'd' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); duplicateNode(id); }
}
function setParam(id, key, val) {
  mutate(() => { const n = nodeById(id); n.params[key] = val; });
}
function numInput(id, label, val, min, max, onset) {
  return h('div', { class: 'fld' }, h('label', { for: id }, label),
    h('input', { id, type: 'number', min, max, step: '1', value: String(val), onchange: e => {
      const v = Number(e.target.value);
      if (!Number.isInteger(v) || v < min || v > max) { toast(label + ' must be a whole number from ' + min + ' to ' + max + '.', 'w'); e.target.value = val; return; }
      onset(v);
    } }));
}
function renderInspector() {
  const el = $('#insp'); if (!el) return;
  const sc = cur(), n = nodeById(ui.sel);
  if (!n) {
    const v = ui.valid;
    const budget = sc.nodes.reduce((s, x) => s + (x.params.eventCount || 0), 0) + (sc.settings.background || 0);
    fill(el, h('h2', null, 'Scenario'),
      h('div', { class: 'fld' }, h('label', { for: 'sct' }, 'Title'), h('input', { id: 'sct', value: sc.title, maxlength: '80', onchange: e => { const t = e.target.value.trim(); if (!t) { e.target.value = sc.title; return toast('Title cannot be empty.', 'w'); } mutate(s => { s.title = t; }); } })),
      sc.objectives ? h('p', { class: 'small mut' }, sc.objectives) : null,
      numInput('scseed', 'Seed (same seed, same events)', sc.seed, 0, 2147483647, v => mutate(s => { s.seed = v; })),
      numInput('scbg', 'Benign background events', sc.settings.background || 0, 0, PL.LIMITS.maxBackground, v => mutate(s => { s.settings.background = v; })),
      numInput('scdrop', 'Telemetry dropout % (fields go missing)', sc.settings.dropout || 0, 0, PL.LIMITS.maxDropout, v => mutate(s => { s.settings.dropout = v; })),
      h('p', { class: 'small mut' }, sc.nodes.length + ' cards · ' + sc.edges.length + ' connections · ' + budget + ' of ' + PL.LIMITS.maxEvents + ' events budgeted'),
      h('p', { class: 'small mut' }, 'Select a card to edit it. Keyboard: Tab to a card and press Enter to select it; arrows move it, C starts a connection, Delete removes, Ctrl+D duplicates, Ctrl+Z undoes.'),
      valBox(v));
    return;
  }
  const k = PL.KINDS[n.kind], tech = k.attack ? PL.ATTACK.techniques.find(t => t.id === k.attack) : null;
  const outs = sc.edges.filter(e => e.from === n.id), ins = sc.edges.filter(e => e.to === n.id);
  const targets = sc.nodes.filter(x => x.id !== n.id && x.kind !== 'start' && !outs.some(e => e.to === x.id));
  fill(el, h('h2', null, n.params.label), h('p', { class: 'small mut' }, k.label + ' · ' + k.group), h('p', { class: 'small' }, k.desc),
    tech ? h('p', { class: 'small' }, 'ATT&CK reference: ', h('a', { href: tech.url, target: '_blank', rel: 'noopener noreferrer' }, tech.id + ' ' + tech.name), h('span', { class: 'mut' }, ' (pedagogical mapping)')) : (k.emits ? h('p', { class: 'small mut' }, 'No ATT&CK mapping for this card.') : null),
    h('div', { class: 'fld' }, h('label', { for: 'nlabel' }, 'Label'), h('input', { id: 'nlabel', value: n.params.label, maxlength: '60', onchange: e => { const t = e.target.value.trim(); if (!t) { e.target.value = n.params.label; return toast('Label cannot be empty.', 'w'); } setParam(n.id, 'label', t); } })),
    k.emits ? h('div', { class: 'fld' }, h('label', { for: 'nhost' }, 'Fictional host'), h('select', { id: 'nhost', onchange: e => setParam(n.id, 'host', e.target.value) }, PL.HOSTS.map(x => opt(x.id, x.id + ' · ' + x.role, x.id === n.params.host)))) : null,
    k.emits ? numInput('ncount', 'Event count', n.params.eventCount, 1, PL.LIMITS.maxEventsPerNode, v => setParam(n.id, 'eventCount', v)) : null,
    n.kind !== 'start' && n.kind !== 'end' ? numInput('ndur', 'Duration (virtual seconds)', n.params.durationSec, 1, PL.LIMITS.maxDuration, v => setParam(n.id, 'durationSec', v)) : null,
    k.expected ? h('div', { class: 'sec' }, h('h3', null, 'Expected fields'), h('p', { class: 'mono small' }, k.expected.join(', '))) : null,
    k.notes ? h('div', { class: 'sec' }, h('h3', null, 'Learning notes'), h('p', { class: 'small' }, k.notes)) : null,
    h('div', { class: 'sec' }, h('h3', null, 'Connections'),
      ins.map(e => h('div', { class: 'row small' }, h('span', { style: 'flex:1' }, '← from ' + nodeById(e.from).params.label), h('button', { class: 'sm', onclick: () => mutate(s => { s.edges = s.edges.filter(x => x !== s.edges.find(y => y.from === e.from && y.to === e.to)); }), 'aria-label': 'Remove connection from ' + nodeById(e.from).params.label }, 'Remove'))),
      outs.map(e => h('div', { class: 'row small' }, h('span', { style: 'flex:1' }, '→ to ' + nodeById(e.to).params.label), h('button', { class: 'sm', onclick: () => mutate(s => { s.edges = s.edges.filter(x => !(x.from === e.from && x.to === e.to)); }), 'aria-label': 'Remove connection to ' + nodeById(e.to).params.label }, 'Remove'))),
      n.kind !== 'end' && targets.length ? h('div', { class: 'row', style: 'margin-top:6px' }, h('label', { for: 'ctgt', class: 'small' }, 'Connect to'), h('select', { id: 'ctgt' }, targets.map(x => opt(x.id, x.params.label))), h('button', { class: 'sm', onclick: () => tryConnect(n.id, $('#ctgt').value) }, 'Connect')) : null),
    h('div', { class: 'row sec' },
      h('button', { onclick: () => duplicateNode(n.id), disabled: n.kind === 'start' || n.kind === 'end' }, 'Duplicate'),
      h('button', { class: 'warn', onclick: () => removeNode(n.id), disabled: n.kind === 'start' || n.kind === 'end' }, 'Remove'),
      n.kind === 'start' || n.kind === 'end' ? h('span', { class: 'small mut' }, 'Start and End are required.') : null),
    valBox(ui.valid));
}
function valBox(v) {
  if (!v) return h('div', { class: 'valbox mut' }, 'Not validated since the last change.');
  if (v.ok) return h('div', { class: 'valbox ok', role: 'status' }, '✓ Valid. ' + v.budget + ' events planned.', v.warnings.map(w => h('div', { class: 'unk' }, w)));
  return h('div', { class: 'valbox err', role: 'alert' }, '✗ ' + v.errors.length + ' problem(s):', h('ul', null, v.errors.map(e => h('li', null, e))));
}
function saveRevision() {
  const sc = cur(), v = PL.validateScenario(sc);
  if (!v.ok) { ui.valid = v; renderStudio(); return toast('Fix the validation problems before saving a revision. Your edits are still autosaved as a draft.', 'e'); }
  sc.revision++; sc.dirty = false; sc.savedAt = nowISO(); save(true); renderStudio(); toast('Saved revision ' + sc.revision + '. Run history is stored separately.');
}
function newScenario() {
  stopLive(true);
  const id = uid('sc'), sc = { id, title: 'Untitled scenario', revision: 0, seed: 1, settings: { background: 0, dropout: 0 }, nodes: [PL.newNode('start', 'n-start', 40, 200), PL.newNode('end', 'n-end', 700, 200)], edges: [], dirty: true };
  if (ws.scenarios.length >= PL.LIMITS.maxScenarios) return toast('Scenario limit reached. Delete one first.', 'w');
  ws.scenarios.push(sc); ws.activeScenarioId = id; ui.sel = 'n-start'; undo.past = []; undo.future = []; ui.valid = null; save(); renderStudio();
  toast('New scenario. Select Start, then use a card’s Add button, or drag cards in and connect them.');
}
function dupScenario() {
  if (ws.scenarios.length >= PL.LIMITS.maxScenarios) return toast('Scenario limit reached. Delete one first.', 'w');
  const c = clone(cur()); c.id = uid('sc'); c.title = (c.title + ' (copy)').slice(0, 80); c.revision = 0; c.dirty = true;
  ws.scenarios.push(c); ws.activeScenarioId = c.id; ui.sel = null; undo.past = []; undo.future = []; save(); renderStudio(); toast('Scenario duplicated.');
}
async function delScenario() {
  if (ws.scenarios.length < 2) return toast('Keep at least one scenario. Use New first if you want to replace it.', 'w');
  const sc = cur();
  if (!(await confirmBox('Delete "' + sc.title + '"?', 'The scenario is removed. Runs made from it stay in run history.', 'Delete', true))) return;
  stopLive(true);
  ws.scenarios = ws.scenarios.filter(s => s.id !== sc.id); ws.activeScenarioId = ws.scenarios[0].id; ui.sel = null; undo.past = []; undo.future = []; save(); renderStudio();
}

// ---------- runs ----------
function pinnedRules() {
  return ws.rules.filter(r => r.enabled && r.versions.length).map(r => { const v = r.versions[r.versions.length - 1]; return { ruleId: r.id, version: v.version, rule: clone(v.rule) }; });
}
function startRun(paused) {
  const sc = cur(), v = PL.validateScenario(sc);
  ui.valid = v;
  if (!v.ok) { renderStudio(); toast('Run blocked: ' + v.errors.length + ' validation problem(s). See the inspector.', 'e'); return null; }
  stopLive(true);
  const id = uid('run');
  const plan = PL.generateRun(sc, id);
  const pinned = pinnedRules();
  const runner = new PL.Runner(plan, pinned);
  const run = { id, kind: 'simulation', scenarioId: sc.id, scenarioTitle: sc.title, scenarioRevision: sc.revision, scenarioEdited: !!sc.dirty, scenarioSnapshot: clone({ id: sc.id, title: sc.title, revision: sc.revision, seed: sc.seed, settings: sc.settings, nodes: sc.nodes, edges: sc.edges }),
    seed: sc.seed, status: 'ready', virtualStart: new Date(PL.VIRTUAL_START).toISOString(), startedAt: nowISO(), totalMs: plan.totalMs, planned: plan.events.length,
    events: [], labels: {}, alerts: runner.alerts, pinned: runner.pinned, ruleStats: runner.ruleStats, now: 0 };
  ws.runs.unshift(run);
  if (ws.runs.filter(r => r.kind !== 'import').length > MAX_RUNS) {
    const keep = new Set(ws.cases.flatMap(c => c.alertRefs.map(x => x.runId)));
    let n = 0; const gone = [];
    // Imported datasets are managed on the Lab and import page and are never pruned here.
    ws.runs = ws.runs.filter(r => { if (r.kind === 'import') return true; n++; if ((n <= MAX_RUNS || keep.has(r.id)) && n <= PL.LIMITS.maxRuns - MAX_IMPORTS) return true; gone.push(r); return false; });
    if (gone.length) toast('Run history keeps ' + MAX_RUNS + ' runs plus any used by a case; removed ' + gone.length + ' oldest.', 'w');
  }
  live = { runner, run };
  ui.tel.runId = id; ui.tel.selEvent = null; ui.tel.frozen = null;
  if (!paused) runner.play();
  syncRun([]);
  if (!pinned.length) toast('No enabled rule with a saved version, so this run will produce telemetry but no alerts.', 'w');
  return live;
}
function resumeStored(run) {
  // Deterministic regeneration: same scenario snapshot + seed + run id gives the same plan, so a reloaded run can continue.
  const plan = PL.generateRun(run.scenarioSnapshot, run.id);
  const runner = new PL.Runner(plan, run.pinned);
  runner.cursor = run.events.length; runner.alerts = run.alerts; runner.ruleStats = run.ruleStats; runner.now = run.now || 0; runner.status = 'paused';
  live = { runner, run };
  return live;
}
function liveFor(play) {
  const sc = cur();
  if (live && live.run.scenarioId === sc.id && ['ready', 'playing', 'paused'].includes(live.runner.status)) return live;
  const stored = ws.runs.find(r => r.scenarioId === sc.id && (r.status === 'paused' || r.status === 'ready'));
  if (stored) return resumeStored(stored);
  return startRun(!play);
}
function syncRun(evs) {
  if (!live) return;
  const { runner, run } = live;
  const t = nowISO();
  for (const e of evs) { const c = Object.assign({}, e, { ingested_at: t }); run.events.push(c); run.labels[e.id] = runner.plan.labels[e.id]; }
  run.status = runner.status; run.now = runner.now; run.alerts = runner.alerts; run.ruleStats = runner.ruleStats;
  if (evs.length) pushFeed(evs);
}
function play() { const l = liveFor(true); if (!l) return; l.runner.play(); syncRun([]); save(); renderRunbar(); renderCanvas(); }
function pause() { if (!live) return; live.runner.pause(); syncRun([]); save(true); renderRunbar(); toast('Paused. The virtual clock is frozen.'); }
function step() { const l = liveFor(false); if (!l) return; if (l.runner.status === 'playing') l.runner.pause(); const evs = l.runner.step(); syncRun(evs); save(); renderRunbar(); renderCanvas(); if (!evs.length) toast('No more events in this run.'); refreshDataPages(); }
function stop() {
  if (!live) return;
  const pending = live.runner.plan.events.length - live.runner.cursor;
  live.runner.stop(); syncRun([]); save(true);
  toast('Stopped. ' + live.run.events.length + ' events emitted; ' + pending + ' scheduled events cancelled.');
  renderRunbar(); renderCanvas();
}
function stopLive(quiet) { if (live && ['playing', 'paused', 'ready'].includes(live.runner.status)) { live.runner.stop(); syncRun([]); if (!quiet) toast('Run stopped.'); } live = null; }
let lastSave = 0;
setInterval(() => {
  if (!live || live.runner.status !== 'playing') return;
  const speed = ws.settings.speed || 20;
  const evs = live.runner.advance(100 * speed);
  syncRun(evs);
  const finished = live.runner.status === 'done';
  if (finished || Date.now() - lastSave > 2000) { save(finished); lastSave = Date.now(); }
  if (finished) toast('Run finished: ' + live.run.events.length + ' events, ' + live.run.alerts.length + ' alerts.');
  if (ui.page === 'studio') { renderRunbar(); if (evs.length || finished) markActive(); }
  if (evs.length || finished) refreshDataPages();
}, 100);
function refreshDataPages() { if (ui.page === 'telemetry') renderTelemetry(); else if (ui.page === 'alerts') renderAlerts(); else if (ui.page === 'home') renderHome(); }
function markActive() {
  const a = live ? live.runner.activeNode() : null;
  document.querySelectorAll('#canvas .node').forEach(el => el.classList.toggle('active', el.dataset.id === a && live && live.run.scenarioId === cur().id));
}
let feedQ = [];
function pushFeed(evs) { feedQ = feedQ.concat(evs.map(e => ({ e, n: true }))).slice(-6); }
function renderRunbar() {
  const rb = $('#runbar'); if (!rb) return;
  const sc = cur();
  const l = live && live.run.scenarioId === sc.id ? live : null;
  const st = l ? l.runner.status : 'idle';
  const run = l ? l.run : null;
  const label = { idle: 'No active run', ready: 'Ready', playing: 'Running', paused: 'Paused', stopped: 'Stopped', done: 'Finished' }[st];
  const old = feedQ.map(f => f.e.id);
  if (!rb.dataset.built) {
    rb.dataset.built = '1';
    fill(rb, h('div', { class: 'row' },
      h('button', { id: 'playB', class: 'pri', onclick: () => (live && live.runner.status === 'playing' ? pause() : play()) }),
      h('button', { id: 'stepB', onclick: step }, 'Step'),
      h('button', { id: 'stopB', class: 'warn', onclick: stop }, 'Stop'),
      h('button', { id: 'newRunB', onclick: () => { const l2 = startRun(false); if (l2) { save(); renderStudio(); } } }, 'New run'),
      h('label', { for: 'speed' }, 'Speed'),
      h('select', { id: 'speed', onchange: e => { ws.settings.speed = Number(e.target.value); save(); } }, [[5, '5×'], [20, '20×'], [60, '60×'], [200, '200×']].map(([v, t]) => opt(String(v), t + ' virtual', (ws.settings.speed || 20) === v))),
      h('span', { id: 'clk', class: 'clock', role: 'status', 'aria-live': 'off' })),
      h('div', { class: 'col' }, h('div', { id: 'runinfo', class: 'small mut' }), h('div', { id: 'feed', class: 'feed', 'aria-label': 'Latest events' })));
  }
  $('#playB').textContent = st === 'playing' ? 'Pause' : st === 'paused' ? 'Resume' : 'Run';
  $('#stepB').disabled = st === 'stopped' || st === 'done' ? false : false;
  $('#stopB').disabled = !(st === 'playing' || st === 'paused' || st === 'ready');
  $('#clk').textContent = (l ? vclock(l.runner.now) + ' / ' + vclock(l.runner.plan.totalMs) : 'T+00:00:00') + ' · ' + label;
  fill($('#runinfo'), run ? [run.events.length + ' of ' + run.planned + ' events · ' + run.alerts.length + ' alerts · seed ' + run.seed + ' · rules pinned: ' + (run.pinned.map(p => p.rule.title + ' v' + p.version).join(', ') || 'none') + ' ',
    h('a', { href: '#telemetry' }, 'Open telemetry'), ' · ', h('a', { href: '#alerts' }, 'Open alerts')] : 'Run plays the scenario on a virtual clock. Step emits one event at a time. Stop cancels everything still scheduled.');
  const feed = $('#feed');
  const shown = new Set([...feed.children].map(c => c.dataset.id));
  fill(feed, feedQ.slice().reverse().map(f => h('div', { class: shown.has(f.e.id) ? '' : 'new', 'data-id': f.e.id }, vtime(f.e.timestamp) + ' ' + f.e.host + ' ID' + f.e.event_id + ' ' + shortName(f.e))));
  void old;
}
function shortName(e) { const v = e.fields.Image || e.fields.TargetFilename || e.fields.QueryName || ''; return v ? v.split('\\').pop() : '(image unknown)'; }

// ---------- telemetry ----------
function runsList() { return ws.runs; }
function telRun() { return ws.runs.find(r => r.id === ui.tel.runId) || ws.runs[0] || null; }
function lineage(run, ev) {
  const byGuid = new Map(); run.events.forEach(e => { if (e.event_id === 1 && !byGuid.has(e.process_guid)) byGuid.set(e.process_guid, e); });
  const anc = [], seen = new Set([ev.process_guid]);
  let p = ev.parent_guid, guard = 0, cycle = false, unknown = null;
  while (p && guard++ < 20) {
    if (seen.has(p)) { cycle = true; break; }
    seen.add(p);
    const pe = byGuid.get(p);
    if (!pe) { unknown = p; break; }
    anc.unshift(pe); p = pe.parent_guid;
  }
  const children = run.events.filter(e => e.parent_guid === ev.process_guid && e.event_id === 1 && e.id !== ev.id);
  const same = run.events.filter(e => e.process_guid === ev.process_guid && e.id !== ev.id);
  return { anc, unknown, cycle, children, same, topParentImage: anc.length ? anc[0].fields.ParentImage : ev.fields.ParentImage };
}
function lineageView(run, ev, onPick) {
  const L = lineage(run, ev);
  const item = (e, cls, prefix) => h('li', { class: cls || '' }, h('a', { href: '#', onclick: x => { x.preventDefault(); onPick(e); } }, prefix + (e.fields.Image || '(image unknown)')), h('span', { class: 'mut' }, '  ' + e.process_guid + ' · ' + vtime(e.timestamp)));
  return h('div', null,
    h('ul', { class: 'lineage' },
      L.cycle ? h('li', { class: 'unk' }, '⚠ Parent chain loops back on itself. Shown up to the loop.') : null,
      L.unknown ? h('li', { class: 'unk' }, '? Parent not observed in this telemetry: ' + (L.topParentImage || 'image unknown') + ' (' + L.unknown + ')') : null,
      L.anc.map(e => item(e, '', '')),
      h('li', { class: 'me' }, '● ' + (ev.fields.Image || '(image unknown)') + '  ', h('span', { class: 'mut' }, ev.process_guid + ' · this event')),
      L.children.map(e => item(e, '', '└ child: '))),
    L.same.length ? h('p', { class: 'small mut', style: 'margin-top:6px' }, 'Same process also produced: ', L.same.map((e, i) => [i ? ', ' : '', h('a', { href: '#', onclick: x => { x.preventDefault(); onPick(e); } }, 'event ' + e.event_id + ' at ' + vtime(e.timestamp))])) : null);
}
const PROV_TEXT = { synthetic: 'simulation, not a real Windows event', replay: 'replayed synthetic fixture file, not a real Windows event', authorized_import: 'imported from a log file you exported and confirmed you may use' };
function provBanner(run) {
  if (!run || run.kind !== 'import') return h('div', { class: 'banner small', role: 'note' }, 'Simulation run: every event is synthetic.');
  return run.source.provenance === 'replay'
    ? h('div', { class: 'banner small', role: 'note' }, 'Replay of a bundled synthetic fixture (' + run.source.fileName + '). Not real telemetry.')
    : h('div', { class: 'banner imp small', role: 'note' }, 'Imported log data from ' + run.source.fileName + '. You confirmed you may use it. Treat it as sensitive; it is stored only in this workspace.');
}
function eventDetail(run, ev, opts) {
  opts = opts || {};
  const node = run.scenarioSnapshot ? run.scenarioSnapshot.nodes.find(n => n.id === ev.node_id) : null;
  const kind = node ? PL.KINDS[node.kind] : null;
  const expected = kind && kind.expected ? kind.expected : ev.event_id === 3 ? ['Image', 'DestinationHostname', 'DestinationIp', 'DestinationPort', 'User'] : ev.event_id === 1 ? PL.KINDS.benign_activity.expected : ev.event_id === 11 ? PL.KINDS.file_activity.expected : ev.event_id === 13 ? PL.KINDS.registry_observation.expected : PL.KINDS.dns_activity.expected;
  const keys = Array.from(new Set(['EventID', 'Host', ...expected, ...Object.keys(ev.fields), 'ProcessGuid', 'ParentProcessGuid']));
  const valOf = k => k === 'EventID' ? ev.event_id : k === 'Host' ? ev.host : k === 'ProcessGuid' ? ev.process_guid : k === 'ParentProcessGuid' ? ev.parent_guid : ev.fields[k];
  return h('div', null,
    h('h3', null, 'Normalized fields'),
    h('table', null, h('tbody', null, keys.map(k => { const v = valOf(k); return h('tr', null, h('td', { class: 'mono' }, k), h('td', { class: 'mono ' + (v === undefined ? 'unk' : '') }, v === undefined ? '? unknown (not in this record)' : String(v)), h('td', { class: 'mut' }, (PL.FIELDS[k] || {}).desc || '')); }))),
    ev.warnings.length ? h('p', { class: 'unk small', style: 'margin-top:6px' }, '⚠ ' + ev.warnings.join(' ')) : null,
    h('div', { class: 'sec' }, h('h3', null, 'Provenance'), h('dl', { class: 'kv' },
      h('dt', null, 'Provenance'), h('dd', null, ev.provenance + ' (' + PROV_TEXT[ev.provenance] + ')'),
      h('dt', null, 'Provider'), h('dd', null, ev.provider),
      h('dt', null, 'Run'), h('dd', null, run.id + (run.kind === 'import' ? ' · imported from ' + run.source.fileName + ' (' + run.source.format + ')' : ' · seed ' + run.seed)),
      h('dt', null, 'Scenario card'), h('dd', null, node ? node.params.label + ' (' + kind.label + ')' : run.kind === 'import' ? 'none (imported record)' : 'background benign traffic (no card)'),
      h('dt', null, 'ATT&CK (card)'), h('dd', null, kind && kind.attack ? kind.attack + ' · pedagogical mapping' : 'none'),
      h('dt', null, 'Virtual time'), h('dd', null, ev.timestamp),
      h('dt', null, 'Ingested at'), h('dd', null, ev.ingested_at || 'unknown'),
      opts.labels ? [h('dt', null, 'Training label'), h('dd', null, (run.labels[ev.id] || 'none') + ' · hidden from rules')] : null)),
    h('div', { class: 'sec' }, h('h3', null, 'Process lineage'), lineageView(run, ev, opts.onPick || (() => {}))),
    h('div', { class: 'sec' }, h('h3', null, run.kind === 'import' ? 'Stored record (mapped fields only)' : 'Raw synthetic record'), h('pre', null, ev.raw)));
}
function filteredEvents(run) {
  const t = ui.tel, q = t.q.trim().toLowerCase();
  let evs = run.events;
  if (t.frozen !== null && t.frozen.runId === run.id) evs = evs.slice(0, t.frozen.n);
  return evs.filter(e => (!t.eid || String(e.event_id) === t.eid) && (!t.host || e.host === t.host) && (!t.node || (t.node === '_bg' ? !e.node_id : e.node_id === t.node)) &&
    (!q || Object.values(e.fields).some(v => String(v).toLowerCase().includes(q)) || String(e.process_guid || '').toLowerCase().includes(q)));
}
function renderTelemetry() {
  const root = $('#p-telemetry'), run = telRun(), t = ui.tel;
  if (!run) return fill(root, h('h1', null, 'Telemetry Explorer'), h('div', { class: 'pane' }, h('p', null, 'No runs yet. Open Scenario Studio and press Run to generate synthetic telemetry.'), h('button', { class: 'pri', onclick: () => go('studio') }, 'Go to Scenario Studio')));
  const active = document.activeElement && document.activeElement.id;
  const evs = filteredEvents(run);
  const sel = run.events.find(e => e.id === t.selEvent);
  const hidden = t.frozen && t.frozen.runId === run.id ? run.events.length - t.frozen.n : 0;
  const nodes = run.scenarioSnapshot ? run.scenarioSnapshot.nodes.filter(n => PL.KINDS[n.kind].emits) : [];
  const shown = evs.slice(0, 500);
  fill(root,
    h('div', { class: 'row', style: 'margin-bottom:10px' },
      h('h1', { style: 'margin:0 12px 0 0' }, 'Telemetry Explorer'),
      h('label', { for: 'trun' }, 'Run'), h('select', { id: 'trun', onchange: e => { t.runId = e.target.value; t.selEvent = null; t.frozen = null; renderTelemetry(); } }, runsList().map(r => opt(r.id, r.scenarioTitle.slice(0, 40) + ' · ' + new Date(r.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' + r.status, r.id === run.id))),
      h('span', { class: 'tag' }, run.status + ' · ' + run.events.length + ' of ' + run.planned + ' events')),
    provBanner(run),
    h('div', { class: 'row', style: 'margin-bottom:10px' },
      h('input', { id: 'tq', type: 'search', placeholder: 'Search field values', 'aria-label': 'Search field values', value: t.q, oninput: e => { t.q = e.target.value; renderTelemetry(); } }),
      h('select', { id: 'teid', 'aria-label': 'Event type', onchange: e => { t.eid = e.target.value; renderTelemetry(); } }, opt('', 'All event types', !t.eid), opt('1', '1 · Process creation', t.eid === '1'), opt('3', '3 · Network connection', t.eid === '3'), opt('11', '11 · File creation', t.eid === '11'), opt('13', '13 · Registry value set', t.eid === '13'), opt('22', '22 · DNS query', t.eid === '22')),
      h('select', { id: 'thost', 'aria-label': 'Host', onchange: e => { t.host = e.target.value; renderTelemetry(); } }, opt('', 'All hosts', !t.host), (run.kind === 'import' ? [...new Set(run.events.map(e => e.host))].slice(0, 50) : PL.HOST_IDS).map(x => opt(x, x, t.host === x))),
      h('select', { id: 'tnode', 'aria-label': 'Scenario card', onchange: e => { t.node = e.target.value; renderTelemetry(); } }, opt('', 'All cards', !t.node), opt('_bg', 'Background traffic', t.node === '_bg'), nodes.map(n => opt(n.id, n.params.label, t.node === n.id))),
      h('button', { id: 'tfreeze', 'aria-pressed': String(!!(t.frozen && t.frozen.runId === run.id)), onclick: () => { t.frozen = t.frozen && t.frozen.runId === run.id ? null : { runId: run.id, n: run.events.length }; renderTelemetry(); } }, t.frozen && t.frozen.runId === run.id ? 'Resume view' : 'Pause view'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'tlabels', checked: t.labels, onchange: e => { t.labels = e.target.checked; if (t.labels) progress('showedLabels'); renderTelemetry(); } }), 'Show training labels'),
      h('button', { onclick: () => exportJSON('purplelab-events-' + run.id + '.json', { schema: 'purplelab.events', schemaVersion: 1, provenance: run.kind === 'import' ? run.source.provenance : 'synthetic', run: run.id, events: evs.map(e => ({ ...e })) }) }, 'Export view')),
    viewsRow(),
    hidden ? h('p', { class: 'unk small' }, 'View paused: ' + hidden + ' newer events are hidden. Press Resume view to show them.') : null,
    h('div', { class: 'split' },
      h('div', { class: 'tbl' }, h('table', { class: 'stack' },
        h('thead', null, h('tr', null, ['#', 'Virtual time', 'Host', 'ID', 'Program / target', 'Card', t.labels ? 'Label' : null].filter(Boolean).map(x => h('th', null, x)))),
        h('tbody', null, shown.map(e => {
          const node = run.scenarioSnapshot && run.scenarioSnapshot.nodes.find(n => n.id === e.node_id);
          return h('tr', { tabindex: '0', class: e.id === t.selEvent ? 'sel' : '', 'data-eid': e.id, onclick: () => pickEvent(e), onkeydown: k => rowKey(k, e, shown, pickEvent) },
            h('td', { class: 'mono' }, e.seq), h('td', { class: 'mono' }, vtime(e.timestamp)), h('td', { class: 'mono' }, e.host), h('td', { class: 'mono' }, e.event_id),
            h('td', { class: 'mono' }, e.fields.TargetFilename || e.fields.QueryName || e.fields.TargetObject || e.fields.DestinationHostname || e.fields.Image || '? unknown', e.warnings.length ? h('span', { class: 'unk' }, ' ⚠ missing field') : null),
            h('td', null, node ? node.params.label : h('span', { class: 'mut' }, run.kind === 'import' ? 'imported' : 'background')),
            t.labels ? h('td', { class: run.labels[e.id] === 'suspicious' ? 'err' : 'ok' }, run.labels[e.id] || '') : null);
        }))),
        !evs.length ? h('p', { class: 'mut', style: 'padding:10px' }, run.events.length ? 'No events match these filters.' : 'No events yet. Press Run or Step in Scenario Studio.') : null,
        evs.length > 500 ? h('p', { class: 'mut small', style: 'padding:10px' }, 'Showing the first 500 of ' + evs.length + ' matching events. Narrow the filters to see more.') : null),
      h('div', { class: 'pane sticky' }, sel ? [h('h2', null, 'Event ' + sel.seq + ' · ID ' + sel.event_id), eventDetail(run, sel, { labels: t.labels, onPick: pickEvent })] : h('p', { class: 'mut' }, 'Select an event to inspect its normalized fields, provenance, lineage and raw record.'))));
  if (active) { const a = document.getElementById(active); if (a) { a.focus(); if (a.setSelectionRange && a.type === 'search') a.setSelectionRange(a.value.length, a.value.length); } }
  function pickEvent(e) { t.selEvent = e.id; progress('inspectedEvent'); if (lineage(run, e).unknown) progress('sawUnknownParent'); renderTelemetry(); const r = document.querySelector('tr[data-eid="' + e.id + '"]'); if (r) r.focus({ preventScroll: false }); }
}
function rowKey(k, e, list, pick) {
  if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); pick(e); }
  if (k.key === 'ArrowDown' || k.key === 'ArrowUp') { k.preventDefault(); const i = list.indexOf(e) + (k.key === 'ArrowDown' ? 1 : -1); if (list[i]) pick(list[i]); }
}

// ---------- detection studio ----------
const curRule = () => ws.rules.find(r => r.id === ui.det.ruleId) || ws.rules[0] || null;
const latest = r => r.versions[r.versions.length - 1] || null;
const draftChanged = r => !latest(r) || JSON.stringify(latest(r).rule) !== JSON.stringify(r.draft);
function nodeAt(root, path) { let n = root; for (const i of path) n = n.children[i]; return n; }
function editDraft(fn, rerender) {
  const r = curRule(); fn(r.draft); save(); ui.det.result = null;
  if (rerender) renderDetection(); else { updateLogicText(); updatePreview(); updateDraftTag(); }
}
function datasets() {
  return FIX.map(f => ({ id: f.id, title: f.title + ' · seed ' + f.seed + ' · ' + f.events.length + ' events', events: f.events, labels: f.labels }))
    .concat(ws.runs.filter(r => r.events.length).map(r => ({ id: r.id, title: (r.kind === 'import' ? (r.source.provenance === 'replay' ? 'Replay: ' : 'Imported: ') + r.source.fileName.slice(0, 30) : 'Run: ' + r.scenarioTitle.slice(0, 30)) + ' · ' + r.events.length + ' events', events: r.events, labels: r.labels })));
}
function testRule(rule, ds) {
  const rows = ds.events.map(e => { const o = PL.evaluateRule(rule, e); return { id: e.id, e, r: o.r, outOfScope: o.outOfScope, trace: o.trace }; });
  return { rows, m: PL.metrics(rows, ds.labels), labels: ds.labels };
}
function ruleFor(target, r) { if (target === 'draft') return r.draft; const v = r.versions.find(v => 'v' + v.version === target); return v ? v.rule : null; }
function renderDetection() {
  const root = $('#p-detection'), r = curRule(), d = ui.det;
  if (!r) return fill(root, h('h1', null, 'Detection Studio'), h('button', { class: 'pri', onclick: newRule }, 'New rule'));
  const dr = r.draft;
  const ds = datasets();
  if (!ds.some(x => x.id === d.dataset)) d.dataset = 'fx-train';
  fill(root,
    h('h1', null, 'Detection Studio'),
    h('div', { class: 'split3' },
      h('div', { class: 'col' },
        h('div', { class: 'row' }, h('button', { class: 'pri', onclick: newRule }, 'New rule'), h('button', { onclick: dupRule }, 'Duplicate')),
        h('div', { class: 'rlist', role: 'group', 'aria-label': 'Rules' }, ws.rules.map(x => h('button', { 'aria-pressed': String(x.id === r.id), onclick: () => { d.ruleId = x.id; d.result = null; d.cmp = null; d.target = 'draft'; renderDetection(); } },
          h('div', null, x.draft.title || '(untitled)'), h('div', { class: 'small mut' }, (latest(x) ? 'v' + latest(x).version : 'no saved version') + ' · ' + (x.enabled ? 'enabled' : 'disabled') + (draftChanged(x) ? ' · draft edited' : '')))))),
      h('div', { class: 'pane' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('h2', { style: 'margin:0' }, 'Rule editor'), h('span', { id: 'drafttag', class: 'tag' })),
        h('div', { class: 'fld' }, h('label', { for: 'rtitle' }, 'Title'), h('input', { id: 'rtitle', value: dr.title, maxlength: '80', oninput: e => editDraft(x => { x.title = e.target.value; }) })),
        h('div', { class: 'fld' }, h('label', { for: 'rdesc' }, 'Description'), h('textarea', { id: 'rdesc', rows: '2', maxlength: '500', oninput: e => editDraft(x => { x.description = e.target.value; }) }, dr.description)),
        h('div', { class: 'row' },
          h('div', { class: 'fld' }, h('label', { for: 'rsev' }, 'Severity'), h('select', { id: 'rsev', onchange: e => editDraft(x => { x.severity = e.target.value; }) }, PL.SEVERITIES.map(s => opt(s, s, s === dr.severity)))),
          h('fieldset', { class: 'fld', style: 'border:0;padding:0;margin:0 0 8px' }, h('legend', { class: 'small mut' }, 'Event scope'), h('div', { class: 'row' }, [[1, 'Process (1)'], [3, 'Network (3)'], [11, 'File (11)'], [13, 'Registry (13)'], [22, 'DNS (22)']].map(([id, t]) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: dr.eventIds.includes(id), onchange: e => editDraft(x => { x.eventIds = e.target.checked ? [...new Set([...x.eventIds, id])].sort((a, b) => a - b) : x.eventIds.filter(y => y !== id); }) }), t))))),
        h('fieldset', { class: 'fld', style: 'border:0;padding:0;margin:0 0 8px' }, h('legend', { class: 'small mut' }, 'ATT&CK tags'), h('div', { class: 'row' }, PL.ATTACK.techniques.map(t => h('label', { class: 'chk', title: t.name }, h('input', { type: 'checkbox', checked: dr.attack.includes(t.id), onchange: e => editDraft(x => { x.attack = e.target.checked ? [...new Set([...x.attack, t.id])] : x.attack.filter(y => y !== t.id); }) }), t.id)))),
        h('h3', { class: 'sec' }, 'Logic'),
        h('p', { class: 'small mut' }, 'A missing field makes a condition unknown, not false. AND is false if any part is false, otherwise unknown if any part is unknown. OR is true if any part is true, otherwise unknown if any part is unknown. NOT keeps unknown as unknown. "exists" is always true or false.'),
        h('div', { id: 'builder' }, groupView(dr.root, [], 0)),
        h('h3', { class: 'sec' }, 'Read-only logic view'), h('pre', { id: 'logic' }),
        h('div', { class: 'fld sec' }, h('label', { for: 'rfp' }, 'False-positive notes'), h('textarea', { id: 'rfp', rows: '2', maxlength: '500', oninput: e => editDraft(x => { x.fpNotes = e.target.value; }) }, dr.fpNotes)),
        h('div', { id: 'rerr' }),
        h('div', { class: 'row sec' },
          h('button', { class: 'pri', onclick: saveRuleVersion }, 'Save as v' + ((latest(r) ? latest(r).version : 0) + 1)),
          h('button', { onclick: revertDraft, disabled: !latest(r) }, 'Discard draft edits'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'renabled', checked: r.enabled, onchange: e => { r.enabled = e.target.checked; save(); toast(r.enabled ? 'Enabled. New runs pin its latest saved version.' : 'Disabled. New runs will not use it.'); renderDetection(); } }), 'Enabled for new runs'),
          h('button', { class: 'warn', onclick: deleteRule }, 'Delete rule')),
        h('p', { class: 'small mut' }, 'Edits stay in the draft until saved. Saved versions never change, and each run keeps the exact version it started with.'),
        h('h3', { class: 'sec' }, 'Saved versions'),
        r.versions.length ? h('ul', { class: 'small' }, r.versions.slice().reverse().map(v => h('li', null, 'v' + v.version + ' · ' + new Date(v.savedAt).toLocaleString() + ' · ', h('span', { class: 'mono' }, PL.describeLogic(v.rule.root).replace(/\s+/g, ' ').slice(0, 120))))) : h('p', { class: 'small mut' }, 'None yet.')),
      h('div', { class: 'col third' },
        h('div', { class: 'pane' }, h('h2', null, 'Live preview'), h('p', { class: 'small mut' }, 'Draft against the training fixture, as you edit.'), h('div', { id: 'preview' })),
        h('div', { class: 'pane' }, h('h2', null, 'Rule test'),
          h('div', { class: 'fld' }, h('label', { for: 'dds' }, 'Labeled dataset'), h('select', { id: 'dds', onchange: e => { d.dataset = e.target.value; d.result = null; renderDetection(); } }, ds.map(x => opt(x.id, x.title, x.id === d.dataset)))),
          h('div', { class: 'fld' }, h('label', { for: 'dtg' }, 'Rule to test'), h('select', { id: 'dtg', onchange: e => { d.target = e.target.value; d.result = null; renderDetection(); } }, opt('draft', 'Current draft', d.target === 'draft'), r.versions.map(v => opt('v' + v.version, 'Saved v' + v.version, d.target === 'v' + v.version)))),
          h('button', { class: 'pri', id: 'runtest', onclick: runTest }, 'Run test'),
          h('div', { id: 'testout' }, d.result ? testView(d.result) : null)),
        h('div', { class: 'pane' }, h('h2', null, 'Compare versions'),
          r.versions.length < 1 ? h('p', { class: 'small mut' }, 'Save a version first.') : [
            h('div', { class: 'row' },
              h('select', { id: 'cmpA', 'aria-label': 'First rule version' }, r.versions.map(v => opt('v' + v.version, 'v' + v.version, ('v' + v.version) === (d.cmpA || 'v1'))), opt('draft', 'draft', d.cmpA === 'draft')),
              h('span', null, 'vs'),
              h('select', { id: 'cmpB', 'aria-label': 'Second rule version' }, r.versions.map(v => opt('v' + v.version, 'v' + v.version, ('v' + v.version) === (d.cmpB || 'v' + latest(r).version))), opt('draft', 'draft', d.cmpB === 'draft')),
              h('button', { onclick: compare }, 'Compare')),
            d.cmp ? cmpView(d.cmp) : null]),
        h('div', { class: 'pane' }, h('h2', null, 'Sigma export (subset)'),
          h('p', { class: 'small mut' }, 'Read-only translation of the supported subset. Anything that does not map cleanly is listed instead of guessed.'),
          h('div', { class: 'row' }, h('label', { for: 'sgv' }, 'Version'), h('select', { id: 'sgv', onchange: e => { d.sigma = e.target.value; renderDetection(); } }, r.versions.map(v => opt('v' + v.version, 'Saved v' + v.version, sigmaTarget(r) === 'v' + v.version)), opt('draft', 'Current draft', sigmaTarget(r) === 'draft'))),
          sigmaView(r)))));
  updateLogicText(); updatePreview(); updateDraftTag();
}
function updateDraftTag() { const r = curRule(), t = $('#drafttag'); if (t) t.textContent = draftChanged(r) ? 'Draft has unsaved edits' : 'Draft matches v' + latest(r).version; }
function updateLogicText() {
  const r = curRule(), el = $('#logic'), er = $('#rerr'); if (!el) return;
  const errs = PL.validateRule(r.draft);
  el.textContent = (r.draft.eventIds.length ? 'WHERE EventID in [' + r.draft.eventIds.join(', ') + ']\n' : '') + (errs.some(e => /Empty|needs a value/.test(e)) ? '(incomplete) ' : '') + PL.describeLogic(r.draft.root);
  fill(er, errs.length ? h('div', { class: 'valbox err' }, 'Cannot save yet:', h('ul', null, errs.map(e => h('li', null, e)))) : null);
}
function updatePreview() {
  const el = $('#preview'); if (!el) return;
  const r = curRule();
  if (PL.validateRule(r.draft).length) return fill(el, h('p', { class: 'small unk' }, 'Complete the rule to preview it.'));
  const res = FIX[0].events.map(e => PL.evaluateRule(r.draft, e).r);
  const c = { T: 0, F: 0, U: 0 }; res.forEach(x => c[x]++);
  fill(el, h('div', { class: 'row mono' }, h('span', { class: 't-T' }, TRUTH.T + ': ' + c.T), h('span', { class: 't-F' }, TRUTH.F + ': ' + c.F), h('span', { class: 't-U' }, TRUTH.U + ': ' + c.U)));
}
function groupView(g, path, depth) {
  return h('div', { class: 'grp', role: 'group', 'aria-label': (path.length ? 'Nested ' : '') + g.op + ' group' },
    h('div', { class: 'row' },
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!g.negate, onchange: e => editDraft(x => { nodeAt(x.root, path).negate = e.target.checked; }) }), 'NOT'),
      h('select', { 'aria-label': 'Group operator', onchange: e => editDraft(x => { nodeAt(x.root, path).op = e.target.value; }) }, opt('AND', 'AND: all must match', g.op === 'AND'), opt('OR', 'OR: any can match', g.op === 'OR')),
      h('button', { class: 'sm', onclick: () => editDraft(x => { nodeAt(x.root, path).children.push({ type: 'cond', field: 'Image', op: 'endswith', value: '', caseSensitive: false, negate: false }); }, true) }, '+ Condition'),
      depth < PL.LIMITS.maxDepth - 1 ? h('button', { class: 'sm', onclick: () => editDraft(x => { nodeAt(x.root, path).children.push({ type: 'group', op: 'OR', negate: false, children: [{ type: 'cond', field: 'ParentImage', op: 'endswith', value: '', caseSensitive: false, negate: false }] }); }, true) }, '+ Group') : null,
      path.length ? h('button', { class: 'sm warn', onclick: () => editDraft(x => { nodeAt(x.root, path.slice(0, -1)).children.splice(path[path.length - 1], 1); }, true) }, 'Remove group') : null),
    g.children.length ? null : h('p', { class: 'small unk' }, 'Empty group: add a condition.'),
    g.children.map((c, i) => c.type === 'group' ? groupView(c, path.concat(i), depth + 1) : condView(c, path.concat(i))));
}
function condView(c, path) {
  const isEx = c.op === 'exists';
  return h('div', { class: 'cond' },
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!c.negate, onchange: e => editDraft(x => { nodeAt(x.root, path).negate = e.target.checked; }) }), 'NOT'),
    h('select', { 'aria-label': 'Field', onchange: e => editDraft(x => { nodeAt(x.root, path).field = e.target.value; }) }, Object.keys(PL.FIELDS).map(f => opt(f, f, f === c.field))),
    h('select', { 'aria-label': 'Operator', onchange: e => editDraft(x => { nodeAt(x.root, path).op = e.target.value; }, true) }, Object.entries(PL.OPERATORS).map(([k, t]) => opt(k, t, k === c.op))),
    isEx ? h('span', { class: 'small mut' }, '(no value needed)') : h('input', { type: 'text', 'aria-label': 'Value', value: c.value || '', maxlength: String(PL.LIMITS.maxValue), placeholder: PL.NUMERIC_OPS.includes(c.op) ? 'number' : 'text to compare', oninput: e => editDraft(x => { nodeAt(x.root, path).value = e.target.value; }) }),
    isEx || PL.NUMERIC_OPS.includes(c.op) ? null : h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!c.caseSensitive, onchange: e => editDraft(x => { nodeAt(x.root, path).caseSensitive = e.target.checked; }) }), 'Case-sensitive'),
    h('button', { class: 'sm warn', 'aria-label': 'Remove condition on ' + c.field, onclick: () => editDraft(x => { nodeAt(x.root, path.slice(0, -1)).children.splice(path[path.length - 1], 1); }, true) }, 'Remove'));
}
function saveRuleVersion() {
  const r = curRule(), errs = PL.validateRule(r.draft);
  if (errs.length) { updateLogicText(); return toast('Cannot save: ' + errs[0], 'e'); }
  if (!draftChanged(r)) return toast('No changes since v' + latest(r).version + '.', 'w');
  const v = (latest(r) ? latest(r).version : 0) + 1;
  r.versions.push({ version: v, savedAt: nowISO(), rule: clone(r.draft) });
  save(true); toast('Saved v' + v + '. Runs that already started keep the version they pinned.'); renderDetection();
}
function revertDraft() { const r = curRule(); r.draft = clone(latest(r).rule); save(); ui.det.result = null; renderDetection(); toast('Draft reset to v' + latest(r).version + '.'); }
function newRule() {
  if (ws.rules.length >= PL.LIMITS.maxRules) return toast('Rule limit reached.', 'w');
  const id = uid('rule');
  ws.rules.push({ id, enabled: true, draft: { title: 'New rule', description: '', severity: 'low', attack: [], eventIds: [1], fpNotes: '', root: { type: 'group', op: 'AND', negate: false, children: [{ type: 'cond', field: 'Image', op: 'endswith', value: '', caseSensitive: false, negate: false }] } }, versions: [] });
  ui.det.ruleId = id; ui.det.result = null; ui.det.cmp = null; ui.det.target = 'draft'; save(); renderDetection(); const t = $('#rtitle'); if (t) { t.focus(); t.select(); }
}
function dupRule() {
  const r = curRule(); if (!r) return;
  const id = uid('rule'); const d = clone(r.draft); d.title = (d.title + ' (copy)').slice(0, 80);
  ws.rules.push({ id, enabled: false, draft: d, versions: [] }); ui.det.ruleId = id; ui.det.result = null; ui.det.cmp = null; ui.det.target = 'draft'; save(); renderDetection(); toast('Duplicated as a disabled draft.');
}
async function deleteRule() {
  const r = curRule();
  if (!(await confirmBox('Delete "' + r.draft.title + '"?', 'All its saved versions are removed. Past runs keep their own pinned copy, so their alerts stay explainable.', 'Delete', true))) return;
  ws.rules = ws.rules.filter(x => x !== r); ui.det.ruleId = ws.rules[0] ? ws.rules[0].id : null; ui.det.result = null; save(); renderDetection();
}
function runTest() {
  const r = curRule(), d = ui.det, rule = ruleFor(d.target, r), ds = datasets().find(x => x.id === d.dataset);
  const errs = PL.validateRule(rule);
  if (errs.length) return toast('Cannot test: ' + errs[0], 'e');
  d.result = Object.assign(testRule(rule, ds), { dsTitle: ds.title, target: d.target === 'draft' ? 'draft' : d.target });
  d.filter = 'all'; d.open = null;
  progress('tested');
  if (d.target !== 'draft') {
    const m = d.result.m;
    ws.evaluations.push({ id: uid('eval'), ruleId: r.id, ruleTitle: rule.title, version: Number(d.target.slice(1)), datasetId: ds.id, datasetTitle: ds.title, at: nowISO(), attack: rule.attack.slice(),
      tp: m.tp, fp: m.fp, tn: m.tn, fn: m.fn, incPos: m.incPos, incNeg: m.incNeg, n: m.n });
    if (ws.evaluations.length > 500) ws.evaluations.splice(0, ws.evaluations.length - 500);
    save();
  }
  fill($('#testout'), testView(d.result));
  toast('Tested ' + (d.target === 'draft' ? 'the draft' : d.target) + ' on ' + ds.events.length + ' events.' + (d.target === 'draft' ? ' Draft results are not recorded as evidence; test a saved version for that.' : ' Recorded as coverage evidence.'));
}
function outcome(row, labels) { const l = labels[row.id]; if (row.r === 'U') return 'Inconclusive'; if (l === 'suspicious') return row.r === 'T' ? 'TP' : 'FN'; if (l === 'benign') return row.r === 'T' ? 'FP' : 'TN'; return 'Unlabeled'; }
function testView(res) {
  const m = res.m, d = ui.det;
  const frac = (a, b) => b ? a + ' / ' + b : '0 / 0';
  const rows = res.rows.filter(x => d.filter === 'all' || outcome(x, res.labels) === d.filter);
  return h('div', { class: 'sec' },
    h('p', { class: 'small mut' }, 'Tested ' + res.target + ' on ' + res.dsTitle + '. Unit: one event. Positive = labeled modeled-suspicious.'),
    h('div', { class: 'cm', role: 'table', 'aria-label': 'Confusion matrix' },
      h('div', { class: 'h' }), h('div', { class: 'h' }, 'Labeled suspicious'), h('div', { class: 'h' }, 'Labeled benign'),
      h('div', { class: 'h' }, 'Rule true'), h('div', null, h('b', { class: 't-T' }, m.tp), 'TP · true positive'), h('div', null, h('b', { class: 'err' }, m.fp), 'FP · false positive'),
      h('div', { class: 'h' }, 'Rule false'), h('div', null, h('b', { class: 'unk' }, m.fn), 'FN · missed'), h('div', null, h('b', null, m.tn), 'TN · correctly quiet'),
      h('div', { class: 'h' }, 'Unknown'), h('div', null, h('b', { class: 'unk' }, m.incPos), 'inconclusive'), h('div', null, h('b', { class: 'unk' }, m.incNeg), 'inconclusive')),
    h('div', { class: 'metrics' },
      h('div', null, h('b', null, fmtPct(m.precision)), 'Precision · ' + frac(m.tp, m.tp + m.fp)),
      h('div', null, h('b', null, fmtPct(m.recall)), 'Recall · ' + frac(m.tp, m.tp + m.fn)),
      h('div', null, h('b', null, fmtPct(m.f1)), 'F1')),
    h('p', { class: 'small mut', style: 'margin-top:6px' }, m.evaluated + ' events decided, ' + m.inconclusive + ' inconclusive (missing data, kept out of the rates), ' + m.n + ' labeled in total. N/A means the denominator is zero. Synthetic teaching metric, not production effectiveness.'),
    h('div', { class: 'row', style: 'margin:8px 0' }, ['all', 'TP', 'FP', 'FN', 'TN', 'Inconclusive'].map(f => h('button', { class: 'sm', 'aria-pressed': String(d.filter === f), onclick: () => { d.filter = f; d.open = null; fill($('#testout'), testView(res)); } }, f === 'all' ? 'All' : f))),
    h('div', { class: 'tbl', style: 'max-height:320px' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Outcome'), h('th', null, 'Event'), h('th', null, 'Result'))),
      h('tbody', null, rows.slice(0, 300).map(x => [
        h('tr', { tabindex: '0', onclick: () => { d.open = d.open === x.id ? null : x.id; fill($('#testout'), testView(res)); }, onkeydown: k => { if (k.key === 'Enter') { d.open = d.open === x.id ? null : x.id; fill($('#testout'), testView(res)); } } },
          h('td', null, outcome(x, res.labels)), h('td', { class: 'mono' }, '#' + x.e.seq + ' ' + x.e.host + ' ID' + x.e.event_id + ' ' + shortName(x.e)), h('td', { class: 't-' + x.r }, TRUTH[x.r] + (x.outOfScope ? ' (out of scope)' : ''))),
        d.open === x.id ? h('tr', null, h('td', { colspan: '3' }, traceView(x.trace, x.outOfScope))) : null])))));
}
function traceView(trace, oos) {
  if (oos) return h('p', { class: 'small mut' }, 'Event type is outside the rule scope, so the rule does not apply (false).');
  return h('table', null, h('tbody', null, trace.map(t => h('tr', null,
    h('td', { style: 'padding-left:' + (8 + t.depth * 16) + 'px', class: 'mono' }, t.kind === 'group' ? (t.negate ? 'NOT ' : '') + t.op + ' group' : (t.negate ? 'NOT ' : '') + t.field + ' ' + PL.OPERATORS[t.op] + (t.op === 'exists' ? '' : ' "' + t.value + '"')),
    h('td', { class: 'mono' }, t.kind === 'cond' ? (t.actual === null ? 'field missing' : String(t.actual)) : ''),
    h('td', { class: 't-' + t.r }, TRUTH[t.r])))));
}
function compare() {
  const r = curRule(), d = ui.det, a = $('#cmpA').value, b = $('#cmpB').value;
  d.cmpA = a; d.cmpB = b;
  const ds = datasets().find(x => x.id === d.dataset);
  const ra = ruleFor(a, r), rb = ruleFor(b, r);
  if (PL.validateRule(ra).length || PL.validateRule(rb).length) return toast('Both sides must be complete rules.', 'e');
  const A = testRule(ra, ds), B = testRule(rb, ds);
  const changed = A.rows.filter((x, i) => x.r !== B.rows[i].r).length;
  d.cmp = { a, b, A: A.m, B: B.m, changed, ds: ds.title };
  renderDetection();
}
function cmpView(c) {
  const rows = [['TP', 'tp'], ['FP', 'fp'], ['FN', 'fn'], ['TN', 'tn'], ['Inconclusive', 'inconclusive']].map(([t, k]) => [t, c.A[k], c.B[k]])
    .concat([['Precision', fmtPct(c.A.precision), fmtPct(c.B.precision)], ['Recall', fmtPct(c.A.recall), fmtPct(c.B.recall)], ['F1', fmtPct(c.A.f1), fmtPct(c.B.f1)]]);
  return h('div', { class: 'sec' }, h('p', { class: 'small mut' }, 'On ' + c.ds + '. ' + c.changed + ' events changed outcome.'),
    h('table', null, h('thead', null, h('tr', null, h('th', null, 'Metric'), h('th', null, c.a), h('th', null, c.b))), h('tbody', null, rows.map(([t, x, y]) => h('tr', null, h('td', null, t), h('td', { class: 'mono' }, x), h('td', { class: 'mono' + (String(x) !== String(y) ? ' unk' : '') }, y))))));
}

// ---------- alerts ----------
function allAlerts() { const out = []; ws.runs.forEach(run => run.alerts.forEach(a => out.push({ a, run }))); return out; }
function renderAlerts() {
  const root = $('#p-alerts'), u = ui.al;
  const list = allAlerts().filter(({ a, run }) => (!u.run || run.id === u.run) && (!u.disp || a.disposition === u.disp));
  const selected = allAlerts().find(x => x.a.id === u.sel);
  const keepFocus = document.activeElement && document.activeElement.id;
  fill(root,
    h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h1', { style: 'margin:0 12px 0 0' }, 'Alerts'),
      h('select', { id: 'arun', 'aria-label': 'Run', onchange: e => { u.run = e.target.value; renderAlerts(); } }, opt('', 'All runs', !u.run), ws.runs.map(r => opt(r.id, r.scenarioTitle.slice(0, 40) + ' · ' + new Date(r.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), u.run === r.id))),
      h('select', { id: 'adisp', 'aria-label': 'Disposition', onchange: e => { u.disp = e.target.value; renderAlerts(); } }, opt('', 'Any disposition', !u.disp), PL.DISPOSITIONS.map(x => opt(x, x, u.disp === x)))),
    h('div', { class: 'split', style: 'grid-template-columns:minmax(260px,.8fr) minmax(0,1.6fr)' },
      h('div', { class: 'alist tbl', style: 'padding:8px' }, list.length ? list.slice(0, 300).map(({ a, run }) => {
        const ev = run.events.find(e => e.id === a.event_ids[0]);
        return h('button', { 'aria-pressed': String(a.id === u.sel), onclick: () => { u.sel = a.id; renderAlerts(); const p = $('#alertpane'); if (p) p.focus(); } },
          h('div', null, h('span', { class: 'sev-' + a.severity }, '▲ ' + a.severity), ' · ' + a.rule_title + ' v' + a.rule_version),
          h('div', { class: 'small mut mono' }, (ev ? ev.host + ' · ' + vtime(ev.timestamp) + ' · ' + shortName(ev) : '') + ' · ' + a.disposition + (run.kind === 'import' ? ' · ' + (run.source.provenance === 'replay' ? 'replay' : 'imported') : '')));
      }) : h('p', { class: 'mut', style: 'padding:6px' }, ws.runs.length ? 'No alerts match. Alerts appear when an enabled rule with a saved version matches an event during a run.' : 'No runs yet. Run a scenario in Scenario Studio first.')),
      h('div', { class: 'pane', id: 'alertpane', tabindex: '-1' }, selected ? alertDetail(selected.a, selected.run) : h('p', { class: 'mut' }, 'Select an alert to see why it fired, the exact event, the pinned rule version and the evidence around it.'))));
  if (keepFocus) { const k = document.getElementById(keepFocus); if (k) k.focus(); }
}
function alertDetail(a, run) {
  const ev = run.events.find(e => e.id === a.event_ids[0]);
  const pin = run.pinned.find(p => p.ruleId === a.rule_id && p.version === a.rule_version);
  const ruleNow = ws.rules.find(r => r.id === a.rule_id);
  const lv = ruleNow && latest(ruleNow);
  const near = ev ? run.events.filter(e => e.host === ev.host && Math.abs(Date.parse(e.timestamp) - Date.parse(ev.timestamp)) <= 120000) : [];
  const L = ev ? lineage(run, ev) : null;
  const relIds = L ? new Set([...L.anc, ...L.children, ...L.same].map(e => e.id)) : new Set();
  const openEv = e => { ui.tel.runId = run.id; ui.tel.selEvent = e.id; ui.tel.frozen = null; ui.tel.q = ''; ui.tel.eid = ''; ui.tel.host = ''; ui.tel.node = ''; go('telemetry'); };
  return h('div', null,
    h('h2', null, a.rule_title + ' v' + a.rule_version),
    h('p', { class: 'small' }, h('span', { class: 'sev-' + a.severity }, '▲ ' + a.severity), ' · ' + (ev ? ev.host + ' · ' + ev.timestamp : '') + ' · run ' + run.id),
    h('p', { class: 'unk small' }, 'A rule match is not proof of malicious intent. Decide the disposition from the evidence, and record benign explanations too.'),
    run.kind === 'import' ? provBanner(run) : null,
    h('div', { class: 'row sec' },
      h('div', { class: 'fld' }, h('label', { for: 'adsel' }, 'Disposition'), h('select', { id: 'adsel', onchange: e => { a.disposition = e.target.value; save(); toast('Disposition set to "' + a.disposition + '".'); renderAlerts(); } }, PL.DISPOSITIONS.map(x => opt(x, x, a.disposition === x)))),
      ev ? h('button', { onclick: () => openEv(ev) }, 'Open event in Telemetry Explorer') : null),
    h('div', { class: 'fld' }, h('label', { for: 'anotes' }, 'Analyst notes'), h('textarea', { id: 'anotes', rows: '3', maxlength: '2000', placeholder: 'Hypothesis, benign alternatives, recommendation', oninput: e => { a.notes = e.target.value; save(); } }, a.notes)),
    caseSection(a, run),
    h('div', { class: 'sec' }, h('h3', null, 'Why it fired'), traceView(a.trace, false)),
    h('div', { class: 'sec' }, h('h3', null, 'Pinned rule version'),
      pin ? [h('pre', null, (pin.rule.eventIds.length ? 'WHERE EventID in [' + pin.rule.eventIds.join(', ') + ']\n' : '') + PL.describeLogic(pin.rule.root)),
        h('p', { class: 'small mut' }, 'ATT&CK tags: ' + (pin.rule.attack.join(', ') || 'none') + '. False-positive notes: ' + (pin.rule.fpNotes || 'none').replace(/\.$/, '') + '.'),
        h('p', { class: 'small ' + (lv && lv.version !== a.rule_version ? 'unk' : 'mut') }, !ruleNow ? 'This rule has since been deleted; the run kept its own copy.' : lv && lv.version !== a.rule_version ? 'The rule is now at v' + lv.version + '. This alert keeps v' + a.rule_version + ', the version pinned when the run started.' : 'This is still the latest saved version.')] : h('p', { class: 'err' }, 'Pinned rule copy missing.')),
    ev ? h('div', { class: 'sec' }, h('h3', null, 'Linked event'), eventDetail(run, ev, { labels: false, onPick: openEv })) : h('p', { class: 'err' }, 'Linked event missing.'),
    ev ? h('div', { class: 'sec' }, h('h3', null, 'Same-host timeline (±2 virtual minutes)'), h('p', { class: 'small mut' }, 'Nearness in time is context, not proof of cause.'),
      h('table', null, h('tbody', null, near.map(e => h('tr', { class: e.id === ev.id ? 'sel' : '' }, h('td', { class: 'mono' }, vtime(e.timestamp)), h('td', { class: 'mono' }, 'ID' + e.event_id + ' ' + shortName(e)),
        h('td', { class: 'small' }, e.id === ev.id ? 'alerted event' : relIds.has(e.id) ? 'linked by process GUID' : ''), h('td', null, h('button', { class: 'sm', onclick: () => openEv(e) }, 'Open'))))))) : null);
}

// ---------- Sigma export pane ----------
function sigmaTarget(r) { const d = ui.det; if (d.sigma && (d.sigma === 'draft' || r.versions.some(v => 'v' + v.version === d.sigma))) return d.sigma; return latest(r) ? 'v' + latest(r).version : 'draft'; }
function sigmaView(r) {
  const t = sigmaTarget(r), v = t === 'draft' ? null : r.versions.find(x => 'v' + x.version === t);
  const rule = v ? v.rule : r.draft;
  const out = PL.toSigma(rule, { ruleId: r.id, version: v ? v.version : 0, savedAt: v ? v.savedAt : nowISO() });
  if (!out.yaml) return h('div', { class: 'valbox err', id: 'sigmaout', role: 'status' }, 'Not exportable as Sigma:', h('ul', null, out.unsupported.map(u => h('li', null, u))));
  const file = (rule.title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'rule') + (v ? '_v' + v.version : '_draft') + '.yml';
  return h('div', { id: 'sigmaout' },
    out.warnings.length ? h('ul', { class: 'small unk' }, out.warnings.map(w => h('li', null, w))) : null,
    h('pre', { id: 'sigmayaml', tabindex: '0', 'aria-label': 'Sigma YAML' }, out.yaml),
    h('div', { class: 'row', style: 'margin-top:8px' },
      h('button', { onclick: () => exportText(file, out.yaml) }, dl ? 'Download .yml' : 'Copy YAML'),
      dl ? h('button', { onclick: async () => { try { await navigator.clipboard.writeText(out.yaml); toast('YAML copied.'); } catch (e) { toast('Clipboard blocked. Select the text above and copy it.', 'w'); } } }, 'Copy YAML') : null),
    h('p', { class: 'small mut' }, 'Checked against pySigma in this project’s tests for the supported subset. It is not claimed to be fully Sigma-compliant, and a teaching rule is not a production detection.'));
}

// ---------- SOC cases ----------
const findAlert = ref => { const run = ws.runs.find(r => r.id === ref.runId); const a = run && run.alerts.find(x => x.id === ref.alertId); return a ? { a, run } : null; };
const casesWith = a => ws.cases.filter(c => c.alertRefs.some(x => x.alertId === a.id && x.runId === a.run_id));
function newCase(ref, title) {
  if (ws.cases.length >= 100) { toast('Case limit reached.', 'w'); return null; }
  const c = { id: uid('case'), title: (title || 'New case').slice(0, 120), status: 'open', hypothesis: '', alternatives: '', recommendation: '', notes: '', alertRefs: ref ? [ref] : [], createdAt: nowISO(), updatedAt: nowISO() };
  ws.cases.unshift(c); save(true); return c;
}
function caseSection(a, run) {
  const inCases = casesWith(a);
  const others = ws.cases.filter(c => !inCases.includes(c));
  return h('div', { class: 'sec' }, h('h3', null, 'Case'),
    inCases.length ? h('p', { class: 'small' }, 'In ', inCases.map((c, i) => [i ? ', ' : '', h('a', { href: '#cases', onclick: () => { ui.cs.sel = c.id; ui.cs.node = null; } }, c.title)])) : h('p', { class: 'small mut' }, 'Not in a case yet.'),
    h('div', { class: 'row' },
      h('select', { id: 'acase', 'aria-label': 'Case to add this alert to' }, opt('_new', 'New case from this alert'), others.map(c => opt(c.id, c.title))),
      h('button', { id: 'acaseB', onclick: () => {
        const v = $('#acase').value, ref = { runId: run.id, alertId: a.id };
        let c;
        if (v === '_new') c = newCase(ref, a.rule_title + ' on ' + ((run.events.find(e => e.id === a.event_ids[0]) || {}).host || 'host'));
        else { c = ws.cases.find(x => x.id === v); c.alertRefs.push(ref); c.updatedAt = nowISO(); save(true); }
        if (!c) return;
        toast('Alert added to case "' + c.title + '".'); renderAlerts();
      } }, 'Add to case')));
}
function caseEvidence(c) {
  const byRun = new Map();
  for (const ref of c.alertRefs) { const f = findAlert(ref); if (!f) continue; if (!byRun.has(f.run.id)) byRun.set(f.run.id, { run: f.run, eventIds: [] }); byRun.get(f.run.id).eventIds.push(...f.a.event_ids); }
  return [...byRun.values()];
}
function svgEl(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (v === null || v === undefined || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
function graphView(g) {
  if (!g.nodes.length) return h('p', { class: 'mut small' }, 'Add alerts to see their process graph.');
  const NW = 210, NH = 54, GX = 250, GY = 72;
  const rows = {}; const pos = {};
  g.nodes.slice().sort((a, b) => a.runId.localeCompare(b.runId) || a.depth - b.depth || a.guid.localeCompare(b.guid)).forEach(n => { rows[n.depth] = (rows[n.depth] || 0) + 1; pos[n.key] = { x: 20 + n.depth * GX, y: 20 + (rows[n.depth] - 1) * GY }; });
  const W = 40 + Math.max(...Object.values(pos).map(p => p.x)) + NW, H = 40 + Math.max(...Object.values(pos).map(p => p.y)) + NH;
  const hi = ui.cs.node && g.nodes.some(n => n.key === ui.cs.node) ? PL.traceSet(g, ui.cs.node) : null;
  const svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Evidence process graph', class: 'egraph' },
    svgEl('defs', null, svgEl('marker', { id: 'garr', viewBox: '0 0 10 10', refX: '10', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto' }, svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#7c8799' }))),
    g.edges.map(e => { const a = pos[e.from], b = pos[e.to]; const on = hi && hi.has(e.from) && hi.has(e.to);
      return svgEl('path', { d: 'M' + (a.x + NW) + ',' + (a.y + NH / 2) + ' C' + (a.x + NW + 30) + ',' + (a.y + NH / 2) + ' ' + (b.x - 30) + ',' + (b.y + NH / 2) + ' ' + b.x + ',' + (b.y + NH / 2), class: 'gedge' + (on ? ' on' : ''), 'marker-end': 'url(#garr)' }); }),
    g.nodes.map(n => {
      const p = pos[n.key], img = n.image ? n.image.split('\\').pop() : 'image unknown';
      const cls = 'gnode' + (n.observed ? '' : ' unobs') + (n.seed ? ' seed' : '') + (ui.cs.node === n.key ? ' sel' : '') + (hi && !hi.has(n.key) ? ' dim' : '');
      const pick = () => { ui.cs.node = ui.cs.node === n.key ? null : n.key; renderCases(); const f = document.querySelector('[data-gkey="' + CSS.escape(n.key) + '"]'); if (f) f.focus(); };
      return svgEl('g', { class: cls, transform: 'translate(' + p.x + ',' + p.y + ')', tabindex: '0', role: 'button', 'data-gkey': n.key,
        'aria-label': img + (n.observed ? '' : ', not observed in telemetry') + (n.seed ? ', alerted' : '') + ', ' + n.guid + '. Press Enter to trace.',
        onclick: pick, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } } },
        svgEl('rect', { width: NW, height: NH, rx: '7' }),
        svgEl('text', { x: '10', y: '20', class: 'gt' }, (n.seed ? '▲ ' : '') + img),
        svgEl('text', { x: '10', y: '38', class: 'gs' }, n.observed ? n.host + ' · ' + n.guid.split('-').pop() + ' · ' + n.eventIds.length + ' ev' : 'not observed · ' + n.guid.split('-').pop()));
    }));
  return h('div', { class: 'scroll gwrap' }, svg);
}
function renderCases() {
  const root = $('#p-cases'), u = ui.cs;
  const c = ws.cases.find(x => x.id === u.sel) || ws.cases[0] || null;
  if (c) u.sel = c.id;
  const keep = document.activeElement && document.activeElement.id;
  const setF = (k, v) => { c[k] = v; c.updatedAt = nowISO(); save(); };
  let body;
  if (!c) body = h('div', { class: 'pane' }, h('p', null, 'No cases yet. Open an alert and choose "Add to case", or start an empty case here.'), h('button', { onclick: () => go('alerts') }, 'Go to Alerts'));
  else {
    const items = caseEvidence(c), g = PL.evidenceGraph(items);
    const selNode = g.nodes.find(n => n.key === u.node);
    const evKeys = new Set(g.nodes.flatMap(n => n.eventIds.map(id => n.runId + '|' + id)));
    const alerted = new Set(items.flatMap(it => it.eventIds.map(id => it.run.id + '|' + id)));
    const timeline = [];
    for (const it of items) for (const e of it.run.events) if (evKeys.has(it.run.id + '|' + e.id) || alerted.has(it.run.id + '|' + e.id)) timeline.push({ run: it.run, e });
    timeline.sort((a, b) => a.run.id.localeCompare(b.run.id) || a.e.offset - b.e.offset);
    const openEv = (run, e) => { Object.assign(ui.tel, { runId: run.id, selEvent: e.id, frozen: null, q: '', eid: '', host: '', node: '' }); go('telemetry'); };
    body = h('div', { class: 'col' },
      h('div', { class: 'pane' },
        h('div', { class: 'row' },
          h('div', { class: 'fld', style: 'flex:1' }, h('label', { for: 'ctitle' }, 'Case title'), h('input', { id: 'ctitle', value: c.title, maxlength: '120', oninput: e => { if (e.target.value.trim()) setF('title', e.target.value); } })),
          h('div', { class: 'fld' }, h('label', { for: 'cstatus' }, 'Status'), h('select', { id: 'cstatus', onchange: e => { setF('status', e.target.value); renderCases(); } }, PL.CASE_STATUS.map(x => opt(x, x, c.status === x)))),
          h('button', { class: 'warn', onclick: async () => { if (await confirmBox('Delete case "' + c.title + '"?', 'The case and its notes are removed. The alerts and runs stay.', 'Delete', true)) { ws.cases = ws.cases.filter(x => x !== c); u.sel = null; save(true); renderCases(); } } }, 'Delete case')),
        h('div', { class: 'split', style: 'grid-template-columns:minmax(0,1fr) minmax(0,1fr)' },
          [['hypothesis', 'Hypothesis', 'What you think happened, and why'], ['alternatives', 'Benign explanations considered', 'Normal activity that could produce the same records'], ['recommendation', 'Recommendation', 'What should happen next'], ['notes', 'Notes', 'Anything else']]
            .map(([k, l, ph]) => h('div', { class: 'fld' }, h('label', { for: 'c-' + k }, l), h('textarea', { id: 'c-' + k, rows: '3', maxlength: '4000', placeholder: ph, oninput: e => setF(k, e.target.value) }, c[k]))))),
      h('div', { class: 'pane' }, h('h2', null, 'Linked alerts (' + c.alertRefs.length + ')'),
        c.alertRefs.length ? h('table', null, h('tbody', null, c.alertRefs.map(ref => { const f = findAlert(ref); if (!f) return h('tr', null, h('td', { class: 'err' }, 'Alert no longer available'));
          const ev = f.run.events.find(e => e.id === f.a.event_ids[0]);
          return h('tr', null, h('td', null, h('span', { class: 'sev-' + f.a.severity }, '▲ ' + f.a.severity)), h('td', null, f.a.rule_title + ' v' + f.a.rule_version), h('td', { class: 'mono' }, ev ? ev.host + ' ' + vtime(ev.timestamp) + ' ' + shortName(ev) : ''), h('td', null, f.a.disposition),
            h('td', null, h('button', { class: 'sm', onclick: () => { ui.al.sel = f.a.id; ui.al.run = ''; ui.al.disp = ''; go('alerts'); } }, 'Open alert'), ' ',
              h('button', { class: 'sm warn', 'aria-label': 'Remove alert from case', onclick: () => { c.alertRefs = c.alertRefs.filter(x => x !== ref); c.updatedAt = nowISO(); u.node = null; save(true); renderCases(); } }, 'Remove')));
        }))) : h('p', { class: 'small mut' }, 'No alerts yet. Open an alert and choose this case under "Case".')),
      h('div', { class: 'pane' }, h('h2', null, 'Evidence graph'),
        h('p', { class: 'small mut' }, 'Processes behind the linked alerts, their parents and direct children, joined by process GUID within each run. ▲ marks an alerted process; dashed boxes are parents that never appear in the telemetry. Select a process to trace its ancestors and descendants.'),
        g.cycle ? h('p', { class: 'unk small' }, '⚠ A parent chain loops back on itself; it is shown up to the loop.') : null,
        graphView(g),
        selNode ? h('div', { class: 'sec', id: 'gsel' }, h('h3', null, 'Selected process'), h('dl', { class: 'kv' },
          h('dt', null, 'Image'), h('dd', null, selNode.image || 'unknown'), h('dt', null, 'Process GUID'), h('dd', null, selNode.guid), h('dt', null, 'Run'), h('dd', null, selNode.runId),
          h('dt', null, 'Observed'), h('dd', null, selNode.observed ? 'yes, ' + selNode.eventIds.length + ' event(s)' : 'no: only known from a child’s ParentProcessGuid')),
          selNode.eventIds.length ? h('div', { class: 'row', style: 'margin-top:6px' }, selNode.eventIds.map(id => { const run = ws.runs.find(r => r.id === selNode.runId), e = run.events.find(x => x.id === id); return h('button', { class: 'sm', onclick: () => openEv(run, e) }, 'Open event ' + e.seq + ' (ID ' + e.event_id + ')'); })) : null) : null),
      h('div', { class: 'pane' }, h('h2', null, 'Timeline'), h('p', { class: 'small mut' }, 'Events of the processes above, in virtual time. Order in time is context, not proof of cause.'),
        timeline.length ? h('table', null, h('thead', null, h('tr', null, ['Run', 'Virtual time', 'Host', 'ID', 'Program / target', ''].map(x => h('th', null, x)))), h('tbody', null, timeline.map(({ run, e }) =>
          h('tr', { class: alerted.has(run.id + '|' + e.id) ? 'sel' : '' }, h('td', { class: 'mono' }, run.id.slice(-6)), h('td', { class: 'mono' }, vtime(e.timestamp)), h('td', { class: 'mono' }, e.host), h('td', { class: 'mono' }, e.event_id),
            h('td', { class: 'mono' }, (alerted.has(run.id + '|' + e.id) ? '▲ ' : '') + (e.fields.TargetFilename || e.fields.QueryName || e.fields.TargetObject || e.fields.Image || '? unknown')), h('td', null, h('button', { class: 'sm', onclick: () => openEv(run, e) }, 'Open')))))) : h('p', { class: 'small mut' }, 'Nothing yet.')));
  }
  fill(root,
    h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h1', { style: 'margin:0 12px 0 0' }, 'SOC cases'), h('button', { class: 'pri', onclick: () => { const c2 = newCase(null); if (c2) { u.sel = c2.id; u.node = null; renderCases(); $('#ctitle').focus(); } } }, 'New case')),
    h('div', { class: 'split', style: 'grid-template-columns:240px minmax(0,1fr)' },
      h('div', { class: 'alist' }, ws.cases.map(x => h('button', { 'aria-pressed': String(c && x.id === c.id), onclick: () => { u.sel = x.id; u.node = null; renderCases(); } }, h('div', null, x.title), h('div', { class: 'small mut' }, x.status + ' · ' + x.alertRefs.length + ' alert(s)')))),
      body));
  if (keep) { const k = document.getElementById(keep); if (k) k.focus(); }
}

// ---------- coverage ----------
const COV_MARK = { 'detected': '✓', 'missed': '✗', 'inconclusive': '?', 'rule tested': '◆', 'telemetry available': '◇', 'simulated': '○', 'not tested': '–' };
const COV_CLASS = { 'detected': 'ok', 'missed': 'err', 'inconclusive': 'unk' };
function renderCoverage() {
  const root = $('#p-coverage'), cov = PL.coverage(ws), u = ui.cov;
  progress('viewedCoverage');
  const tactics = [...new Set(PL.ATTACK.techniques.flatMap(t => t.tactics))];
  const sel = cov[u.sel] ? u.sel : PL.ATTACK.techniques[0].id;
  const c = cov[sel], tech = PL.ATTACK.techniques.find(t => t.id === sel);
  const summary = x => x.events ? (x.detected + ' of ' + x.events + ' modeled events alerted · ' + x.runsWithEvents + ' run(s)') : x.evaluations.length ? x.evaluations.length + ' recorded rule test(s)' : x.runsSimulated ? x.runsSimulated + ' run(s), no events emitted' : 'no evidence';
  const pct = (a, b) => b ? a + ' / ' + b + ' (' + Math.round(a / b * 100) + '%)' : 'N/A (0 / 0)';
  const keep = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.tid;
  fill(root, h('h1', null, 'ATT&CK coverage'),
    h('p', { class: 'mut' }, 'What this workspace has actually exercised, per technique in the teaching subset. States come from your runs, alerts and recorded rule tests. Every number is a count with its scope; there is no overall coverage score, and a simulated detection does not prove real-world coverage.'),
    h('div', { class: 'cov', style: 'grid-template-columns:repeat(' + tactics.length + ',minmax(0,1fr))' }, tactics.map(ta => h('div', { class: 'col' }, h('h3', null, ta),
      PL.ATTACK.techniques.filter(t => t.tactics[0] === ta).map(t => { const x = cov[t.id];
        return h('button', { class: 'covcell', 'data-tid': t.id, 'aria-pressed': String(t.id === sel), onclick: () => { u.sel = t.id; renderCoverage(); } },
          h('div', null, h('b', { class: 'mono' }, t.id), ' ' + t.name), h('div', { class: COV_CLASS[x.status] || 'mut' }, COV_MARK[x.status] + ' ' + x.status), h('div', { class: 'small mut' }, summary(x))); })))),
    h('details', { class: 'small', style: 'margin:10px 0' }, h('summary', null, 'What each state means'), h('dl', { class: 'kv', style: 'grid-template-columns:160px minmax(0,1fr)' }, Object.entries(PL.COVERAGE_STATES).map(([k, v]) => [h('dt', null, COV_MARK[k] + ' ' + k), h('dd', { style: 'font-family:inherit' }, v)]))),
    h('div', { class: 'pane', id: 'covdetail' },
      h('h2', null, tech.id + ' · ' + tech.name), h('p', { class: COV_CLASS[c.status] || 'mut' }, COV_MARK[c.status] + ' ' + c.status + ': ' + PL.COVERAGE_STATES[c.status]),
      h('div', { class: 'metrics' },
        h('div', null, h('b', null, c.detected), 'alerted, of ' + c.events + ' modeled events'),
        h('div', null, h('b', null, c.missed), 'missed (rules returned false)'),
        h('div', null, h('b', null, c.inconclusive), 'inconclusive (data missing)')),
      c.unevaluated ? h('p', { class: 'small mut' }, c.unevaluated + ' modeled event(s) came from runs with no enabled rule, so they were not evaluated.') : null,
      h('div', { class: 'split sec', style: 'grid-template-columns:minmax(0,1fr) minmax(0,1fr)' },
        h('div', null, h('h3', null, 'Runs that modeled it'), c.perRun.length ? h('table', null, h('thead', null, h('tr', null, ['Run', 'Events', 'Alerted', 'Missed', 'Unknown', 'Rules pinned'].map(x => h('th', null, x)))),
          h('tbody', null, c.perRun.map(p => h('tr', null, h('td', null, p.title.slice(0, 30) + ' · ' + p.runId.slice(-6)), h('td', null, p.events), h('td', null, p.detected), h('td', null, p.missed), h('td', null, p.inconclusive), h('td', { class: 'small' }, p.rules.join(', ') || 'none'))))) : h('p', { class: 'small mut' }, 'None. Add a ' + (c.kinds.map(k => PL.KINDS[k].label).join(' or ') || 'mapped') + ' card to a scenario and run it.'),
          h('h3', { class: 'sec' }, 'Telemetry it needs'), c.kinds.length ? h('ul', { class: 'small' }, c.kinds.map(k => h('li', null, PL.KINDS[k].label + ': event ID ' + PL.KINDS[k].eventId + ', fields ' + PL.KINDS[k].expected.join(', ')))) : h('p', { class: 'small mut' }, 'No card models it.')),
        h('div', null, h('h3', null, 'Saved rules tagged with it'), c.rules.length ? h('ul', { class: 'small' }, c.rules.map(r => h('li', null, r.title + ' v' + r.version + (r.enabled ? '' : ' (disabled)')))) : h('p', { class: 'small mut' }, 'None. Tag a rule in Detection Studio and save a version.'),
          h('h3', { class: 'sec' }, 'Recorded rule tests'), c.evaluations.length ? h('table', null, h('thead', null, h('tr', null, ['Rule', 'Dataset', 'TP/FP/FN/TN', 'Unknown', 'Precision', 'Recall'].map(x => h('th', null, x)))),
            h('tbody', null, c.evaluations.slice(-20).reverse().map(e => h('tr', null, h('td', null, e.ruleTitle + ' v' + e.version), h('td', { class: 'small' }, (e.datasetTitle || e.datasetId).split(' · ')[0]), h('td', { class: 'mono' }, [e.tp, e.fp, e.fn, e.tn].join('/')), h('td', { class: 'mono' }, e.incPos + e.incNeg), h('td', { class: 'mono' }, pct(e.tp, e.tp + e.fp)), h('td', { class: 'mono' }, pct(e.tp, e.tp + e.fn)))))) : h('p', { class: 'small mut' }, 'None. Run a test on a saved rule version tagged with this technique.'))),
      h('p', { class: 'small mut sec' }, 'Source: ', h('a', { href: tech.url, target: '_blank', rel: 'noopener noreferrer' }, tech.url), '. Mappings from cards are pedagogical. Results are from synthetic data only.')));
  if (keep) { const k = document.querySelector('[data-tid="' + keep + '"]'); if (k) k.focus(); }
}

// ---------- scenario templates ----------
function fromTemplate() {
  if (ws.scenarios.length >= PL.LIMITS.maxScenarios) return toast('Scenario limit reached. Delete one first.', 'w');
  stopLive(true);
  const id = $('#tplsel').value, sc = PL.fromTemplate(id);
  sc.id = uid('sc'); sc.revision = 0; sc.dirty = true;
  ws.scenarios.push(sc); ws.activeScenarioId = sc.id; ui.sel = null; undo.past = []; undo.future = []; ui.valid = null; save(); renderStudio();
  toast('New scenario from template: ' + sc.title + '. ' + (sc.objectives || ''));
}

// ---------- saved telemetry views ----------
function viewsRow() {
  const t = ui.tel, views = ws.settings.savedViews || (ws.settings.savedViews = []);
  const filters = { q: t.q, eid: t.eid, host: t.host, node: t.node };
  return h('div', { class: 'row', style: 'margin-bottom:10px' },
    h('label', { for: 'vsel' }, 'Saved views'),
    h('select', { id: 'vsel' }, views.length ? views.map((v, i) => opt(String(i), v.name)) : opt('', 'none yet')),
    h('button', { class: 'sm', disabled: !views.length, onclick: () => { const v = views[Number($('#vsel').value)]; if (!v) return; Object.assign(t, { q: '', eid: '', host: '', node: '' }, v.filters); renderTelemetry(); toast('Applied view "' + v.name + '".'); } }, 'Apply'),
    h('button', { class: 'sm warn', disabled: !views.length, onclick: () => { const i = Number($('#vsel').value); const v = views[i]; if (!v) return; views.splice(i, 1); save(); renderTelemetry(); toast('Deleted view "' + v.name + '".'); } }, 'Delete'),
    h('input', { id: 'vname', placeholder: 'Name for current filters', 'aria-label': 'Name for a new saved view', maxlength: '60' }),
    h('button', { class: 'sm', id: 'vsave', onclick: () => {
      const name = $('#vname').value.trim();
      if (!Object.values(filters).some(Boolean)) return toast('Pick at least one filter before saving a view.', 'w');
      if (!name) return toast('Give the view a name.', 'w');
      if (views.length >= 30) return toast('View limit reached. Delete one first.', 'w');
      views.push({ name, filters }); save(); renderTelemetry(); toast('Saved view "' + name + '".');
    } }, 'Save view'));
}

// ---------- Academy ----------
const LESSON_PAGE = { 'safe-scope': 'studio', 'attack-basics': 'attack', 'sysmon-process': 'telemetry', 'build-replay': 'studio', 'filtering': 'telemetry', 'visual-rules': 'detection',
  'false-positives': 'detection', 'investigate': 'cases', 'missing-telemetry': 'studio', 'coverage-report': 'reports', 'capstone': 'studio' };
const narr = { playing: false, para: -1, rate: 1, step: 0, timer: null };
function lessonRec(id) { const L = ws.academy.lessons; return L[id] || (L[id] = { manual: [], quizAttempts: [], hints: 0, updatedAt: nowISO() }); }
function localVoice() {
  try { if (!('speechSynthesis' in window)) return null; return speechSynthesis.getVoices().find(v => v.localService && /^en/i.test(v.lang)) || speechSynthesis.getVoices().find(v => v.localService) || null; } catch (e) { return null; }
}
function stopNarration() { narr.playing = false; narr.para = -1; try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) { /* ignore */ } clearInterval(narr.timer); narr.timer = null; }
function speakFrom(lesson, i) {
  const v = localVoice();
  if (!v || i >= lesson.concept.length) { stopNarration(); markPara(); return; }
  narr.playing = true; narr.para = i; markPara();
  const u = new SpeechSynthesisUtterance(lesson.concept[i]);
  u.voice = v; u.rate = narr.rate;
  u.onend = () => { if (narr.playing && narr.para === i) speakFrom(lesson, i + 1); };
  u.onerror = () => { stopNarration(); markPara(); };
  speechSynthesis.speak(u);
}
function markPara() { document.querySelectorAll('.transcript p').forEach((p, i) => p.classList.toggle('reading', i === narr.para)); const b = $('#narrB'); if (b) b.textContent = narr.playing ? 'Stop narration' : 'Play narration'; }
function renderAcademy() {
  const root = $('#p-academy'), A = globalThis.PLAcademy;
  const selId = ui.ac && A.LESSONS.some(l => l.id === ui.ac.sel) ? ui.ac.sel : A.LESSONS[0].id;
  ui.ac = Object.assign({ sel: selId, answers: {}, graded: null }, ui.ac, { sel: selId });
  const lesson = A.LESSONS.find(l => l.id === selId), st = A.lessonState(ws, lesson), rec = lessonRec(lesson.id);
  const states = A.LESSONS.map(l => [l, A.lessonState(ws, l)]);
  const doneCount = states.filter(x => x[1].done).length;
  const keep = document.activeElement && document.activeElement.id;
  const voice = localVoice();
  const step = Math.min(narr.step, lesson.diagram.length - 1);
  const graded = ui.ac.graded && ui.ac.graded.lesson === lesson.id ? ui.ac.graded : null;
  const pick = id => { stopNarration(); narr.step = 0; ui.ac.sel = id; ui.ac.answers = {}; ui.ac.graded = null; renderAcademy(); const h1 = $('#p-academy h1'); if (h1) h1.focus(); };
  fill(root,
    h('div', { class: 'split', style: 'grid-template-columns:250px minmax(0,1fr)' },
      h('div', { class: 'col' },
        h('p', { class: 'small mut' }, doneCount + ' of ' + A.LESSONS.length + ' lessons complete'),
        h('div', { class: 'alist', role: 'group', 'aria-label': 'Lessons' },
          states.map(([l, s]) => h('button', { id: 'les-' + l.id, 'aria-pressed': String(l.id === lesson.id), onclick: () => pick(l.id) },
            h('div', null, l.n + '. ' + l.title), h('div', { class: 'small ' + (s.done ? 'ok' : 'mut') }, s.done ? '✓ complete' : s.tasksDone + '/' + s.tasks.length + ' tasks · quiz ' + (s.best === null ? 'not taken' : s.best + '/' + l.quiz.length)))),
          A.LOCKED.map(l => h('button', { disabled: true, title: l.why }, h('div', null, l.n + '. ' + l.title), h('div', { class: 'small mut' }, 'Not available: ' + l.why))))),
      h('div', { class: 'col' },
        h('div', { class: 'pane' },
          h('h1', { style: 'font-size:26px' }, 'Lesson ' + lesson.n + ' · ' + lesson.title),
          h('p', null, lesson.goal),
          h('p', { class: 'small mut' }, 'About ' + Math.max(1, Math.round(A.words(lesson) / 200)) + ' min to read, plus the exercise. ' + (st.done ? '✓ Lesson complete.' : '')),
          h('div', { class: 'diagram', role: 'group', 'aria-label': 'Diagram, step ' + (step + 1) + ' of ' + lesson.diagram.length },
            h('ol', { class: 'dsteps' }, lesson.diagram.map(([t, c], i) => h('li', { class: i === step ? 'on' : i < step ? 'past' : '' }, h('b', null, t)))),
            h('p', { class: 'dcap', 'aria-live': 'polite' }, h('b', null, lesson.diagram[step][0] + ': '), lesson.diagram[step][1]),
            h('div', { class: 'row' },
              h('button', { class: 'sm', id: 'dback', disabled: step === 0, onclick: () => { narr.step = step - 1; renderAcademy(); } }, 'Back'),
              h('button', { class: 'sm', id: 'dplay', onclick: () => {
                if (narr.timer) { clearInterval(narr.timer); narr.timer = null; renderAcademy(); return; }
                narr.step = 0; narr.timer = setInterval(() => { if (ui.page !== 'academy' || narr.step >= lesson.diagram.length - 1) { clearInterval(narr.timer); narr.timer = null; } else narr.step++; renderAcademy(); }, 2500); renderAcademy();
              } }, narr.timer ? 'Stop diagram' : 'Play diagram'),
              h('button', { class: 'sm', id: 'dnext', disabled: step >= lesson.diagram.length - 1, onclick: () => { narr.step = step + 1; renderAcademy(); } }, 'Next'))),
          h('div', { class: 'row sec' },
            h('button', { id: 'narrB', disabled: !voice, onclick: () => { if (narr.playing) { stopNarration(); markPara(); } else { try { speechSynthesis.cancel(); } catch (e) { /* */ } speakFrom(lesson, 0); } } }, narr.playing ? 'Stop narration' : 'Play narration'),
            h('label', { for: 'nrate' }, 'Speed'),
            h('select', { id: 'nrate', onchange: e => { narr.rate = Number(e.target.value); if (narr.playing) { const i = narr.para; speechSynthesis.cancel(); narr.playing = false; speakFrom(lesson, i); } } }, ['0.75', '1', '1.25', '1.5'].map(r => opt(r, r + '×', String(narr.rate) === r))),
            h('span', { class: 'small mut' }, voice ? 'Uses a voice built into your device; nothing is sent anywhere.' : 'No offline voice on this device, so narration is off. The transcript below is the full narration.')),
          h('h3', { class: 'sec' }, 'Transcript'),
          h('div', { class: 'transcript' }, lesson.concept.map((t, i) => h('p', { class: i === narr.para ? 'reading' : '' }, t)))),
        h('div', { class: 'pane' }, h('h2', null, 'Exercise'),
          h('ul', { class: 'steps' }, st.tasks.map(t => h('li', null,
            h('span', { class: 'st ' + (t.done ? 'done' : 'todo') }, t.done ? '✓ Done' : t.manual ? 'To do' : 'Not yet'),
            h('span', { class: 'tx' }, t.text),
            t.manual ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'man-' + t.id, checked: t.done, onchange: e => { rec.manual = e.target.checked ? [...new Set([...rec.manual, t.id])] : rec.manual.filter(x => x !== t.id); rec.updatedAt = nowISO(); save(); renderAcademy(); } }), 'Mark done')
              : h('button', { class: 'sm', onclick: () => go(LESSON_PAGE[lesson.id]) }, 'Go')))),
          h('p', { class: 'small mut' }, 'Tasks are checked from what is saved in your workspace, so they tick themselves when the work is really there.'),
          h('div', { class: 'sec' }, h('h3', null, 'Hints (' + Math.min(rec.hints, lesson.hints.length) + ' of ' + lesson.hints.length + ' shown)'),
            h('ol', { class: 'small' }, lesson.hints.slice(0, rec.hints).map(x => h('li', null, x))),
            rec.hints < lesson.hints.length ? h('button', { class: 'sm', id: 'hintB', onclick: () => { rec.hints++; rec.updatedAt = nowISO(); save(); renderAcademy(); } }, 'Show next hint') : null),
          h('dl', { class: 'kv sec', style: 'grid-template-columns:150px minmax(0,1fr)' }, h('dt', null, 'Expected result'), h('dd', { style: 'font-family:inherit' }, lesson.expected), h('dt', null, 'Troubleshooting'), h('dd', { style: 'font-family:inherit' }, lesson.trouble))),
        h('div', { class: 'pane' }, h('h2', null, 'Knowledge check'),
          h('p', { class: 'small mut' }, 'Pass mark ' + st.passMark + ' of ' + lesson.quiz.length + '. Best so far: ' + (st.best === null ? 'not taken' : st.best + ' of ' + lesson.quiz.length) + ' in ' + st.attempts + ' attempt(s).'),
          h('form', { id: 'quiz', onsubmit: e => {
            e.preventDefault();
            const ans = lesson.quiz.map((q, i) => ui.ac.answers[i]);
            if (ans.some(a => a === undefined)) return toast('Answer every question first.', 'w');
            const g = globalThis.PLAcademy.gradeQuiz(lesson, ans);
            rec.quizAttempts.push({ at: nowISO(), score: g.score, total: g.total }); rec.updatedAt = nowISO(); save(true);
            ui.ac.graded = Object.assign({ lesson: lesson.id }, g); renderAcademy();
            toast('Score ' + g.score + ' of ' + g.total + (g.score >= st.passMark ? ': passed.' : ': not yet. Read the explanations and try again.'));
          } },
            lesson.quiz.map((q, i) => h('fieldset', { class: 'quizq' }, h('legend', null, (i + 1) + '. ' + q.q),
              q.options.map((o, j) => h('label', { class: 'chk qopt' }, h('input', { type: 'radio', name: 'q' + i, value: String(j), checked: ui.ac.answers[i] === j, onchange: () => { ui.ac.answers[i] = j; } }), o)),
              graded ? h('p', { class: 'small ' + (graded.results[i].correct ? 'ok' : 'err') }, (graded.results[i].correct ? '✓ Correct. ' : '✗ Not quite. The answer is "' + q.options[q.answer] + '". ') + q.why) : null)),
            h('div', { class: 'row' }, h('button', { class: 'pri', type: 'submit', id: 'quizB' }, graded ? 'Submit again' : 'Check answers'),
              graded ? h('button', { type: 'button', onclick: () => { ui.ac.answers = {}; ui.ac.graded = null; renderAcademy(); } }, 'Clear answers') : null))),
        st.done ? h('div', { class: 'banner', role: 'status' }, '✓ Lesson ' + lesson.n + ' complete. ', (() => { const nx = A.LESSONS.find(l => !A.lessonState(ws, l).done); return nx ? h('button', { class: 'sm', onclick: () => pick(nx.id) }, 'Next lesson: ' + nx.title) : 'Every lesson is complete.'; })()) : null)));
  if (keep) { const k = document.getElementById(keep); if (k) k.focus({ preventScroll: true }); }
}
if ('speechSynthesis' in window) { try { speechSynthesis.onvoiceschanged = () => { if (ui.page === 'academy') renderAcademy(); }; } catch (e) { /* ignore */ } }

// ---------- Reports ----------
function renderReports() {
  const root = $('#p-reports'), RP = globalThis.PLReport;
  ui.rp = Object.assign({ scope: 'workspace', runId: ws.runs[0] ? ws.runs[0].id : '', caseId: ws.cases[0] ? ws.cases[0].id : '', users: true, hosts: false, raw: true, title: '' }, ui.rp);
  const u = ui.rp;
  if (u.scope === 'case' && !ws.cases.some(c => c.id === u.caseId)) u.caseId = ws.cases[0] ? ws.cases[0].id : '';
  if (u.scope === 'run' && !ws.runs.some(r => r.id === u.runId)) u.runId = ws.runs[0] ? ws.runs[0].id : '';
  let rep = null, err = null;
  try { rep = RP.buildReport(ws, { scope: u.scope, runId: u.runId, caseId: u.caseId, redact: { users: u.users, hosts: u.hosts }, includeRaw: u.raw, title: u.title.trim() }); } catch (e) { err = e.message; }
  const keep = document.activeElement && document.activeElement.id;
  const stamp = new Date().toISOString().slice(0, 10);
  const mark = () => { progress('reportExported'); if (u.scope === 'case') progress('reportExportedCase'); };
  fill(root, h('h1', null, 'Reports'),
    h('p', { class: 'mut' }, 'An evidence-based report for someone who was not there: scope, exact rule versions, source records, recorded tests, coverage counts, inconclusive results and limitations. Every report carries a synthetic-data watermark.'),
    h('div', { class: 'split', style: 'grid-template-columns:320px minmax(0,1fr)' },
      h('div', { class: 'pane col' },
        h('div', { class: 'fld' }, h('label', { for: 'rpscope' }, 'Scope'), h('select', { id: 'rpscope', onchange: e => { u.scope = e.target.value; renderReports(); } },
          opt('workspace', 'Whole workspace', u.scope === 'workspace'), opt('run', 'One run', u.scope === 'run'), opt('case', 'One case', u.scope === 'case'))),
        u.scope === 'run' ? h('div', { class: 'fld' }, h('label', { for: 'rprun' }, 'Run'), h('select', { id: 'rprun', onchange: e => { u.runId = e.target.value; renderReports(); } }, ws.runs.map(r => opt(r.id, r.scenarioTitle.slice(0, 40) + ' · ' + r.status, r.id === u.runId)))) : null,
        u.scope === 'case' ? h('div', { class: 'fld' }, h('label', { for: 'rpcase' }, 'Case'), h('select', { id: 'rpcase', onchange: e => { u.caseId = e.target.value; renderReports(); } }, ws.cases.map(c => opt(c.id, c.title.slice(0, 50), c.id === u.caseId)))) : null,
        h('div', { class: 'fld' }, h('label', { for: 'rptitle' }, 'Title (optional)'), h('input', { id: 'rptitle', value: u.title, maxlength: '120', onchange: e => { u.title = e.target.value; renderReports(); } })),
        h('fieldset', { style: 'border:0;padding:0;margin:0' }, h('legend', { class: 'small mut' }, 'Redaction and content'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'rpusers', checked: u.users, onchange: e => { u.users = e.target.checked; renderReports(); } }), 'Replace user names'), h('br'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'rphosts', checked: u.hosts, onchange: e => { u.hosts = e.target.checked; renderReports(); } }), 'Replace host names'), h('br'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'rpraw', checked: u.raw, onchange: e => { u.raw = e.target.checked; renderReports(); } }), 'Include raw source records')),
        rep ? h('p', { class: 'small mut' }, rep.data.alerts.length + ' alerts, ' + rep.data.sources.length + ' source records, ' + rep.data.rules.length + ' rule versions, ' + rep.data.evaluations.length + ' recorded tests. ' + rep.data.redaction.valuesReplaced + ' values replaced by redaction.') : null,
        err ? h('p', { class: 'err small', role: 'alert' }, err) : null,
        h('div', { class: 'row' },
          h('button', { class: 'pri', id: 'rphtml', disabled: !rep, onclick: async () => { await exportText('purplelab-report-' + stamp + '.html', rep.html); mark(); } }, dl ? 'Download HTML' : 'Copy HTML'),
          h('button', { id: 'rpjson', disabled: !rep, onclick: async () => { await exportText('purplelab-report-' + stamp + '.json', rep.json); mark(); } }, dl ? 'Download JSON' : 'Copy JSON')),
        h('p', { class: 'small mut' }, 'The HTML file has no scripts and opens in any browser; print it to PDF from there if you need one.')),
      h('div', { class: 'pane' }, h('h2', null, 'Preview'),
        rep ? h('iframe', { id: 'rpframe', title: 'Report preview', sandbox: '', srcdoc: rep.html, class: 'rpframe' }) : h('p', { class: 'mut' }, err || 'Nothing to preview.'))));
  if (keep) { const k = document.getElementById(keep); if (k) k.focus(); }
}

// ---------- ATT&CK subset ----------
function renderAttack() {
  const root = $('#p-attack'), u = ui.att, q = u.q.toLowerCase();
  const tactics = [...new Set(PL.ATTACK.techniques.flatMap(t => t.tactics))];
  const list = PL.ATTACK.techniques.filter(t => (!u.tactic || t.tactics.includes(u.tactic)) && (!q || (t.id + ' ' + t.name).toLowerCase().includes(q)));
  const sel = PL.ATTACK.techniques.find(t => t.id === u.sel) || list[0];
  const kinds = sel ? Object.entries(PL.KINDS).filter(([, k]) => k.attack === sel.id) : [];
  const rules = sel ? ws.rules.filter(r => (latest(r) ? latest(r).rule : r.draft).attack.includes(sel.id)) : [];
  const simRuns = sel ? ws.runs.filter(r => r.scenarioSnapshot && r.scenarioSnapshot.nodes.some(n => PL.KINDS[n.kind].attack === sel.id) && r.events.length) : [];
  const keep = document.activeElement && document.activeElement.id;
  fill(root, h('h1', null, 'ATT&CK subset'), h('p', { class: 'mut' }, PL.ATTACK.note),
    h('div', { class: 'row', style: 'margin-bottom:10px' },
      h('input', { id: 'atq', type: 'search', placeholder: 'Search ID or name', 'aria-label': 'Search techniques', value: u.q, oninput: e => { u.q = e.target.value; renderAttack(); } }),
      h('select', { 'aria-label': 'Tactic', onchange: e => { u.tactic = e.target.value; renderAttack(); } }, opt('', 'All tactics', !u.tactic), tactics.map(t => opt(t, t, u.tactic === t)))),
    h('div', { class: 'split' },
      h('div', { class: 'alist' }, list.map(t => h('button', { 'aria-pressed': String(sel && t.id === sel.id), onclick: () => { u.sel = t.id; progress('viewedAttack'); renderAttack(); } }, h('b', { class: 'mono' }, t.id), ' ' + t.name, h('div', { class: 'small mut' }, t.tactics.join(', '))))),
      sel ? h('div', { class: 'pane' }, h('h2', null, sel.id + ' · ' + sel.name),
        h('dl', { class: 'kv' }, h('dt', null, 'Tactics'), h('dd', null, sel.tactics.join(', ')), h('dt', null, 'Platforms'), h('dd', null, sel.platforms.join(', ')), h('dt', null, 'Source'), h('dd', null, h('a', { href: sel.url, target: '_blank', rel: 'noopener noreferrer' }, sel.url))),
        sel.note ? h('p', { class: 'small unk sec' }, sel.note) : null,
        h('div', { class: 'sec' }, h('h3', null, 'Cards that model it (pedagogical)'), kinds.length ? h('ul', null, kinds.map(([, k]) => h('li', null, k.label))) : h('p', { class: 'small mut' }, 'None.')),
        h('div', { class: 'sec' }, h('h3', null, 'Evidence in this workspace'),
          h('p', { class: 'small' }, 'Coverage state: ', h('a', { href: '#coverage', onclick: () => { ui.cov.sel = sel.id; } }, PL.coverage(ws)[sel.id].status)),
          h('p', { class: 'small' }, 'Simulated in ' + simRuns.length + ' of ' + ws.runs.length + ' saved runs.'),
          h('p', { class: 'small' }, 'Rules tagged with it: ' + (rules.map(r => r.draft.title).join(', ') || 'none') + '.'),
          h('p', { class: 'small mut' }, 'This is a record of what you simulated and tagged, not a coverage score. A simulated detection does not prove real-world coverage.'))) : h('p', null, 'No technique matches.')));
  if (keep) { const k = document.getElementById(keep); if (k) k.focus(); }
}

// ---------- settings & backup ----------
function exportObj() {
  const real = ws.runs.some(r => r.kind === 'import' && r.source.provenance === 'authorized_import');
  return Object.assign({}, ws, { exportedAt: nowISO(), watermark: real ? 'PURPLELAB training workspace. CONTAINS IMPORTED LOG DATA (authorized import, redacted at import). Treat as sensitive.' : 'Synthetic training data generated by PURPLELAB. Not real telemetry.' });
}
async function exportJSON(name, obj) { return exportText(name, JSON.stringify(obj, null, 2)); }
async function exportText(name, text) {
  if (DESK) { const r = await DESK.exportFile(name, text); if (r && r.ok) toast('Saved ' + name + '.'); else if (!(r && r.cancelled)) toast('Export failed: ' + ((r && r.errors && r.errors[0]) || 'unknown error'), 'e'); return; }
  if (dl) { try { await dl.save({ filename: name, data: text }); toast('Download offered: ' + name); return; } catch (e) { toast('Download declined or unavailable, so the JSON was copied instead.', 'w'); } }
  try { await navigator.clipboard.writeText(text); toast('Copied ' + (text.length < 2048 ? text.length + ' characters' : Math.round(text.length / 1024) + ' KB') + ' to the clipboard.'); }
  catch (e) { const ta = $('#exportText'); if (ta) { ta.value = text; ta.select(); } toast('Clipboard blocked. The JSON is in the export box in Settings: select all and copy.', 'w'); }
}
let pendingImport = null;
// ---------- lab and import (M7) ----------
const IMP = window.PLImport;
ui.lab = { pending: null, red: Object.assign({}, IMP.DEFAULT_REDACTION, { termsText: '' }), scope: { authorized: false, exportFile: false, reviewed: false, note: '' }, name: '', busy: false, error: null };
function labStage(text, meta) {
  const L = ui.lab;
  L.error = null; L.pending = null;
  const r = IMP.importText(text, { fileName: meta.fileName });
  if (!r.ok) { L.error = r.errors; renderLab(); return; }
  L.pending = Object.assign({ records: r.records, stats: r.stats, warnings: r.warnings, format: r.format }, meta);
  L.scope = { authorized: false, exportFile: false, reviewed: false, note: '' };
  L.name = (meta.provenance === 'replay' ? 'Replay: ' : 'Import: ') + meta.fileName.slice(0, 60);
  renderLab();
  const t = $('#labsum'); if (t) t.focus();
}
function labRedOpts() { const R = ui.lab.red; return { dropCommandLine: R.dropCommandLine, maskUsers: R.maskUsers, maskHosts: R.maskHosts, terms: R.termsText.split(',').map(x => x.trim()).filter(Boolean) }; }
function labCanCommit() { const L = ui.lab; return !!L.pending && (L.pending.provenance === 'replay' || (L.scope.authorized && L.scope.exportFile && L.scope.reviewed)); }
async function labCommit() {
  const L = ui.lab, P = L.pending;
  if (!labCanCommit()) { toast('Confirm the scope first.', 'w'); return; }
  const imports = ws.runs.filter(r => r.kind === 'import');
  if (imports.length >= MAX_IMPORTS) { toast('You can keep ' + MAX_IMPORTS + ' imported datasets. Delete one below first.', 'w'); return; }
  const red = IMP.redact(P.records, labRedOpts());
  let run;
  try {
    run = IMP.buildRun(red.records, { runId: uid('imp'), provenance: P.provenance, fileName: P.fileName, format: P.format, title: L.name.trim() || P.fileName, redaction: red.summary,
      stats: { total: P.stats.total, kept: P.stats.kept, duplicates: P.stats.duplicates, unsupported: P.stats.unsupported, malformed: P.stats.malformed, truncated: P.stats.truncated, labeled: P.stats.labeled },
      scope: P.provenance === 'authorized_import' ? L.scope : null, fixtureId: P.fixtureId || null, now: nowISO() }, pinnedRules());
  } catch (e) { toast(e.message, 'e'); return; }
  // Atomic commit: the run is added, saved and kept only if the save works; otherwise it is removed again.
  ws.runs.push(run);
  const errs = PL.validateWorkspace(ws);
  if (errs.length) { ws.runs.pop(); toast('Import refused: ' + errs[0], 'e'); return; }
  if (!(await saveNow())) { const msg = store.msg; ws.runs = ws.runs.filter(r => r.id !== run.id); await saveNow(); toast('Import not saved: ' + msg + ' Nothing was added.', 'e'); renderLab(); return; }
  L.pending = null;
  toast('Imported ' + run.events.length + ' events as "' + run.scenarioTitle + '" with ' + run.alerts.length + ' alerts from your enabled rules.');
  renderLab();
}
async function labDelete(run) {
  const used = ws.cases.filter(c => c.alertRefs.some(x => x.runId === run.id));
  if (used.length) { toast('Case "' + used[0].title + '" uses alerts from this dataset. Remove them from the case first.', 'w'); return; }
  if (!(await confirmBox('Delete imported dataset?', '"' + run.scenarioTitle + '" and its ' + run.alerts.length + ' alerts are removed from this workspace. The original file on your computer is not touched.', 'Delete', true))) return;
  ws.runs = ws.runs.filter(r => r.id !== run.id);
  if (ui.tel.runId === run.id) ui.tel.runId = null;
  save(true); toast('Dataset deleted.'); renderLab();
}
function labPreviewTable(P) {
  const rows = IMP.preview(P.records, labRedOpts(), 3);
  return h('div', { class: 'tbl', tabindex: '0', role: 'region', 'aria-label': 'Redaction preview, scrollable' }, h('table', { class: 'stack', 'aria-label': 'Redaction preview' },
    h('thead', null, h('tr', null, ['Field', 'In the file', 'Will be stored'].map(x => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rows.flatMap((r, i) => {
      const keys = [...new Set(['Host', ...Object.keys(r.before.fields)])];
      return [h('tr', { class: 'rechead' }, h('th', { colspan: '3', scope: 'colgroup' }, 'Record ' + (i + 1) + ' · event ID ' + r.before.eventId))].concat(keys.map(k => {
        const b = k === 'Host' ? r.before.host : r.before.fields[k], a = k === 'Host' ? r.after.host : r.after.fields[k];
        const changed = String(b) !== String(a);
        return h('tr', { class: changed ? 'chg' : '' }, h('td', { class: 'mono' }, k),
          h('td', { class: 'mono' }, b === undefined ? '' : String(b)), h('td', { class: 'mono' + (a === undefined ? ' unk' : '') }, a === undefined ? 'removed' : String(a) + (changed ? ' (masked)' : '')));
      }));
    }))));
}
function renderLab() {
  const root = $('#p-lab'), L = ui.lab, P = L.pending;
  const imports = ws.runs.filter(r => r.kind === 'import');
  const fixtures = IMP.FIXTURES || [];
  fill(root, h('h1', null, 'Lab and import'),
    h('div', { class: 'banner' }, 'Mode: simulation plus read-only replay and import. PURPLELAB has no live collector, no agent and no virtual machines. It only reads files that you choose, and it never sends them anywhere.'),
    h('div', { class: 'split' },
      h('div', { class: 'col' },
        h('div', { class: 'pane' }, h('h2', null, 'Fictional lab topology'),
          h('p', { class: 'small mut' }, 'The simulator writes events for these three fictional hosts. They do not exist on any network.'),
          h('div', { class: 'topo', role: 'list', 'aria-label': 'Fictional hosts' }, PL.HOSTS.map(x => h('div', { class: 'host', role: 'listitem' }, h('b', { class: 'mono' }, x.id), h('span', { class: 'small mut' }, x.role)))),
          h('p', { class: 'small mut' }, 'Managing real lab machines (start, snapshot, reset) is deliberately not part of this build. It would need its own authorization flow and is outside the safe scope.')),
        h('div', { class: 'pane' }, h('h2', null, 'Bundled fixtures (replay)'),
          h('p', { class: 'small mut' }, 'The same 22 synthetic records in three export formats. They include a duplicate, two unsupported event types, a fake license key in a command line and a fictional user name, so you can see each safety step work.'),
          fixtures.length ? h('div', { class: 'col' }, fixtures.map(f => h('div', { class: 'row' }, h('span', { class: 'mono small', style: 'min-width:190px' }, f.name), h('span', { class: 'small mut' }, f.desc),
            h('button', { class: 'sm', 'data-fx': f.id, onclick: () => labStage(f.text, { fileName: f.name, provenance: 'replay', fixtureId: f.id }) }, 'Preview replay')))) : h('p', { class: 'unk small' }, 'Fixtures are only bundled in the built page.')),
        h('div', { class: 'pane' }, h('h2', null, 'Import your own exported log'),
          h('p', { class: 'small mut' }, 'Choose a Sysmon export: JSON or NDJSON (for example from Winlogbeat), CSV with a header row, or XML from Event Viewer or wevtutil. Up to ' + (IMP.LIMITS.maxBytes / 1048576) + ' MB and ' + IMP.LIMITS.maxRecords.toLocaleString() + ' records. Binary .evtx is not read. XML with a DOCTYPE, entity declarations or processing instructions is refused. Only use data you own or are allowed to use.'),
          h('input', { type: 'file', id: 'labFile', accept: '.json,.ndjson,.jsonl,.csv,.xml,application/json,text/csv,text/xml', 'aria-label': 'Log export file', onchange: async e => {
            const f = e.target.files[0]; if (!f) return;
            if (f.size > IMP.LIMITS.maxBytes) { L.pending = null; L.error = ['File is ' + (f.size / 1048576).toFixed(1) + ' MB. The import limit is ' + (IMP.LIMITS.maxBytes / 1048576) + ' MB.']; renderLab(); return; }
            labStage(await f.text(), { fileName: f.name.slice(0, 200), provenance: 'authorized_import' }); } }),
          L.error ? h('div', { class: 'valbox err', role: 'alert', style: 'margin-top:8px' }, 'Import refused. Nothing was changed.', h('ul', null, L.error.map(x => h('li', null, x)))) : null),
        h('div', { class: 'pane' }, h('h2', null, 'Imported datasets (' + imports.length + ' of ' + MAX_IMPORTS + ')'),
          imports.length ? h('div', { class: 'tbl' }, h('table', { class: 'stack' }, h('thead', null, h('tr', null, ['Dataset', 'Provenance', 'Events', 'Alerts', 'Imported', ''].map(x => h('th', null, x)))),
            h('tbody', null, imports.map(r => h('tr', null, h('td', null, r.scenarioTitle), h('td', { class: 'mono small' }, r.source.provenance), h('td', { class: 'mono' }, r.events.length), h('td', { class: 'mono' }, r.alerts.length),
              h('td', { class: 'small' }, new Date(r.source.importedAt).toLocaleString()),
              h('td', null, h('div', { class: 'row' }, h('button', { class: 'sm', onclick: () => { ui.tel.runId = r.id; ui.tel.selEvent = null; ui.tel.frozen = null; ui.tel.host = ''; ui.tel.node = ''; go('telemetry'); } }, 'Open'),
                h('button', { class: 'sm warn', 'aria-label': 'Delete ' + r.scenarioTitle, onclick: () => labDelete(r) }, 'Delete')))))))) : h('p', { class: 'small mut' }, 'None yet. Imported data is evaluated by your enabled rules once, at import, and appears in Telemetry, Alerts, Detection Studio datasets and Reports with its provenance.'))),
      h('div', { class: 'col' }, P ? h('div', { class: 'pane' },
        h('h2', { id: 'labsum', tabindex: '-1' }, (P.provenance === 'replay' ? 'Replay preview: ' : 'Import preview: ') + P.fileName),
        h('dl', { class: 'kv' },
          h('dt', null, 'Format'), h('dd', null, P.format.toUpperCase()),
          h('dt', null, 'Records read'), h('dd', null, String(P.stats.total)),
          h('dt', null, 'Supported events kept'), h('dd', null, String(P.stats.kept) + ' (event types ' + IMP.SUPPORTED_IDS.join(', ') + ')'),
          h('dt', null, 'Duplicates skipped'), h('dd', null, String(P.stats.duplicates)),
          h('dt', null, 'Unsupported skipped'), h('dd', null, Object.keys(P.stats.unsupported).length ? Object.entries(P.stats.unsupported).map(([k, v]) => 'event ' + k + ' × ' + v).join(', ') : 'none'),
          h('dt', null, 'Training labels'), h('dd', null, P.stats.labeled ? P.stats.labeled + ' records labeled (kept out of the event data)' : 'none: metrics will show N/A'),
          h('dt', null, 'Provenance'), h('dd', null, P.provenance + ' (' + PROV_TEXT[P.provenance] + ')')),
        P.warnings.length ? h('ul', { class: 'small unk' }, P.warnings.map(w => h('li', null, w))) : null,
        h('h3', null, 'Redaction'),
        h('div', { class: 'col' },
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'redCmd', checked: L.red.dropCommandLine, onchange: e => { L.red.dropCommandLine = e.target.checked; renderLab(); } }), 'Remove command lines (recommended: they often hold secrets)'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'redUsers', checked: L.red.maskUsers, onchange: e => { L.red.maskUsers = e.target.checked; renderLab(); } }), 'Mask user names everywhere, including in paths'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'redHosts', checked: L.red.maskHosts, onchange: e => { L.red.maskHosts = e.target.checked; renderLab(); } }), 'Mask host names'),
          h('div', { class: 'fld' }, h('label', { for: 'redTerms' }, 'Also replace these terms (comma separated, 3 or more characters each)'),
            h('input', { id: 'redTerms', value: L.red.termsText, maxlength: '400', onchange: e => { L.red.termsText = e.target.value; renderLab(); } }))),
        h('h3', null, 'Preview of the first records'),
        labPreviewTable(P),
        P.provenance === 'authorized_import' ? h('fieldset', { class: 'scope' }, h('legend', null, 'Scope confirmation (required)'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'scAuth', checked: L.scope.authorized, onchange: e => { L.scope.authorized = e.target.checked; renderLab(); } }), 'I own this data or I am authorized to use it for training.'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'scFile', checked: L.scope.exportFile, onchange: e => { L.scope.exportFile = e.target.checked; renderLab(); } }), 'It is an exported file from a lab system, not a live connection to production.'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'scRev', checked: L.scope.reviewed, onchange: e => { L.scope.reviewed = e.target.checked; renderLab(); } }), 'I reviewed the redaction preview above and the stored values are acceptable.'),
          h('div', { class: 'fld' }, h('label', { for: 'scNote' }, 'Scope note (optional, stored with the dataset)'), h('input', { id: 'scNote', maxlength: '300', value: L.scope.note, oninput: e => { L.scope.note = e.target.value; } }))) :
          h('p', { class: 'small mut' }, 'Bundled fixtures are synthetic, so no scope confirmation is needed. They are stored with the provenance "replay", never "synthetic".'),
        h('div', { class: 'fld' }, h('label', { for: 'labName' }, 'Dataset name'), h('input', { id: 'labName', maxlength: '80', value: L.name, oninput: e => { L.name = e.target.value; } })),
        h('div', { class: 'row' }, h('button', { class: 'pri', id: 'labCommit', disabled: !labCanCommit(), onclick: labCommit }, P.provenance === 'replay' ? 'Replay into workspace' : 'Import into workspace'),
          h('button', { onclick: () => { L.pending = null; renderLab(); } }, 'Cancel')),
        !labCanCommit() ? h('p', { class: 'small unk' }, 'Tick all three scope confirmations to continue.') : null)
        : h('div', { class: 'pane' }, h('h2', null, 'How import works'),
          h('ol', { class: 'small' },
            h('li', null, 'Choose a fixture or an exported file. Nothing is read until you choose it, and nothing is fetched from anywhere.'),
            h('li', null, 'The file is checked against size, record, column and nesting limits, then parsed as plain text.'),
            h('li', null, 'Only fields PURPLELAB understands are kept. Unsupported event types and duplicates are skipped and counted.'),
            h('li', null, 'You choose the redaction and see a before-and-after preview.'),
            h('li', null, 'For your own data, you confirm the scope. Then the dataset is added in one step, or not at all.'),
            h('li', null, 'Your enabled rules are evaluated on it once. Imported events keep their provenance everywhere, including reports.'))))));
}
function renderWorkspace() {
  const root = $('#p-workspace');
  const size = (() => { try { return JSON.stringify(ws).length; } catch (e) { return 0; } })();
  fill(root, h('h1', null, 'Settings & backup'),
    h('div', { class: 'split' },
      h('div', { class: 'col' },
        h('div', { class: 'pane' }, h('h2', null, 'Where your work is kept'),
          DESK ? h('p', null, store.ok ? 'Your workspace is saved in a SQLite database in this app’s user data folder' + (desk.info ? ' (' + desk.info.dataDir + ')' : '') + '. It stays on this computer and is not synced. About ' + Math.round(size / 1024) + ' KB of data.' : store.msg)
            : h('p', null, store.ok ? 'Your workspace is saved in this browser’s local storage (' + Math.round(size / 1024) + ' KB). It stays on this device and in this browser profile only: it is not synced, and clearing site data deletes it.' : store.msg),
          h('p', { class: 'small mut' }, 'Run history keeps the last ' + MAX_RUNS + ' simulation runs, plus up to ' + MAX_IMPORTS + ' imported datasets. Export a backup to keep anything longer or to move it to another device.')),
        DESK ? h('div', { class: 'pane', id: 'deskBackups' }, h('h2', null, 'Database backups'),
          h('p', { class: 'small mut' }, 'Copies of the database kept next to it. The newest 10 are kept. Restoring checks the backup fully first and backs up the current state before replacing it.'),
          h('div', { class: 'row' }, h('button', { class: 'pri', id: 'deskBackup', onclick: deskBackupNow }, 'Back up now'), h('button', { onclick: deskRefreshBackups }, 'Refresh list')),
          desk.backups ? (desk.backups.length ? h('div', { class: 'col', style: 'margin-top:8px' },
            h('div', { class: 'fld' }, h('label', { for: 'deskSel' }, 'Backup'), h('select', { id: 'deskSel', onchange: e => { desk.restoreSel = e.target.value; } }, desk.backups.map(b => opt(b.name, b.name + ' · ' + Math.round(b.bytes / 1024) + ' KB', b.name === desk.restoreSel)))),
            h('button', { class: 'warn', id: 'deskRestore', onclick: deskRestore }, 'Restore selected backup')) : h('p', { class: 'small mut' }, 'No backups yet.')) : null) : null,
        h('div', { class: 'pane' }, h('h2', null, 'Export backup'),
          h('p', { class: 'small mut' }, 'A versioned JSON file (schema ' + PL.SCHEMA + ' v' + PL.SCHEMA_VERSION + ') with scenarios, rules and versions, runs, imported datasets, alerts and notes. ' + (ws.runs.some(r => r.kind === 'import' && r.source.provenance === 'authorized_import') ? 'It contains data you imported, so it is marked as sensitive.' : 'Marked as synthetic data.')),
          h('div', { class: 'row' }, h('button', { class: 'pri', onclick: () => exportJSON('purplelab-workspace.json', exportObj()) }, dl ? 'Download backup' : 'Copy backup JSON'),
            h('button', { onclick: () => { $('#exportText').value = JSON.stringify(exportObj(), null, 2); toast('Backup JSON shown below.'); } }, 'Show JSON')),
          h('textarea', { id: 'exportText', rows: '6', readonly: true, 'aria-label': 'Backup JSON', style: 'margin-top:8px' })),
        h('div', { class: 'pane' }, h('h2', null, 'Accessibility'),
          h('div', { class: 'fld' }, h('label', { for: 'rmsel' }, 'Motion'), h('select', { id: 'rmsel', onchange: e => { ws.settings.reducedMotion = e.target.value; save(); applyMotion(); } },
            opt('system', 'Follow system setting', ws.settings.reducedMotion === 'system'), opt('on', 'Reduce motion', ws.settings.reducedMotion === 'on'), opt('off', 'Allow motion', ws.settings.reducedMotion === 'off'))),
          h('button', { onclick: () => { $('#shell').classList.toggle('collapsed'); } }, 'Collapse or expand sidebar'))),
      h('div', { class: 'col' },
        h('div', { class: 'pane' }, h('h2', null, 'Import backup'),
          h('p', { class: 'small mut' }, 'Choose a PURPLELAB JSON file, or paste its text. The whole file is checked first; if anything is wrong nothing changes. Imported text is shown as text, never run.'),
          h('input', { type: 'file', id: 'impFile', accept: '.json,application/json', 'aria-label': 'Backup file', onchange: async e => { const f = e.target.files[0]; if (!f) return; if (f.size > PL.LIMITS.maxImportBytes) { showImport({ ok: false, errors: ['File is larger than ' + PL.LIMITS.maxImportBytes / 1048576 + ' MB.'] }); return; } showImport(PL.parseWorkspace(await f.text())); } }),
          h('textarea', { id: 'impText', rows: '5', placeholder: 'or paste JSON here', 'aria-label': 'Paste backup JSON', style: 'margin-top:8px' }),
          h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { id: 'impCheck', onclick: () => showImport(PL.parseWorkspace($('#impText').value)) }, 'Check pasted JSON')),
          h('div', { id: 'impOut', class: 'sec' })),
        h('div', { class: 'pane' }, h('h2', null, 'Reset'),
          h('p', { class: 'small mut' }, 'Replace everything with the original demo workspace.'),
          h('button', { class: 'warn', onclick: resetDemo }, 'Reset workspace')),
        h('div', { class: 'pane' }, h('h2', null, 'What this build is'),
          h('ul', { class: 'small' },
            h('li', null, (DESK ? 'The desktop app' : 'The browser build') + ' covering milestones M0 to M7: Scenario Studio, seeded scheduler, telemetry, visual rules and tests, alerts, SOC cases, coverage, Sigma-subset export, Academy, reports, and read-only replay and import.'),
            h('li', null, 'Simulated events are synthetic. Imported events keep their provenance ("replay" or "authorized import") everywhere. There is no VM, no agent and no live collection.'),
            h('li', null, 'No network requests, no command input, no code evaluation. Rules are typed condition trees.'),
            DESK && desk.info ? h('li', null, 'Desktop ' + desk.info.version + ' · Electron ' + desk.info.electron + ' · database schema ' + desk.info.schema + '.') : null,
            h('li', null, 'Deliberately not built: managing real lab machines, live telemetry, and anything that runs commands.'))))));
  if (DESK && desk.backups === null) deskRefreshBackups();
}
async function deskRefreshBackups() { const r = await DESK.listBackups(); desk.backups = r && r.ok ? r.backups : []; if (!desk.restoreSel && desk.backups[0]) desk.restoreSel = desk.backups[0].name; if (ui.page === 'workspace') renderWorkspace(); }
async function deskBackupNow() {
  if (!(await saveNow())) { toast('Save failed, so no backup was made: ' + store.msg, 'e'); return; }
  const r = await DESK.backup('manual');
  if (r && r.ok) { toast('Backup saved: ' + r.name + (r.pruned.length ? ' (' + r.pruned.length + ' oldest removed)' : '')); desk.restoreSel = r.name; } else toast('Backup failed: ' + ((r && r.errors && r.errors[0]) || 'unknown'), 'e');
  deskRefreshBackups();
}
async function deskRestore() {
  const name = desk.restoreSel; if (!name) return;
  if (!(await confirmBox('Restore this backup?', 'Your current workspace is replaced by "' + name + '". A safety backup of the current state is made first.', 'Restore', true))) return;
  const r = await DESK.restore(name);
  if (!r || !r.ok) { toast('Restore refused: ' + ((r && r.errors && r.errors[0]) || 'unknown'), 'e'); return; }
  const p = PL.parseWorkspace(r.text);
  if (!p.ok) { toast('Restore refused: ' + p.errors[0], 'e'); return; }
  stopLive(true); ws = p.ws; undo.past = []; undo.future = []; ui.sel = null; ui.det.ruleId = ws.rules[0] ? ws.rules[0].id : null; ui.det.result = null; ui.tel.runId = null; ui.al.sel = null;
  toast('Backup restored. Safety copy: ' + r.safetyBackup); desk.backups = null; render();
}
function showImport(r) {
  const out = $('#impOut');
  if (!r.ok) { pendingImport = null; fill(out, h('div', { class: 'valbox err', role: 'alert' }, 'Import rejected. Nothing was changed.', h('ul', null, r.errors.map(e => h('li', null, e))))); return; }
  pendingImport = r.ws;
  fill(out, h('div', { class: 'valbox ok', role: 'status' }, '✓ Valid backup: ' + r.ws.scenarios.length + ' scenarios, ' + r.ws.rules.length + ' rules, ' + r.ws.runs.length + ' runs.'),
    h('button', { class: 'pri', id: 'impApply', onclick: applyImport }, 'Replace my workspace with this backup'));
}
async function applyImport() {
  if (!pendingImport) return;
  if (!(await confirmBox('Replace your workspace?', 'Everything currently in this browser is replaced by the backup. This cannot be undone unless you exported first.', 'Replace', true))) return;
  stopLive(true);
  const next = pendingImport; pendingImport = null;
  for (const run of next.runs) if (run.status === 'playing') run.status = 'paused';
  if (!next.scenarios.length) next.scenarios.push(PL.beginnerScenario());
  if (!next.scenarios.some(s => s.id === next.activeScenarioId)) next.activeScenarioId = next.scenarios[0].id;
  next.settings = Object.assign({ reducedMotion: 'system', speed: 20 }, next.settings); next.progress = next.progress || {};
  next.cases = next.cases || []; next.evaluations = next.evaluations || []; next.academy = next.academy || { lessons: {} };
  ws = next; undo.past = []; undo.future = []; ui.sel = null; ui.det.ruleId = ws.rules[0] ? ws.rules[0].id : null; ui.det.result = null; ui.tel.runId = null; ui.al.sel = null;
  save(true); applyMotion(); toast('Backup imported.'); render();
}

// ---------- global keys & boot ----------
document.addEventListener('keydown', e => {
  if (ui.page !== 'studio' || $('#modal').classList.contains('on')) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName);
  if (e.key === 'Escape' && ui.connectFrom) { ui.connectFrom = null; renderStudio(); toast('Connection cancelled.'); }
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
  else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); }
});
$('#skip').addEventListener('click', () => focusHeading());
$('#collapse').addEventListener('click', () => { const s = $('#shell'); s.classList.toggle('collapsed'); $('#collapse').setAttribute('aria-expanded', String(!s.classList.contains('collapsed'))); });
window.addEventListener('hashchange', route);
if (window.claude && typeof window.claude.use === 'function') window.claude.use('downloads').then(d => { dl = d; if (ui.page === 'workspace') renderWorkspace(); }).catch(() => {});
if (window.innerWidth < 1180) $('#shell').classList.add('collapsed');
async function boot() {
  if (DESK) {
    try {
      const r = await DESK.load();
      if (r && r.ok && r.text) {
        const p = PL.parseWorkspace(r.text);
        if (p.ok) { ws = p.ws; for (const run of ws.runs) if (run.status === 'playing') run.status = 'paused'; ui.det.ruleId = ws.rules[0] ? ws.rules[0].id : null; store.at = null; }
        else setTimeout(() => toast('The local database could not be read, so the demo was loaded instead: ' + p.errors[0], 'e'), 300);
      } else if (r && r.ok) deskSave();
      desk.info = (await DESK.info()) || null;
    } catch (e) { store.ok = false; store.msg = 'Local database unavailable: ' + String(e && e.message || e).slice(0, 120); }
  }
  applyMotion(); renderSave(); route();
}
const desk = { info: null, backups: null, restoreSel: '' };
boot();
window.__purplelab = { get ws() { return ws; }, get live() { return live; }, PL };
}
