// Unit tests for the domain engine. Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const PL = require('../src/domain.js');

const clone = o => JSON.parse(JSON.stringify(o));
const logical = plan => plan.events.map(e => { const { id, run_id, raw, ...rest } = e; return rest; });

test('RUN-01 same graph and seed give the same logical events and detection outcomes', () => {
  const sc = PL.beginnerScenario();
  const a = PL.generateRun(sc, 'runA'), b = PL.generateRun(sc, 'runB');
  assert.deepEqual(logical(a), logical(b));
  const rule = PL.starterRuleDraft();
  const outA = a.events.map(e => PL.evaluateRule(rule, e).r), outB = b.events.map(e => PL.evaluateRule(rule, e).r);
  assert.deepEqual(outA, outB);
  const c = PL.generateRun(Object.assign(clone(sc), { seed: 43 }), 'runC');
  assert.notDeepEqual(logical(a), logical(c), 'a different seed should change the output');
});

test('RUN-02 cycle is rejected with an explanation and no run', () => {
  const sc = clone(PL.beginnerScenario());
  sc.edges.push({ from: 'n-proc', to: 'n-sysinfo' });
  const v = PL.validateScenario(sc);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => e.startsWith('Cycle detected')));
  assert.throws(() => PL.generateRun(sc, 'r'), /Cycle/);
});

test('RUN-02 event budget over 10,000 is rejected', () => {
  const sc = clone(PL.beginnerScenario());
  sc.settings.background = 500;
  for (let i = 0; i < 60; i++) { const n = PL.newNode('benign_activity', 'b' + i, 0, 0); n.params.eventCount = 200; sc.nodes.push(n); sc.edges.push({ from: 'n-start', to: 'b' + i }, { from: 'b' + i, to: 'n-end' }); }
  const v = PL.validateScenario(sc);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => /Event budget exceeded/.test(e)));
});

test('validator rejects self-loops, missing start/end and unreachable cards', () => {
  const sc = clone(PL.beginnerScenario());
  sc.edges.push({ from: 'n-benign', to: 'n-benign' });
  sc.nodes.push(PL.newNode('delay', 'orphan', 0, 0));
  sc.nodes = sc.nodes.filter(n => n.kind !== 'end');
  const v = PL.validateScenario(sc);
  assert.ok(v.errors.some(e => /itself/.test(e)));
  assert.ok(v.errors.some(e => /exactly one End/.test(e)));
});

test('SEC-01 unknown node kind and extra parameters are rejected; script-like text stays inert data', () => {
  const sc = clone(PL.beginnerScenario());
  sc.nodes.push({ id: 'evil', kind: 'shell_exec', x: 0, y: 0, params: { label: 'x', host: 'LAB-WS01', eventCount: 1, durationSec: 1 } });
  sc.nodes[1].params.command = 'whoami';
  const v = PL.validateScenario(sc);
  assert.ok(v.errors.some(e => /Unknown node kind "shell_exec"/.test(e)));
  assert.ok(v.errors.some(e => /unsupported parameters: command/.test(e)));
  const sc2 = clone(PL.beginnerScenario());
  sc2.nodes[1].params.label = '<img src=x onerror=alert(1)>';
  const plan = PL.generateRun(sc2, 'r');
  assert.ok(plan.events.length > 0, 'label text is data and does not block or alter generation');
  assert.ok(PL.validateScenario(Object.assign(clone(sc2), {})).ok);
});

test('scheduler respects topological order, labels are separate from events, dropout marks missing fields', () => {
  const plan = PL.generateRun(PL.beginnerScenario(), 'r');
  const ts = plan.events.map(e => e.offset);
  assert.deepEqual(ts, [...ts].sort((a, b) => a - b));
  for (const e of plan.events) {
    assert.equal(e.provenance, 'synthetic');
    assert.ok(!('label' in e) && !('label' in e.fields), 'event must not carry its training label');
    assert.ok(['suspicious', 'benign'].includes(plan.labels[e.id]));
  }
  const sysinfoFirst = plan.events.findIndex(e => e.node_id === 'n-sysinfo');
  const procFirst = plan.events.findIndex(e => e.node_id === 'n-proc');
  assert.ok(sysinfoFirst < procFirst);
  const heavy = clone(PL.beginnerScenario()); heavy.settings.dropout = 50;
  const p2 = PL.generateRun(heavy, 'r2');
  const dropped = p2.events.filter(e => e.warnings.length);
  assert.ok(dropped.length > 0);
  dropped.forEach(e => assert.ok(!('ParentImage' in e.fields) || !('Image' in e.fields)));
});

