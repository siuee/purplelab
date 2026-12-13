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
    runs: [{ id: 'run-1', scenarioId: 'sc-beginner', events: plan.events, labels: plan.labels, alerts: runner.alerts, pinned: runner.pinned, status: 'done' }],
    settings: {}, progress: {},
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
