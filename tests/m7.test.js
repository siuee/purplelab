// M7: bounded read-only import, provenance, redaction and workspace v4.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const PL = require('../src/domain.js');
global.PL = PL;
const I = require('../src/importer.js');
const R = require('../src/report.js');

const fx = name => fs.readFileSync(path.join(__dirname, '..', 'fixtures', name), 'utf8');
const FIXTURES = ['replay-winlogbeat.ndjson', 'replay-flat.csv', 'replay-eventviewer.xml'];

test('all three bundled fixtures parse to the same 19 supported events', () => {
  const sigs = FIXTURES.map(f => {
    const r = I.importText(fx(f), { fileName: f });
    assert.ok(r.ok, f + ': ' + (r.errors || []).join(' '));
    assert.equal(r.stats.kept, 19, f);
    assert.equal(r.stats.duplicates, 1, f);
    assert.deepEqual(r.stats.unsupported, { 5: 1, 12: 1 }, f);
    return r.records.map(x => [x.eventId, x.host, x.time, x.fields.Image].join('|')).join('\n');
  });
  assert.equal(sigs[0], sigs[1]);
  assert.equal(sigs[1], sigs[2]);
});

test('SEC-02: XML with DOCTYPE, external entities or entity expansion is rejected', () => {
  const xxe = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><Events><Event><System><EventID>1</EventID></System><EventData><Data Name="Image">&x;</Data></EventData></Event></Events>';
  const laughs = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]><Events>&lol2;</Events>';
  const named = '<Events><Event><System><EventID>1</EventID></System><EventData><Data Name="Image">&custom;</Data></EventData></Event></Events>';
  const pi = '<Events><?xml-stylesheet href="http://example.invalid/x.xsl"?><Event/></Events>';
  const decl = '<Events><!ELEMENT a ANY><Event/></Events>';
  for (const [x, re] of [[xxe, /DOCTYPE/], [laughs, /DOCTYPE/], [named, /entity &custom;/], [pi, /processing instructions/], [decl, /declarations/]]) {
    const r = I.parse(x, { fileName: 'bad.xml' });
    assert.equal(r.ok, false);
    assert.match(r.errors[0], re);
  }
});

test('XML depth, balance and bare ampersand checks', () => {
  const deep = '<a>'.repeat(40) + '</a>'.repeat(40);
  assert.match(I.parse(deep, { fileName: 'd.xml' }).errors[0], /nested deeper/);
  assert.match(I.parse('<Events><Event></Events>', { fileName: 'b.xml' }).errors[0], /not balanced/);
  assert.match(I.parse('<Events><Event><System><EventID>1 & 2</EventID></System></Event></Events>', { fileName: 'c.xml' }).errors[0], /bare "&"/);
  const ok = I.parse('<Events><Event><System><EventID>1</EventID><Computer>A&amp;B&#65;</Computer></System></Event></Events>', { fileName: 'e.xml' });
  assert.ok(ok.ok);
  assert.equal(ok.records[0].Computer, 'A&BA');
});

test('size, record, column and depth limits', () => {
  assert.match(I.parse('x'.repeat(I.LIMITS.maxBytes + 1), { fileName: 'big.csv' }).errors[0], /import limit is 5 MB/);
  const many = 'EventID,Image\n' + '1,a\n'.repeat(I.LIMITS.maxRecords + 5);
  assert.match(I.parse(many, { fileName: 'many.csv' }).errors[0], /more than 10000|limit is 10000/);
  const wide = Array.from({ length: 70 }, (_, i) => i ? 'c' + i : 'EventID').join(',') + '\n';
  assert.match(I.parse(wide, { fileName: 'wide.csv' }).errors[0], /columns/);
  const nested = '{"a":' + '['.repeat(30) + ']'.repeat(30) + '}';
  assert.match(I.parse(nested, { fileName: 'n.json' }).errors[0], /nested deeper/);
  assert.match(I.parse('a\u0000b', { fileName: 'x.json' }).errors[0], /binary/);
  assert.match(I.parse('MZ', { fileName: 'x.evtx' }).errors[0], /evtx/);
});