test('three-valued truth tables for AND, OR, NOT', () => {
  const { T, F, U } = PL;
  const vals = [T, F, U];
  const andExp = { TT: T, TF: F, TU: U, FT: F, FF: F, FU: F, UT: U, UF: F, UU: U };
  const orExp = { TT: T, TF: T, TU: T, FT: T, FF: F, FU: U, UT: T, UF: U, UU: U };
  for (const a of vals) for (const b of vals) {
    assert.equal(PL.and3([a, b]), andExp[a + b], 'AND ' + a + b);
    assert.equal(PL.or3([a, b]), orExp[a + b], 'OR ' + a + b);
  }
  assert.equal(PL.not3(T), F); assert.equal(PL.not3(F), T); assert.equal(PL.not3(U), U);
});

test('DET-01 known positive and negative records match as expected with explainable fields', () => {
  const ev = (fields, event_id = 1) => ({ id: 'x', event_id, host: 'LAB-WS01', fields });
  const rule = PL.starterRuleDraft();
  rule.root.children.push({ type: 'cond', field: 'ParentImage', op: 'endswith', value: 'DocViewer.exe', caseSensitive: false, negate: false });
  const pos = PL.evaluateRule(rule, ev({ Image: 'C:\\Lab\\ExampleApp.exe', ParentImage: 'C:\\Lab\\DocViewer.exe' }));
  const neg = PL.evaluateRule(rule, ev({ Image: 'C:\\Lab\\ExampleApp.exe', ParentImage: 'C:\\Lab\\SoftwareCenter.exe' }));
  assert.equal(pos.r, 'T'); assert.equal(neg.r, 'F');
  const failed = neg.trace.filter(t => t.kind === 'cond' && t.r === 'F');
  assert.equal(failed.length, 1); assert.equal(failed[0].field, 'ParentImage'); assert.equal(failed[0].actual, 'C:\\Lab\\SoftwareCenter.exe');
  const out = PL.evaluateRule(rule, ev({ Image: 'C:\\Lab\\ExampleApp.exe' }, 11));
  assert.equal(out.r, 'F'); assert.equal(out.outOfScope, true);
  const cs = { type: 'cond', field: 'Image', op: 'endswith', value: 'exampleapp.exe', caseSensitive: true };
  assert.equal(PL.evalCond(cs, ev({ Image: 'C:\\Lab\\ExampleApp.exe' })).r, 'F');
  assert.equal(PL.evalCond({ ...cs, caseSensitive: false }, ev({ Image: 'C:\\Lab\\ExampleApp.exe' })).r, 'T');
  assert.equal(PL.evalCond({ type: 'cond', field: 'EventID', op: 'gte', value: '11' }, ev({}, 22)).r, 'T');
  assert.equal(PL.evalCond({ type: 'cond', field: 'Image', op: 'gt', value: '3' }, ev({ Image: 'abc' })).r, 'U');
});

test('DET-02 required field absent gives inconclusive, NOT keeps it inconclusive, exists is two-valued', () => {
  const ev = { id: 'x', event_id: 1, host: 'LAB-WS01', fields: { Image: 'C:\\Lab\\ExampleApp.exe' } };
  const c = { type: 'cond', field: 'ParentImage', op: 'endswith', value: 'DocViewer.exe' };
  assert.equal(PL.evalCond(c, ev).r, 'U');
  assert.equal(PL.evalCond({ ...c, negate: true }, ev).r, 'U');
  assert.equal(PL.evalCond({ type: 'cond', field: 'ParentImage', op: 'exists' }, ev).r, 'F');
  const rule = PL.starterRuleDraft();
  rule.root.children.push(c);
  assert.equal(PL.evaluateRule(rule, ev).r, 'U');
  rule.root.op = 'OR';
  assert.equal(PL.evaluateRule(rule, ev).r, 'T', 'T OR U = T');
});

