// Unit tests for M5 Academy, reports, templates and the registry model. Run: node --test tests/m5.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const PL = require('../src/domain.js');
const A = require('../src/academy.js');
const RP = require('../src/report.js');
const clone = o => JSON.parse(JSON.stringify(o));

function ws0() {
  const sc = PL.beginnerScenario();
  const plan = PL.generateRun(sc, 'run-1');
  const rule = PL.starterRuleDraft();
  const runner = new PL.Runner(plan, [{ ruleId: 'rule-starter', version: 1, rule }]);
  runner.play(); runner.advance(plan.totalMs);
  return { schema: PL.SCHEMA, schemaVersion: PL.SCHEMA_VERSION, scenarios: [sc],
    rules: [{ id: 'rule-starter', enabled: true, draft: clone(rule), versions: [{ version: 1, savedAt: 'x', rule }] }],
    runs: [{ id: 'run-1', kind: 'simulation', scenarioId: sc.id, scenarioTitle: sc.title, scenarioRevision: 1, scenarioSnapshot: sc, seed: sc.seed, status: 'done', planned: plan.events.length, events: plan.events, labels: plan.labels, alerts: runner.alerts, pinned: runner.pinned, ruleStats: runner.ruleStats }],
    cases: [], evaluations: [], academy: { lessons: {} }, settings: {}, progress: {} };
}

test('templates: all six blueprint scenarios validate, run deterministically and include benign lookalikes', () => {
  const t = PL.templates();
  assert.equal(t.length, 6);
  for (const { id } of t) {
    const sc = PL.fromTemplate(id);
    const v = PL.validateScenario(sc);
    assert.ok(v.ok, id + ': ' + v.errors.join(' '));
    const a = PL.generateRun(sc, 'a'), b = PL.generateRun(sc, 'b');
    assert.deepEqual(a.events.map(e => e.fields), b.events.map(e => e.fields), id);
    assert.ok(Object.values(a.labels).includes('benign') && Object.values(a.labels).includes('suspicious'), id + ' has both labels');
  }
  assert.throws(() => PL.fromTemplate('nope'));
});

test('registry model emits inert event 13 records with benign and modeled writes; Sigma maps it to registry_set', () => {
  const sc = PL.fromTemplate('tpl-registry');
  const plan = PL.generateRun(sc, 'r');
  const reg = plan.events.filter(e => e.event_id === 13);
  assert.ok(reg.length >= 8);
  assert.ok(reg.every(e => /^HK(LM|CU)\\SOFTWARE\\Example/.test(e.fields.TargetObject) && /fictional/.test(e.fields.Details)));
  const labels = new Set(reg.map(e => plan.labels[e.id]));
  assert.ok(labels.has('benign') && labels.has('suspicious'));
  const rule = { title: 'Inventory marker', description: '', severity: 'low', attack: [], eventIds: [13], fpNotes: '', root: { type: 'group', op: 'AND', negate: false, children: [{ type: 'cond', field: 'TargetObject', op: 'contains', value: '\\ExampleLab\\', caseSensitive: false, negate: false }] } };
  assert.deepEqual(PL.validateRule(rule), []);
  const s = PL.toSigma(rule, { ruleId: 'x', version: 1 });
  assert.match(s.yaml, /category: registry_set/);
  assert.ok(s.yaml.includes("TargetObject|contains: '\\ExampleLab\\\\'"), 'trailing backslash escaped for Sigma: ' + s.yaml);
});