test('CSV quoting, embedded commas, quotes and newlines', () => {
  const csv = 'EventID,Computer,Image,Details\r\n13,LAB-WS01,"C:\\Lab\\A, B.exe","line one\nline ""two"""\r\n';
  const r = I.importText(csv, { fileName: 'q.csv' });
  assert.ok(r.ok);
  assert.equal(r.records[0].fields.Image, 'C:\\Lab\\A, B.exe');
  assert.equal(r.records[0].fields.Details, 'line one\nline "two"');
  assert.match(I.parse('EventID,Image\n1,"open', { fileName: 'u.csv' }).errors[0], /unclosed quote/);
  const short = I.importText('EventID,Image\n1\n1,x\n', { fileName: 's.csv' });
  assert.equal(short.stats.malformed, 1);
});

test('values are truncated, unknown fields dropped, script text stays plain text', () => {
  const rec = { EventID: 1, Computer: 'LAB-WS01', Image: '<script>alert(1)</script>', Details: 'x'.repeat(5000), Secret: 'drop me', UtcTime: '2026-01-05 09:00:00.000' };
  const r = I.importText(JSON.stringify([rec]), { fileName: 'p.json' });
  assert.ok(r.ok);
  assert.equal(r.records[0].fields.Image, '<script>alert(1)</script>');
  assert.equal(r.records[0].fields.Details.length, I.LIMITS.maxValue);
  assert.equal(r.records[0].fields.Secret, undefined);
  assert.equal(r.stats.truncated, 1);
  assert.ok(r.warnings.some(w => /Secret/.test(w)));
  // The report escapes imported text.
  const pin = [{ ruleId: 'r1', version: 1, rule: { title: 'Any', description: '', severity: 'low', attack: [], eventIds: [1], fpNotes: '',
    root: { type: 'group', op: 'AND', negate: false, children: [{ type: 'cond', field: 'Image', op: 'exists', caseSensitive: false, negate: false }] } } }];
  const run = I.buildRun(r.records, { runId: 'imp-x', provenance: 'replay', fileName: 'p.json', format: 'json', redaction: {}, stats: r.stats }, pin);
  const ws = { schema: PL.SCHEMA, schemaVersion: PL.SCHEMA_VERSION, scenarios: [], rules: [], runs: [run], cases: [], evaluations: [], academy: { lessons: {} }, settings: {} };
  const rep = R.buildReport(ws, { scope: 'run', runId: 'imp-x', includeRaw: true });
  assert.ok(!/<script>alert/.test(rep.html));
  assert.match(rep.html, /&lt;script&gt;/);
  assert.equal(rep.data.watermark, R.WATERMARK_REPLAY);
  assert.deepEqual(rep.data.provenance, ['replay']);
});

test('dedupe by host and record id, else by content hash', () => {
  const a = { EventID: 1, Computer: 'H1', EventRecordID: 7, Image: 'a' };
  const b = { EventID: 1, Computer: 'H2', EventRecordID: 7, Image: 'a' };
  const c = { EventID: 22, Computer: 'H1', QueryName: 'x.invalid', UtcTime: '2026-01-05T09:00:00Z' };
  const r = I.importText(JSON.stringify([a, a, b, c, c]), { fileName: 'd.json' });
  assert.equal(r.stats.kept, 3);
  assert.equal(r.stats.duplicates, 2);
});

test('labels become run labels, never event fields, and drive metrics', () => {
  const r = I.importText(fx('replay-flat.csv'), { fileName: 'replay-flat.csv' });
  const red = I.redact(r.records, {});
  const rule = PL.starterRule ? null : null;
  const pinned = [{ ruleId: 'r1', version: 1, rule: { title: 'ExampleApp started', description: '', severity: 'medium', attack: ['T1082'], eventIds: [1], fpNotes: '',
    root: { type: 'group', op: 'AND', negate: false, children: [{ type: 'cond', field: 'Image', op: 'endswith', value: 'ExampleApp.exe', caseSensitive: false, negate: false }] } } }];
  const run = I.buildRun(red.records, { runId: 'imp-1', provenance: 'replay', fileName: 'replay-flat.csv', format: 'csv', redaction: red.summary, stats: r.stats }, pinned);
  assert.equal(run.kind, 'import');
  assert.equal(run.status, 'done');
  assert.ok(run.events.every(e => e.fields.label === undefined && e.fields.Label === undefined && !/"label"/.test(e.raw)));
  assert.equal(Object.keys(run.labels).length, 19);
  assert.equal(run.alerts.length, 3);
  const res = run.events.map(e => ({ id: e.id, r: PL.evaluateRule(pinned[0].rule, e).r }));
  const m = PL.metrics(res, run.labels);
  assert.equal(m.tp, 1);
  assert.equal(m.fp, 2);
  rule;
});