test('MET-01 zero denominators show N/A, not 100%', () => {
  const m = PL.metrics([], {});
  assert.equal(m.precision, null); assert.equal(m.recall, null); assert.equal(m.f1, null); assert.equal(m.n, 0);
  const onlyNeg = PL.metrics([{ id: 'a', r: 'F' }], { a: 'benign' });
  assert.equal(onlyNeg.precision, null); assert.equal(onlyNeg.recall, null); assert.equal(onlyNeg.tn, 1);
});

test('metrics example from the blueprint: 8 TP, 2 FP, 18 TN, 2 FN gives 80/80/80 on 30 events; inconclusive counted separately', () => {
  const results = [], labels = {};
  const add = (n, r, l) => { for (let i = 0; i < n; i++) { const id = r + l + i; results.push({ id, r }); labels[id] = l; } };
  add(8, 'T', 'suspicious'); add(2, 'T', 'benign'); add(18, 'F', 'benign'); add(2, 'F', 'suspicious'); add(3, 'U', 'suspicious');
  const m = PL.metrics(results, labels);
  assert.equal(m.evaluated, 30); assert.equal(m.inconclusive, 3); assert.equal(m.n, 33);
  assert.equal(m.precision, 0.8); assert.equal(m.recall, 0.8); assert.ok(Math.abs(m.f1 - 0.8) < 1e-12);
});

test('RUN-03 runner: pause freezes, step emits exactly one, stop prevents later emissions', () => {
  const plan = PL.generateRun(PL.beginnerScenario(), 'r');
  const run = new PL.Runner(plan, []);
  run.play();
  run.advance(plan.events[2].offset);
  const n1 = run.cursor;
  assert.ok(n1 >= 3);
  run.pause();
  assert.deepEqual(run.advance(1e9), []); assert.equal(run.cursor, n1);
  const stepped = run.step();
  assert.equal(stepped.length, 1); assert.equal(run.cursor, n1 + 1); assert.equal(run.status, 'paused');
  run.stop();
  assert.deepEqual(run.step(), []); run.play(); assert.deepEqual(run.advance(1e9), []);
  assert.equal(run.cursor, n1 + 1); assert.equal(run.status, 'stopped');
});

test('DET-03 rule pinned at run start is not changed by later edits', () => {
  const plan = PL.generateRun(PL.beginnerScenario(), 'r');
  const rule = PL.starterRuleDraft();
  const run = new PL.Runner(plan, [{ ruleId: 'r1', version: 1, rule }]);
  rule.root.children[0].value = 'NothingMatches.exe';
  run.play(); run.advance(plan.totalMs);
  assert.equal(run.status, 'done');
  assert.ok(run.alerts.length > 0, 'alerts come from the pinned copy');
  assert.ok(run.alerts.every(a => a.rule_version === 1));
  assert.equal(run.pinned[0].rule.root.children[0].value, 'ExampleApp.exe');
});

test('rule validation rejects unknown fields/operators, empty groups and over-long values', () => {
  const r = PL.starterRuleDraft();
  r.root.children.push({ type: 'cond', field: 'Password', op: 'regex', value: '.*' });
  r.root.children.push({ type: 'group', op: 'OR', children: [] });
  r.root.children.push({ type: 'cond', field: 'Image', op: 'equals', value: 'x'.repeat(201) });
  const errs = PL.validateRule(r);
  assert.ok(errs.some(e => /Unknown field "Password"/.test(e)));
  assert.ok(errs.some(e => /Unknown operator "regex"/.test(e)));
  assert.ok(errs.some(e => /Empty OR group/.test(e)));
  assert.ok(errs.some(e => /200 characters/.test(e)));
  assert.deepEqual(PL.validateRule(PL.starterRuleDraft()), []);
});