test('academy: 12 lessons with tasks, hints, quizzes of 3 or more, valid answers; nothing locked after M7', () => {
  assert.equal(A.LESSONS.length, 12);
  assert.equal(new Set(A.LESSONS.map(l => l.id)).size, 12);
  assert.deepEqual(A.LESSONS.map(l => l.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  for (const l of A.LESSONS) {
    assert.ok(l.concept.length >= 3 && l.tasks.length >= 2 && l.hints.length >= 2 && l.diagram.length >= 3, l.id);
    assert.ok(l.quiz.length >= 3, l.id);
    for (const q of l.quiz) assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length && q.why, l.id + ': ' + q.q);
    for (const t of l.tasks) assert.ok(t.manual || typeof t.check === 'function', l.id + '/' + t.id);
    assert.ok(/^[a-z0-9-]{1,40}$/.test(l.id));
  }
  assert.equal(A.LOCKED.length, 0);
});

test('academy: tasks are checked from workspace state, not clicks; lesson needs tasks and a passing quiz', () => {
  const ws = ws0();
  const l6 = A.LESSONS.find(l => l.id === 'visual-rules');
  let st = A.lessonState(ws, l6);
  assert.equal(st.tasksDone, 0); assert.equal(st.done, false);
  const r = ws.rules[0];
  const v2 = clone(r.versions[0].rule); v2.root.children.push({ type: 'cond', field: 'ParentImage', op: 'endswith', value: 'DocViewer.exe', caseSensitive: false, negate: false });
  r.versions.push({ version: 2, savedAt: 'y', rule: v2 });
  ws.evaluations.push({ ruleId: r.id, version: 2, datasetId: 'fx-train', tp: 2, fp: 0, tn: 30, fn: 2, incPos: 0, incNeg: 1, n: 35, attack: ['T1082'] });
  st = A.lessonState(ws, l6);
  assert.equal(st.tasksDone, 2); assert.equal(st.done, false, 'quiz not passed yet');
  const g = A.gradeQuiz(l6, l6.quiz.map(q => q.answer));
  assert.equal(g.score, 3);
  const g2 = A.gradeQuiz(l6, l6.quiz.map((q, i) => i === 0 ? (q.answer + 1) % q.options.length : q.answer));
  assert.equal(g2.score, 2); assert.equal(g2.results[0].correct, false);
  ws.academy.lessons[l6.id] = { manual: [], quizAttempts: [{ at: 'x', score: 1, total: 3 }], hints: 1 };
  assert.equal(A.lessonState(ws, l6).done, false, '1 of 3 does not pass');
  ws.academy.lessons[l6.id].quizAttempts.push({ at: 'y', score: 2, total: 3 });
  st = A.lessonState(ws, l6);
  assert.equal(st.done, true); assert.equal(st.best, 2); assert.equal(st.attempts, 2);
  assert.throws(() => A.gradeQuiz(l6, [0]));
  // manual tasks need explicit completion
  const l1 = A.LESSONS[0];
  ws.scenarios.push(Object.assign(PL.fromTemplate('tpl-dns'), { id: 'mine' }));
  st = A.lessonState(ws, l1);
  assert.deepEqual(st.tasks.map(t => t.done), [false, true]);
  // every lesson state computes on an empty workspace without throwing
  const empty = ws0(); empty.runs = []; empty.cases = []; empty.evaluations = [];
  for (const l of A.LESSONS) assert.equal(A.lessonState(empty, l).done, false);
});

test('academy progress is validated on import', () => {
  const ws = ws0();
  ws.academy.lessons['visual-rules'] = { manual: [], quizAttempts: [{ at: 'x', score: 2, total: 3 }], hints: 0 };
  assert.equal(PL.parseWorkspace(JSON.stringify(ws)).ok, true);
  const bad = clone(ws); bad.academy.lessons['visual-rules'].quizAttempts[0].score = 9;
  assert.equal(PL.parseWorkspace(JSON.stringify(bad)).ok, false);
  const bad2 = clone(ws); bad2.settings.savedViews = [{ name: 'x'.repeat(100), filters: {} }];
  assert.equal(PL.parseWorkspace(JSON.stringify(bad2)).ok, false);
});

test('report: watermark, exact sources, redaction, escaping, no scripts, N/A metrics', () => {
  const ws = ws0();
  ws.cases.push({ id: 'c1', title: '<script>alert(1)</script> case', status: 'closed', hypothesis: 'LAB\\trainee opened a document', alternatives: 'a', recommendation: 'r', notes: '<img src=x onerror=alert(1)>', alertRefs: ws.runs[0].alerts.slice(0, 2).map(a => ({ runId: 'run-1', alertId: a.id })), createdAt: 'x' });
  ws.evaluations.push({ ruleId: 'rule-starter', ruleTitle: 'ExampleApp started', version: 1, datasetId: 'fx-train', tp: 0, fp: 0, tn: 5, fn: 0, incPos: 0, incNeg: 0, n: 5, attack: ['T1082'] });
  const r = RP.buildReport(ws, { scope: 'case', caseId: 'c1', redact: { users: true, hosts: true } });
  assert.ok(r.html.startsWith('<!DOCTYPE html>'));
  assert.equal((r.html.match(/SYNTHETIC TRAINING DATA/g) || []).length >= 2, true);
  assert.ok(!/<script/i.test(r.html), 'no script tags, even from a hostile title');
  assert.ok(!/<img/i.test(r.html));
  assert.ok(r.html.includes('&lt;script&gt;'));
  assert.ok(!r.html.includes('trainee') && !r.json.includes('trainee'), 'user names redacted in fields, raw records and case text');
  assert.ok(!r.html.includes('LAB-WS01') && !r.json.includes('"LAB-WS01"'), 'hosts redacted');
  assert.equal(r.data.sources.length, 2);
  assert.deepEqual(r.data.sources.map(s => s.id), ws.cases[0].alertRefs.map(x => ws.runs[0].alerts.find(a => a.id === x.alertId).event_ids[0]));
  assert.ok(r.data.sources.every(s => s.provenance === 'synthetic'));
  assert.equal(r.data.evaluations[0].precision, 'N/A (0/0)');
  assert.equal(r.data.alerts.length, 2);
  assert.ok(r.data.rules[0].logic.includes('ExampleApp.exe'));
  const plain = RP.buildReport(ws, { scope: 'workspace', redact: { users: false, hosts: false } });
  assert.ok(plain.json.includes('trainee'));
  assert.throws(() => RP.buildReport(ws, { scope: 'case', caseId: 'missing' }));
  const run = RP.buildReport(ws, { scope: 'run', runId: 'run-1', includeRaw: false });
  assert.ok(run.data.sources.every(s => s.raw === undefined));
});

test('performance: a 10,000-event scenario generates and evaluates quickly', () => {
  const sc = PL.fromTemplate('tpl-multistage');
  sc.settings.background = 500;
  sc.nodes.filter(n => PL.KINDS[n.kind].emits).forEach(n => { n.params.eventCount = 200; n.params.durationSec = 3600; });
  const budget = sc.nodes.reduce((s, n) => s + n.params.eventCount, 0) + 500;
  const t0 = Date.now();
  const plan = PL.generateRun(sc, 'big');
  const runner = new PL.Runner(plan, [{ ruleId: 'r', version: 1, rule: PL.starterRuleDraft() }]);
  runner.play(); runner.advance(plan.totalMs);
  const ms = Date.now() - t0;
  assert.equal(plan.events.length, budget);
  assert.ok(budget <= 10000);
  assert.equal(runner.status, 'done');
  assert.ok(ms < 3000, 'took ' + ms + ' ms');
});