test('redaction: command lines dropped by default, users masked everywhere, hosts optional, custom terms', () => {
  const r = I.importText(fx('replay-winlogbeat.ndjson'), { fileName: 'replay-winlogbeat.ndjson' });
  assert.ok(r.records.some(x => /DEMO-0000-FAKE-KEY/.test(x.fields.CommandLine || '')));
  const red = I.redact(r.records, {});
  const all = JSON.stringify(red.records);
  assert.ok(!/CommandLine/.test(all));
  assert.ok(!/alex\.demo/i.test(all));
  assert.match(all, /C:\\\\Users\\\\USER-1/);
  assert.match(all, /LAB-WS02/);
  const red2 = I.redact(r.records, { dropCommandLine: false, maskUsers: false, maskHosts: true, terms: ['FAKE-KEY', 'x'] });
  const all2 = JSON.stringify(red2.records);
  assert.match(all2, /CommandLine/);
  assert.ok(!/FAKE-KEY/.test(all2));
  assert.match(all2, /\[REDACTED\]/);
  assert.ok(!/LAB-WS0/.test(all2));
  assert.equal(red2.summary.terms, 1, 'terms shorter than 3 characters are ignored');
  const pv = I.preview(r.records, {}, 2);
  assert.equal(pv.length, 2);
  assert.notDeepEqual(pv[0].before, pv[0].after);
});

test('authorized import needs scope confirmation; provenance is recorded honestly', () => {
  const r = I.importText(fx('replay-eventviewer.xml'), { fileName: 'mine.xml' });
  assert.throws(() => I.buildRun(r.records, { runId: 'imp-2', provenance: 'authorized_import', fileName: 'mine.xml', format: 'xml' }, []), /Scope confirmation/);
  const run = I.buildRun(r.records, { runId: 'imp-2', provenance: 'authorized_import', fileName: 'mine.xml', format: 'xml', redaction: {}, stats: r.stats,
    scope: { authorized: true, exportFile: true, reviewed: true } }, []);
  assert.ok(run.events.every(e => e.provenance === 'authorized_import' && e.source === 'import'));
  assert.equal(run.source.provenance, 'authorized_import');
  // Anything other than 'replay' is treated as an authorized import, never as synthetic.
  const odd = I.buildRun(r.records, { runId: 'imp-3', provenance: 'synthetic', fileName: 'x.xml', format: 'xml', redaction: {}, stats: {}, scope: { authorized: true, exportFile: true, reviewed: true } }, []);
  assert.equal(odd.source.provenance, 'authorized_import');
});

test('workspace v4 validates import runs and migrates v3', () => {
  const r = I.importText(fx('replay-flat.csv'), { fileName: 'replay-flat.csv' });
  const run = I.buildRun(r.records, { runId: 'imp-9', provenance: 'replay', fileName: 'replay-flat.csv', format: 'csv', redaction: {}, stats: r.stats }, []);
  const ws = { schema: PL.SCHEMA, schemaVersion: 4, scenarios: [], rules: [], runs: [run], cases: [], evaluations: [], academy: { lessons: {} }, settings: {} };
  assert.deepEqual(PL.validateWorkspace(ws), []);
  const bad = JSON.parse(JSON.stringify(ws)); bad.runs[0].events[0].provenance = 'synthetic';
  assert.match(PL.validateWorkspace(bad).join(' '), /claims to be synthetic/);
  const bad2 = JSON.parse(JSON.stringify(ws)); bad2.runs[0].source.provenance = 'authorized_import'; bad2.runs[0].events.forEach(e => { e.provenance = 'authorized_import'; });
  assert.match(PL.validateWorkspace(bad2).join(' '), /scope confirmation/);
  const bad3 = JSON.parse(JSON.stringify(ws)); delete bad3.runs[0].kind;
  assert.match(PL.validateWorkspace(bad3).join(' '), /unknown kind/);
  const v3 = { schema: PL.SCHEMA, schemaVersion: 3, scenarios: [], rules: [], runs: [], cases: [], evaluations: [], academy: { lessons: {} }, settings: {} };
  const p = PL.parseWorkspace(JSON.stringify(v3));
  assert.ok(p.ok, p.errors.join(' '));
  assert.equal(p.migratedFrom, 3);
  assert.equal(p.ws.schemaVersion, 4);
});