test('starter rule on training fixture shows false positives from benign lookalikes; refined rule removes them', () => {
  const [train] = PL.fixtures();
  const score = rule => PL.metrics(train.events.map(e => ({ id: e.id, r: PL.evaluateRule(rule, e).r })), train.labels);
  const starter = score(PL.starterRuleDraft());
  assert.ok(starter.fp > 0, 'starter rule should have FPs');
  const refined = PL.starterRuleDraft();
  refined.root.children.push({ type: 'cond', field: 'ParentImage', op: 'endswith', value: 'DocViewer.exe', caseSensitive: false, negate: false });
  const m = score(refined);
  assert.equal(m.fp, 0);
  assert.ok(m.tp > 0);
});

function sampleWorkspace() {
  const plan = PL.generateRun(PL.beginnerScenario(), 'run-1');
  const rule = PL.starterRuleDraft();
  const runner = new PL.Runner(plan, [{ ruleId: 'rule-1', version: 1, rule }]);
  runner.play(); runner.advance(plan.totalMs);
  return {
    schema: PL.SCHEMA, schemaVersion: PL.SCHEMA_VERSION, exportedAt: '2026-12-13T00:00:00Z',
    scenarios: [PL.beginnerScenario()],
    rules: [{ id: 'rule-1', enabled: true, draft: clone(rule), versions: [{ version: 1, savedAt: 'x', rule }] }],
    runs: [{ id: 'run-1', kind: 'simulation', scenarioId: 'sc-beginner', scenarioSnapshot: PL.beginnerScenario(), events: plan.events, labels: plan.labels, alerts: runner.alerts, pinned: runner.pinned, status: 'done' }],
    settings: {}, progress: {}, cases: [], evaluations: [], academy: { lessons: {} },
  };
}

test('DATA-02 valid workspace round-trips; malformed imports are rejected whole', () => {
  const ws = sampleWorkspace();
  const ok = PL.parseWorkspace(JSON.stringify(ws));
  assert.equal(ok.ok, true, ok.errors.join(' '));
  assert.equal(PL.parseWorkspace('{"schema": "purplelab.workspace", ').ok, false);
  const bad = clone(ws); bad.runs[0].alerts[0].event_ids = ['ghost'];
  assert.equal(PL.parseWorkspace(JSON.stringify(bad)).ok, false);
  const bad2 = clone(ws); bad2.scenarios[0].nodes[1].kind = 'powershell_block';
  const r2 = PL.parseWorkspace(JSON.stringify(bad2));
  assert.equal(r2.ok, false); assert.ok(r2.errors.some(e => /Unknown node kind/.test(e)));
  const bad3 = clone(ws); bad3.schemaVersion = 99;
  assert.equal(PL.parseWorkspace(JSON.stringify(bad3)).ok, false);
  const bad4 = clone(ws); bad4.runs[0].events[0].fields.Image = { nested: true };
  assert.equal(PL.parseWorkspace(JSON.stringify(bad4)).ok, false);
});

test('SEC-02 oversized import rejected before parsing', () => {
  const big = 'x'.repeat(PL.LIMITS.maxImportBytes + 1);
  const r = PL.parseWorkspace(big);
  assert.equal(r.ok, false); assert.match(r.errors[0], /larger than/);
});

test('engine source contains no dynamic code execution or network APIs', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/domain.js'), 'utf8');
  for (const bad of ['eval(', 'new Function', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'child_process', 'require(\'fs']) assert.ok(!src.includes(bad), bad);
});

