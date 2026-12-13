// SQLite adapter: schema, migrations, round trip, transactions, atomic writes, backups and validated restore.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const PL = require('../../../src/domain.js');
global.PL = PL;
const I = require('../../../src/importer.js');
const { Storage, KEEP_BACKUPS } = require('../storage.js');
const initSqlJs = require('sql.js/dist/sql-wasm.js');
let SQL;
test.before(async () => { SQL = await initSqlJs({ wasmBinary: fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm')) }); });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pl-desk-'));
const clone = o => JSON.parse(JSON.stringify(o));

function sampleWs() {
  const sc = PL.beginnerScenario();
  const plan = PL.generateRun(sc, 'run-1');
  const rule = PL.starterRuleDraft();
  const runner = new PL.Runner(plan, [{ ruleId: 'rule-1', version: 1, rule }]);
  runner.play(); runner.advance(plan.totalMs);
  const rec = I.importText(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'fixtures', 'replay-flat.csv'), 'utf8'), { fileName: 'replay-flat.csv' });
  const imp = I.buildRun(I.redact(rec.records, {}).records, { runId: 'imp-1', provenance: 'replay', fileName: 'replay-flat.csv', format: 'csv', redaction: {}, stats: rec.stats }, runner.pinned);
  return { schema: PL.SCHEMA, schemaVersion: PL.SCHEMA_VERSION, scenarios: [sc],
    rules: [{ id: 'rule-1', enabled: true, draft: clone(rule), versions: [{ version: 1, savedAt: 'x', rule }] }],
    runs: [{ id: 'run-1', kind: 'simulation', scenarioId: sc.id, scenarioTitle: sc.title, scenarioRevision: 1, scenarioSnapshot: sc, seed: sc.seed, status: 'done', planned: plan.events.length,
      events: plan.events, labels: plan.labels, alerts: runner.alerts, pinned: runner.pinned, ruleStats: runner.ruleStats }, imp],
    cases: [{ id: 'case-1', title: 'Case', status: 'open', hypothesis: 'h', alternatives: '', recommendation: '', notes: '', alertRefs: [{ runId: 'run-1', alertId: runner.alerts[0].id }], createdAt: 'x', updatedAt: 'x' }],
    evaluations: [{ id: 'e1', ruleId: 'rule-1', ruleTitle: 't', version: 1, datasetId: 'fx-train', at: 'x', attack: [], tp: 1, fp: 0, tn: 0, fn: 0, incPos: 0, incNeg: 0, n: 1 }],
    academy: { lessons: {} }, settings: { speed: 20 }, progress: { visitedStudio: 'x' }, activeScenarioId: sc.id };
}

test('fresh database: migrations table, schema v1, normalized tables with foreign keys and indexes', () => {
  const dir = tmp(); const s = new Storage(SQL, PL, dir);
  assert.equal(s.schemaVersion(), 1);
  const tables = s.all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map(r => r.name);
  for (const t of ['alerts', 'cases', 'evaluations', 'events', 'meta', 'migrations', 'rule_versions', 'rules', 'runs', 'scenarios']) assert.ok(tables.includes(t), t);
  const idx = s.all("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'").map(r => r.name);
  assert.ok(idx.includes('events_by_type') && idx.includes('alerts_by_rule'));
  assert.equal(s.load(), null);
  assert.ok(fs.existsSync(path.join(dir, 'purplelab.sqlite')));
  s.close();
  // Re-open: migrations are not applied twice.
  const s2 = new Storage(SQL, PL, dir);
  assert.equal(s2.all('SELECT COUNT(*) AS n FROM migrations')[0].n, 1);
  s2.close();
});

test('save and load round-trip the whole workspace, including an imported run, across restarts', () => {
  const dir = tmp(); const ws = sampleWs();
  const s = new Storage(SQL, PL, dir);
  const r = s.save(JSON.stringify(ws));
  assert.ok(r.ok, (r.errors || []).join(' '));
  assert.equal(s.all('SELECT COUNT(*) AS n FROM events')[0].n, ws.runs[0].events.length + ws.runs[1].events.length);
  assert.equal(s.all("SELECT COUNT(*) AS n FROM events WHERE provenance = 'replay'")[0].n, 19);
  s.close();
  const s2 = new Storage(SQL, PL, dir);
  const back = JSON.parse(s2.load());
  assert.deepEqual(back, ws);
  s2.close();
});

test('invalid workspace is refused and the stored data is unchanged; failed transactions roll back', () => {
  const dir = tmp(); const s = new Storage(SQL, PL, dir);
  s.save(JSON.stringify(sampleWs()));
  const before = s.load();
  const bad = sampleWs(); bad.runs[0].events[0].provenance = 'live';
  const r = s.save(JSON.stringify(bad));
  assert.equal(r.ok, false);
  assert.equal(s.load(), before);
  assert.throws(() => s.tx(() => { s.db.run('DELETE FROM scenarios'); throw new Error('boom'); }), /boom/);
  assert.equal(s.load(), before, 'rolled back');
  assert.throws(() => s.tx(() => { s.db.run("INSERT INTO events VALUES ('no-such-run', 1, 'x', 1, 'h', 't', 'synthetic', '{}')"); }), /FOREIGN KEY/);
  s.close();
});

test('database file writes are atomic: no temp files are left behind', () => {
  const dir = tmp(); const s = new Storage(SQL, PL, dir);
  for (let i = 0; i < 3; i++) s.save(JSON.stringify(sampleWs()));
  assert.deepEqual(fs.readdirSync(dir).filter(f => f.endsWith('.tmp')), []);
  s.close();
});

test('backups keep the newest 10 and restore validates fully, with a safety backup first', () => {
  const dir = tmp(); let t = Date.UTC(2026, 11, 13, 10, 0, 0);
  const s = new Storage(SQL, PL, dir, { now: () => new Date(t) });
  const ws = sampleWs();
  s.save(JSON.stringify(ws));
  const first = s.backup('first');
  assert.ok(first.ok);
  for (let i = 0; i < 12; i++) { t += 1000; s.backup(); }
  const list = s.listBackups();
  assert.equal(list.length, KEEP_BACKUPS);
  assert.ok(!list.some(b => b.name === first.name), 'oldest pruned');
  // Change the workspace, then restore a backup.
  const changed = clone(ws); changed.scenarios[0].title = 'Changed title';
  s.save(JSON.stringify(changed));
  t += 1000;
  const r = s.restore(list[0].name);
  assert.ok(r.ok, (r.errors || []).join(' '));
  assert.equal(JSON.parse(r.text).scenarios[0].title, ws.scenarios[0].title);
  assert.match(r.safetyBackup, /before-restore/);
  // Path traversal and unknown names are refused.
  for (const n of ['../purplelab.sqlite', 'x.sqlite', '/etc/passwd', 'purplelab-20261213T100000-000Z.sqlite']) assert.equal(s.restore(n).ok, false, n);
  // A corrupt backup is refused and nothing changes.
  const bad = 'purplelab-20261213T110000-000Z-bad.sqlite';
  fs.writeFileSync(path.join(dir, 'backups', bad), 'not a database');
  const now = s.load();
  assert.equal(s.restore(bad).ok, false);
  assert.equal(s.load(), now);
  s.close();
});