test('network connection rules export to Sigma network_connection', () => {
  const rule = { title: 'Lab connection', description: '', severity: 'low', attack: [], eventIds: [3], fpNotes: '',
    root: { type: 'group', op: 'AND', negate: false, children: [{ type: 'cond', field: 'DestinationHostname', op: 'endswith', value: '.invalid', caseSensitive: false, negate: false }] } };
  const s = PL.toSigma(rule, { id: 'r-net', version: 1 });
  assert.ok(s.yaml, s.unsupported.join(' '));
  assert.match(s.yaml, /category: network_connection/);
});

test('import of 10,000 records stays fast', () => {
  const lines = [];
  for (let i = 0; i < 10000; i++) lines.push(JSON.stringify({ EventID: 1, Computer: 'LAB-WS01', EventRecordID: i, UtcTime: new Date(Date.UTC(2026, 0, 5) + i * 1000).toISOString(), Image: 'C:\\Lab\\App' + (i % 50) + '.exe', User: 'LAB\\u' + (i % 7) }));
  const t = Date.now();
  const r = I.importText(lines.join('\n'), { fileName: 'big.ndjson' });
  const red = I.redact(r.records, {});
  I.buildRun(red.records, { runId: 'imp-big', provenance: 'replay', fileName: 'big.ndjson', format: 'ndjson', redaction: {}, stats: r.stats }, []);
  assert.equal(r.stats.kept, 10000);
  assert.ok(Date.now() - t < 3000, 'took ' + (Date.now() - t) + ' ms');
});

test('report watermark and command-line handling for authorized imports', () => {
  const r = I.importText(fx('replay-winlogbeat.ndjson'), { fileName: 'mine.ndjson' });
  const red = I.redact(r.records, { dropCommandLine: false, maskUsers: false });
  const pin = [{ ruleId: 'r1', version: 1, rule: { title: 'App', description: '', severity: 'low', attack: [], eventIds: [1], fpNotes: '',
    root: { type: 'group', op: 'AND', negate: false, children: [{ type: 'cond', field: 'Image', op: 'endswith', value: 'ExampleApp.exe', caseSensitive: false, negate: false }] } } }];
  const run = I.buildRun(red.records, { runId: 'imp-5', provenance: 'authorized_import', fileName: 'mine.ndjson', format: 'ndjson', redaction: red.summary, stats: r.stats,
    scope: { authorized: true, exportFile: true, reviewed: true } }, pin);
  const ws = { schema: PL.SCHEMA, schemaVersion: PL.SCHEMA_VERSION, scenarios: [], rules: [], runs: [run], cases: [], evaluations: [], academy: { lessons: {} }, settings: {} };
  const rep = R.buildReport(ws, { scope: 'run', runId: 'imp-5' });
  assert.equal(rep.data.watermark, R.WATERMARK_IMPORT);
  assert.ok(!/FAKE-KEY|CommandLine/.test(rep.json), 'command lines removed from the report by default');
  assert.ok(!/alex\.demo/.test(rep.html), 'user names redacted by default');
  assert.ok(rep.data.limitations.some(l => /ground truth/.test(l)));
  const rep2 = R.buildReport(ws, { scope: 'run', runId: 'imp-5', redact: { users: false, hosts: false, commandLine: false } });
  assert.match(rep2.json, /FAKE-KEY/);
});