// ---------------- M4 ----------------
test('M4/M5 v1 and v2 workspace files are migrated to the current version without losing data', () => {
  const ws = sampleWorkspace();
  const v1 = clone(ws); v1.schemaVersion = 1; delete v1.cases; delete v1.evaluations; delete v1.academy; v1.runs.forEach(r => delete r.kind);
  const v2 = clone(ws); v2.schemaVersion = 2; delete v2.academy; v2.runs.forEach(r => delete r.kind);
  const r2 = PL.parseWorkspace(JSON.stringify(v2));
  assert.equal(r2.ok, true, r2.errors.join(' ')); assert.equal(r2.migratedFrom, 2); assert.deepEqual(r2.ws.academy, { lessons: {} }); assert.deepEqual(r2.ws.cases, v2.cases);
  const r = PL.parseWorkspace(JSON.stringify(v1));
  assert.equal(r.ok, true, r.errors.join(' '));
  assert.equal(r.migratedFrom, 1);
  assert.equal(r.ws.schemaVersion, PL.SCHEMA_VERSION);
  assert.deepEqual(r.ws.academy, { lessons: {} });
  assert.deepEqual(r.ws.cases, []); assert.deepEqual(r.ws.evaluations, []);
  assert.deepEqual(r.ws.runs, v1.runs.map(x => Object.assign({}, x, { kind: 'simulation' }))); assert.deepEqual(r.ws.rules, v1.rules); assert.deepEqual(r.ws.scenarios, v1.scenarios);
});

test('M4 cases must reference alerts that exist; bad evaluations rejected', () => {
  const ws = sampleWorkspace();
  const a = ws.runs[0].alerts[0];
  ws.cases.push({ id: 'case-1', title: 'Doc viewer chain', status: 'open', hypothesis: 'h', alternatives: '', recommendation: '', notes: '', alertRefs: [{ runId: 'run-1', alertId: a.id }], createdAt: 'x' });
  assert.equal(PL.parseWorkspace(JSON.stringify(ws)).ok, true);
  const bad = clone(ws); bad.cases[0].alertRefs[0].alertId = 'ghost';
  assert.equal(PL.parseWorkspace(JSON.stringify(bad)).ok, false);
  const bad2 = clone(ws); bad2.cases[0].status = 'deleted';
  assert.equal(PL.parseWorkspace(JSON.stringify(bad2)).ok, false);
  const bad3 = clone(ws); bad3.evaluations.push({ ruleId: 'r', version: 0, datasetId: 'd', tp: 1, fp: 0, tn: 0, fn: 0, incPos: 0, incNeg: 0, n: 1, attack: [] });
  assert.equal(PL.parseWorkspace(JSON.stringify(bad3)).ok, false);
});

test('M4 evidence graph: run-scoped process nodes, parent chain, unobserved parent, children, trace', () => {
  const ws = sampleWorkspace(), run = ws.runs[0];
  const sys = run.events.filter(e => e.node_id === 'n-sysinfo').pop();
  const g = PL.evidenceGraph([{ run, eventIds: [sys.id] }]);
  const me = g.nodes.find(n => n.guid === sys.process_guid);
  assert.ok(me.seed && me.observed);
  const parent = g.nodes.find(n => n.guid === sys.parent_guid);
  assert.equal(parent.observed, false, 'document viewer never appears as a process event');
  assert.equal(parent.image, 'C:\\Lab\\DocViewer.exe');
  assert.ok(g.edges.some(e => e.from === parent.key && e.to === me.key));
  const kids = g.edges.filter(e => e.from === me.key);
  assert.ok(kids.length >= 1, 'process discovery children are linked');
  assert.ok(g.nodes.every(n => n.key.startsWith(run.id + '|')));
  const tr = PL.traceSet(g, me.key);
  assert.ok(tr.has(parent.key) && kids.every(k => tr.has(k.to)));
  // the same GUID in another run is a different process
  const run2 = clone(run); run2.id = 'run-2';
  const g2 = PL.evidenceGraph([{ run, eventIds: [sys.id] }, { run: run2, eventIds: [sys.id] }]);
  assert.equal(g2.nodes.length, g.nodes.length * 2);
});

test('M4 evidence graph flags a looping parent chain instead of hanging', () => {
  const run = { id: 'r', events: [
    { id: 'a', event_id: 1, host: 'H', process_guid: 'p1', parent_guid: 'p2', fields: { Image: 'A' } },
    { id: 'b', event_id: 1, host: 'H', process_guid: 'p2', parent_guid: 'p1', fields: { Image: 'B' } }] };
  const g = PL.evidenceGraph([{ run, eventIds: ['a'] }]);
  assert.equal(g.cycle, true);
  assert.equal(g.nodes.length, 2);
});

test('M4 coverage reports counts and evidence-based states, never percentages', () => {
  const empty = PL.coverage({ runs: [], rules: [], evaluations: [] });
  assert.ok(Object.values(empty).every(c => c.status === 'not tested'));
  const ws = sampleWorkspace();
  let cov = PL.coverage(ws);
  assert.equal(cov.T1082.status, 'detected', 'starter rule alerts on modeled sysinfo events');
  assert.equal(cov.T1082.detected, cov.T1082.events);
  assert.equal(cov.T1057.status, 'missed', 'TaskLister events are not matched by the starter rule');
  assert.equal(cov.T1083.status, 'not tested');
  // no pinned rules: telemetry only
  const noRules = clone(ws); noRules.runs[0].pinned = []; noRules.runs[0].alerts = [];
  cov = PL.coverage(noRules);
  assert.equal(cov.T1082.status, 'telemetry available');
  assert.equal(cov.T1082.unevaluated, cov.T1082.events);
  noRules.evaluations.push({ ruleId: 'rule-1', version: 1, datasetId: 'fx', tp: 1, fp: 0, tn: 0, fn: 0, incPos: 0, incNeg: 0, n: 1, attack: ['T1082'] });
  assert.equal(PL.coverage(noRules).T1082.status, 'rule tested');
  // missing ParentImage makes a refined rule inconclusive, not missed
  const inc = clone(ws);
  inc.runs[0].pinned[0].rule.root.children = [{ type: 'cond', field: 'ParentImage', op: 'endswith', value: 'DocViewer.exe', caseSensitive: false, negate: false }];
  inc.runs[0].alerts = [];
  inc.runs[0].events.filter(e => e.node_id === 'n-sysinfo').forEach(e => { delete e.fields.ParentImage; });
  assert.equal(PL.coverage(inc).T1082.status, 'inconclusive');
  for (const c of Object.values(PL.coverage(ws))) for (const v of Object.values(c)) assert.ok(typeof v !== 'number' || Number.isInteger(v), 'only whole counts');
});

test('M4 Sigma export: supported subset translates; unsupported features are flagged, not guessed', () => {
  const r = PL.starterRuleDraft();
  const s = PL.toSigma(r, { ruleId: 'rule-starter', version: 1, savedAt: '2026-12-13T00:00:00Z' });
  assert.match(s.yaml, /category: process_creation/);
  assert.match(s.yaml, /Image\|endswith: 'ExampleApp\.exe'/);
  assert.match(s.yaml, /condition: selection_1\n/);
  assert.match(s.yaml, /- attack\.t1082/);
  assert.match(s.yaml, /synthetic data\. Not a production detection/);
  assert.equal(s.yaml, PL.toSigma(r, { ruleId: 'rule-starter', version: 1, savedAt: '2026-12-13T00:00:00Z' }).yaml, 'deterministic');
  const multi = clone(r); multi.eventIds = [1, 11];
  assert.equal(PL.toSigma(multi).yaml, null);
  assert.match(PL.toSigma(multi).unsupported[0], /one log source/);
  const act = clone(r); act.root.children.push({ type: 'cond', field: 'Activity', op: 'contains', value: 'x' });
  assert.match(PL.toSigma(act).unsupported.join(' '), /Activity/);
  const eid = clone(r); eid.root.children.push({ type: 'cond', field: 'EventID', op: 'equals', value: '1' });
  assert.match(PL.toSigma(eid).unsupported.join(' '), /event scope/);
  const neg = clone(r); neg.root.children.push({ type: 'cond', field: 'ParentImage', op: 'endswith', value: 'X', negate: true });
  assert.ok(PL.toSigma(neg).warnings.some(w => /NOT behaves differently/.test(w)));
  assert.equal(PL.sigmaLiteral('a*b?c\\'), 'a\\*b\\?c\\\\');
  assert.equal(PL.sigmaLiteral('C:\\Lab\\x'), 'C:\\Lab\\x', 'ordinary path backslashes stay as they are');
  assert.match(PL.stableUuid('x'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
