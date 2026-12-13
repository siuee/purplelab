// End-to-end tests in a real Chrome via Playwright. Run: node build.js && node --test tests/e2e.test.js
// SHOTS=<dir> saves screenshots there.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const URL = 'file://' + path.join(__dirname, '..', 'dist', 'index.html');
const SHOTS = process.env.SHOTS || null;
let browser, ctx, page;
const problems = [], requests = [], dialogs = [];

async function shot(name) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } }
const ws = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__purplelab.ws)));
const nodeCount = async () => (await ws()).scenarios.find(s => s.id === 'sc-beginner').nodes.length;
async function goto(hash) { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForTimeout(150); }

test.before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url()); });
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(URL);
});
test.after(async () => { await browser.close(); });

test('M0/M4 shell: every route renders, demo dataset loads, disabled items explain why', async () => {
  await page.waitForSelector('#p-home h1');
  for (const h of ['home', 'studio', 'telemetry', 'detection', 'alerts', 'cases', 'coverage', 'attack', 'workspace']) {
    await goto(h);
    assert.ok(await page.locator('#p-' + h).isVisible(), h + ' visible');
    assert.ok((await page.locator('#p-' + h).innerText()).length > 20, h + ' has content');
  }
  const disabled = page.locator('nav button[disabled]');
  assert.equal(await disabled.count(), 3);
  assert.match(await disabled.first().innerText(), /planned M7/);
  await goto('home'); await shot('01-home');
});

test('UI-01 drag a card onto the canvas, connect it by dragging a port, save, reload: restored', async () => {
  await goto('studio');
  const before = await nodeCount();
  await page.dragAndDrop('.pal-item[data-kind="dns_activity"]', '#canvas', { targetPosition: { x: 1000, y: 430 } });
  assert.equal(await nodeCount(), before + 1);
  let sc = (await ws()).scenarios[0];
  const added = sc.nodes[sc.nodes.length - 1];
  assert.equal(added.kind, 'dns_activity');
  // connect n-proc -> new node by dragging from the output port
  const port = page.locator('.node[data-id="n-proc"] .port.out');
  const pb = await port.boundingBox(), tb = await page.locator('.node[data-id="' + added.id + '"]').boundingBox();
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + 60, tb.y + 30, { steps: 8 });
  await page.mouse.up();
  // connect new node -> End using the inspector
  await page.locator('.node[data-id="' + added.id + '"]').focus();
  await page.selectOption('#ctgt', 'n-end');
  await page.click('#insp button:has-text("Connect")');
  sc = (await ws()).scenarios[0];
  assert.ok(sc.edges.some(e => e.from === 'n-proc' && e.to === added.id), 'drag-connected');
  assert.ok(sc.edges.some(e => e.from === added.id && e.to === 'n-end'), 'inspector-connected');
  // move node by mouse drag
  const nb = await page.locator('.node[data-id="' + added.id + '"]').boundingBox();
  await page.mouse.move(nb.x + 90, nb.y + 40); await page.mouse.down(); await page.mouse.move(nb.x + 150, nb.y + 80, { steps: 5 }); await page.mouse.up();
  await page.click('.sbar button:has-text("Validate")');
  assert.match(await page.locator('#insp .valbox').innerText(), /Valid/);
  await page.click('.sbar button:has-text("Save revision")');
  const saved = (await ws()).scenarios[0];
  const moved = saved.nodes.find(n => n.id === added.id);
  assert.ok(moved.x > added.x + 40, 'mouse move changed position');
  await shot('02-studio');
  await page.reload(); await goto('studio');
  const after = (await ws()).scenarios[0];
  assert.deepEqual(after.nodes, saved.nodes, 'coordinates and settings restored');
  assert.deepEqual(after.edges, saved.edges, 'edges restored');
  assert.equal(after.revision, saved.revision);
});

test('UI-02 keyboard Add, Move and Connect work without a mouse', async () => {
  await goto('studio');
  await page.locator('.node[data-id="n-sysinfo"]').focus();
  const before = await nodeCount();
  await page.locator('.pal-item[data-kind="file_activity"] button').focus();
  await page.keyboard.press('Enter');
  let sc = (await ws()).scenarios[0];
  assert.equal(sc.nodes.length, before + 1);
  const n = sc.nodes[sc.nodes.length - 1];
  assert.ok(sc.edges.some(e => e.from === 'n-sysinfo' && e.to === n.id), 'inserted after selected card');
  assert.ok(sc.edges.some(e => e.from === n.id && e.to === 'n-proc'), 'outgoing edges moved to new card');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.id), n.id, 'focus moves to the new card');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
  sc = (await ws()).scenarios[0];
  const m = sc.nodes.find(x => x.id === n.id);
  assert.equal(m.x, n.x + 20); assert.equal(m.y, n.y + 50);
  // keyboard connect: C on the new card, then Enter on the checkpoint
  await page.keyboard.press('c');
  await page.locator('.node[data-id="n-check"]').focus();
  await page.keyboard.press('Enter');
  sc = (await ws()).scenarios[0];
  assert.ok(sc.edges.some(e => e.from === n.id && e.to === 'n-check'));
  // undo removes that connection, redo restores it
  await page.locator('.node[data-id="n-check"]').focus();
  await page.keyboard.press('Control+z');
  assert.ok(!(await ws()).scenarios[0].edges.some(e => e.from === n.id && e.to === 'n-check'));
  await page.keyboard.press('Control+y');
  assert.ok((await ws()).scenarios[0].edges.some(e => e.from === n.id && e.to === 'n-check'));
});

test('RUN-02 (UI) a loop is rejected with an explanation; an invalid graph cannot run', async () => {
  await goto('studio');
  await page.locator('.node[data-id="n-proc"]').focus();
  await page.selectOption('#ctgt', 'n-benign');
  await page.click('#insp button:has-text("Connect")');
  assert.match(await page.locator('#toast').innerText(), /loop/);
  assert.ok(!(await ws()).scenarios[0].edges.some(e => e.from === 'n-proc' && e.to === 'n-benign'));
  // break the graph: remove the only connection into End's predecessor and try to run
  await page.locator('.node[data-id="n-check"]').focus();
  const n = (await ws()).scenarios[0].edges.length;
  await page.locator('#insp button[aria-label="Remove connection to End"]').click();
  assert.equal((await ws()).scenarios[0].edges.length, n - 1);
  const runsBefore = (await ws()).runs.length;
  await page.click('#playB');
  assert.equal((await ws()).runs.length, runsBefore, 'no run created');
  assert.match(await page.locator('#insp').innerText(), /does not lead to End|problem/);
  await page.locator('.node[data-id="n-check"]').focus();
  await page.keyboard.press('Control+z');
  assert.equal((await ws()).scenarios[0].edges.length, n);
});

test('RUN-03 (UI) play, pause freezes the clock, step emits one, stop cancels the rest', async () => {
  await goto('studio');
  await page.selectOption('#speed', '20');
  await page.click('#playB');
  await page.waitForFunction(() => window.__purplelab.ws.runs[0] && window.__purplelab.ws.runs[0].events.length >= 3, null, { timeout: 15000 });
  await page.click('#playB'); // pause
  const r1 = (await ws()).runs[0];
  assert.equal(r1.status, 'paused');
  await page.waitForTimeout(800);
  const r2 = (await ws()).runs[0];
  assert.equal(r2.events.length, r1.events.length, 'no events while paused');
  assert.equal(r2.now, r1.now, 'virtual clock frozen');
  await page.click('#stepB');
  assert.equal((await ws()).runs[0].events.length, r1.events.length + 1, 'step emits exactly one');
  await page.click('#stopB');
  const r3 = (await ws()).runs[0];
  assert.equal(r3.status, 'stopped');
  await page.click('#stepB'); // starts or resumes nothing on a stopped run? It starts a new run only via New run/Run.
  await page.waitForTimeout(800);
  const stoppedRun = (await ws()).runs.find(r => r.id === r3.id);
  assert.equal(stoppedRun.events.length, r3.events.length, 'no phantom events after stop');
  assert.ok(stoppedRun.events.length < stoppedRun.planned);
});

test('RUN-01 (UI) two full runs with the same seed give identical logical events and alerts', async () => {
  await goto('studio');
  await page.selectOption('#speed', '200');
  const full = async () => {
    await page.click('#newRunB');
    await page.waitForFunction(() => window.__purplelab.ws.runs[0].status === 'done', null, { timeout: 30000 });
    return (await ws()).runs[0];
  };
  const a = await full(), b = await full();
  const strip = r => r.events.map(e => [e.seq, e.offset, e.host, e.event_id, e.node_id, e.process_guid, JSON.stringify(e.fields)].join('|'));
  assert.equal(a.events.length, a.planned);
  assert.deepEqual(strip(a), strip(b));
  assert.deepEqual(a.alerts.map(x => x.event_ids[0].split(':')[1]), b.alerts.map(x => x.event_ids[0].split(':')[1]));
  assert.ok(a.alerts.length > 0, 'starter rule fires');
  await shot('03-studio-after-run');
});

test('M2 telemetry: filter, inspect fields, provenance, lineage and raw record; labels hidden by default', async () => {
  await goto('telemetry');
  const rows = page.locator('#p-telemetry tbody tr');
  assert.ok(await rows.count() > 10);
  assert.equal(await page.locator('#p-telemetry th:has-text("Label")').count(), 0);
  await page.selectOption('#tnode', 'n-proc');
  const filtered = await rows.count();
  assert.ok(filtered >= 1 && filtered <= 3);
  await rows.first().click();
  const insp = await page.locator('#p-telemetry .pane').innerText();
  assert.match(insp, /synthetic \(simulation, not a real Windows event\)/);
  assert.match(insp, /TaskLister\.exe/);
  assert.match(insp, /Process lineage/);
  assert.match(insp, /ExampleApp\.exe/, 'lineage shows parent ExampleApp');
  assert.match(insp, /Parent not observed in this telemetry|unknown/);
  assert.match(insp, /Synthetic training record/);
  await page.selectOption('#tnode', '');
  await page.check('#tlabels');
  assert.equal(await page.locator('#p-telemetry th:has-text("Label")').count(), 1);
  await shot('04-telemetry');
  await page.uncheck('#tlabels');
});

test('M3 detection: build the refined rule visually, save v2, test metrics, compare versions', async () => {
  await goto('detection');
  await page.click('#builder button:has-text("+ Condition")');
  const conds = page.locator('#builder .cond');
  assert.equal(await conds.count(), 2);
  const c = conds.nth(1);
  await c.locator('select[aria-label="Field"]').selectOption('ParentImage');
  await c.locator('select[aria-label="Operator"]').selectOption('endswith');
  await page.locator('#builder .cond').nth(1).locator('input[aria-label="Value"]').fill('DocViewer.exe');
  assert.match(await page.locator('#logic').innerText(), /ParentImage ends with "DocViewer\.exe"/);
  await page.click('button:has-text("Save as v2")');
  const r = (await ws()).rules[0];
  assert.equal(r.versions.length, 2);
  await page.selectOption('#dds', 'fx-train');
  await page.selectOption('#dtg', 'v1');
  await page.click('#runtest');
  const t1 = await page.locator('#testout').innerText();
  const fp1 = Number(/(\d+)\s*FP · false positive/.exec(t1)[1]);
  assert.ok(fp1 > 0, 'v1 has false positives on benign lookalikes');
  await page.selectOption('#dtg', 'v2');
  await page.click('#runtest');
  const t2 = await page.locator('#testout').innerText();
  assert.match(t2, /0\s*FP · false positive/);
  assert.match(t2, /inconclusive/);
  await page.click('#testout button:has-text("Inconclusive")');
  const incRows = await page.locator('#testout tbody tr').count();
  if (incRows) { await page.locator('#testout tbody tr').first().click(); assert.match(await page.locator('#testout').innerText(), /field missing/); }
  await page.selectOption('#cmpA', 'v1'); await page.selectOption('#cmpB', 'v2');
  await page.click('button:has-text("Compare")');
  assert.match(await page.locator('#p-detection').innerText(), /events changed outcome/);
  await shot('05-detection');
});

test('DET-03 + SOC-01 alert opens the exact event and keeps the rule version pinned at run start', async () => {
  await goto('alerts');
  const first = page.locator('#p-alerts .alist button').first();
  await first.click();
  const sel = await page.evaluate(() => { const w = window.__purplelab.ws; for (const r of w.runs) for (const a of r.alerts) return { a, run: r.id, ev: r.events.find(e => e.id === a.event_ids[0]) }; });
  const txt = await page.locator('#alertpane').innerText();
  assert.match(txt, /v1/);
  assert.match(txt, /now at v2\. This alert keeps v1/);
  assert.ok(txt.includes(sel.ev.process_guid), 'linked event shown');
  await page.selectOption('#adsel', 'benign');
  await page.fill('#anotes', 'Software center launch, benign lookalike.');
  await page.click('#alertpane button:has-text("Open event in Telemetry Explorer")');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => location.hash), '#telemetry');
  assert.match(await page.locator('#p-telemetry .pane').innerText(), new RegExp(sel.ev.process_guid));
  await goto('alerts'); await page.locator('#p-alerts .alist button').first().click(); await shot('06-alerts');
});

test('M4 case from alerts: hypothesis, evidence graph with unobserved parent, trace highlight, timeline to telemetry', async () => {
  await goto('alerts');
  // pick the last alert whose event was started by the document viewer (the modeled chain)
  const idx = await page.evaluate(() => {
    const w = window.__purplelab.ws, all = [];
    w.runs.forEach(r => r.alerts.forEach(a => all.push({ a, r })));
    let best = -1;
    all.forEach((x, i) => { const e = x.r.events.find(e => e.id === x.a.event_ids[0]); if (x.r === w.runs[0] && e && e.fields.ParentImage === 'C:\\Lab\\DocViewer.exe') best = i; });
    return best;
  });
  assert.ok(idx >= 0, 'a modeled-chain alert exists');
  await page.locator('#p-alerts .alist button').nth(idx).click();
  await page.selectOption('#acase', '_new');
  await page.click('#acaseB');
  let w = await ws();
  assert.equal(w.cases.length, 1);
  assert.equal(w.cases[0].alertRefs.length, 1);
  assert.match(await page.locator('#alertpane').innerText(), /In .*ExampleApp started/);
  await page.locator('#p-alerts .alist button').nth(0).click();
  await page.selectOption('#acase', w.cases[0].id);
  await page.click('#acaseB');
  w = await ws();
  assert.equal(w.cases[0].alertRefs.length, idx === 0 ? 1 : 2);
  await goto('cases');
  await page.fill('#c-hypothesis', 'ExampleApp was started by the document viewer and then listed processes.');
  await page.fill('#c-alternatives', 'The software center also starts ExampleApp.');
  await page.selectOption('#cstatus', 'investigating');
  const unobs = page.locator('.egraph .gnode.unobs');
  assert.ok(await unobs.count() >= 1, 'document viewer parent shown as not observed');
  assert.ok(await page.locator('.egraph .gnode').count() >= 3);
  const seed = page.locator('.egraph .gnode.seed').first();
  await seed.focus(); await page.keyboard.press('Enter');
  assert.ok(await page.locator('#gsel').isVisible());
  assert.ok(await page.locator('.egraph .gedge.on').count() >= 1, 'trace highlights edges');
  assert.match(await page.locator('#gsel').innerText(), /Process GUID/);
  await shot('08-case');
  const rows = page.locator('#p-cases table').last().locator('tbody tr');
  assert.ok(await rows.count() >= 2, 'timeline lists events');
  await rows.first().locator('button:has-text("Open")').click();
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => location.hash), '#telemetry');
  w = await ws();
  assert.equal(w.cases[0].status, 'investigating');
  assert.match(w.cases[0].hypothesis, /document viewer/);
});

test('M4 coverage matrix: states and counts match the engine, drill-down lists runs and recorded tests', async () => {
  await goto('coverage');
  const cov = await page.evaluate(() => window.__purplelab.PL.coverage(window.__purplelab.ws));
  const cell = id => page.locator('.covcell[data-tid="' + id + '"]').innerText();
  assert.match(await cell('T1082'), /detected/);
  assert.ok((await cell('T1082')).includes(cov.T1082.detected + ' of ' + cov.T1082.events + ' modeled events alerted'));
  assert.match(await cell('T1057'), new RegExp(cov.T1057.status));
  assert.match(await cell('T1083'), /not tested/);
  for (const t of ['T1082', 'T1057', 'T1083', 'T1059', 'T1074']) assert.ok(!(await cell(t)).includes('%'), 'no percentages in the matrix');
  await page.click('.covcell[data-tid="T1082"]');
  const d = await page.locator('#covdetail').innerText();
  assert.match(d, /Runs that modeled it/);
  assert.match(d, /Recorded rule tests/);
  assert.ok(cov.T1082.evaluations.length >= 2, 'v1 and v2 tests were recorded');
  assert.match(d, /ExampleApp started v2/);
  await shot('09-coverage');
});

test('M4 Sigma export: saved version exports, unsupported draft is flagged and not translated', async () => {
  await goto('detection');
  await page.selectOption('#sgv', 'v2');
  const y = await page.locator('#sigmayaml').innerText();
  assert.match(y, /category: process_creation/);
  assert.match(y, /ParentImage\|endswith: 'DocViewer\.exe'/);
  assert.match(y, /condition: selection_1 and selection_2/);
  assert.match(y, /Not a production detection/);
  await page.getByLabel('File (11)').check();
  await page.selectOption('#sgv', 'draft');
  assert.match(await page.locator('#sigmaout').innerText(), /Not exportable as Sigma[\s\S]*one log source/);
  assert.equal(await page.locator('#sigmayaml').count(), 0);
  await shot('10-sigma');
  await page.click('button:has-text("Discard draft edits")');
});

test('DATA-01 reload restores rules, runs, triage and journey progress', async () => {
  const before = await ws();
  await page.waitForTimeout(500);
  await page.reload(); await page.waitForSelector('nav button');
  const after = await ws();
  assert.equal(after.rules[0].versions.length, before.rules[0].versions.length);
  assert.equal(after.runs.length, before.runs.length);
  assert.equal(after.cases.length, 1);
  assert.equal(after.evaluations.length, before.evaluations.length);
  const a = after.runs.flatMap(r => r.alerts).find(x => x.disposition === 'benign');
  assert.ok(a && /benign lookalike/.test(a.notes));
  await goto('home');
  assert.match(await page.locator('#p-home').innerText(), /10 of 10 done/);
  assert.match(await page.locator('#save').innerText(), /Local workspace|Saved in this browser/);
});

test('DATA-02 + SEC-01 malformed or unsafe imports change nothing; script-like text stays inert', async () => {
  await goto('workspace');
  const before = JSON.stringify(await ws());
  await page.fill('#impText', '{"schema":"purplelab.workspace", broken');
  await page.click('#impCheck');
  assert.match(await page.locator('#impOut').innerText(), /Import rejected/);
  const good = JSON.parse(before);
  const bad = JSON.parse(before); bad.scenarios[0].nodes[1].kind = 'shell_exec';
  await page.fill('#impText', JSON.stringify(bad));
  await page.click('#impCheck');
  assert.match(await page.locator('#impOut').innerText(), /Unknown node kind "shell_exec"/);
  assert.equal(JSON.stringify(await ws()), before, 'workspace unchanged');
  // valid file carrying script-like text
  good.scenarios[0].title = '<img src=x onerror="window.__pwned=1">';
  good.rules[0].draft.title = '<script>window.__pwned=2</script>';
  await page.fill('#impText', JSON.stringify(good));
  await page.click('#impCheck');
  await page.click('#impApply');
  await page.click('#modal button:has-text("Replace")');
  await goto('studio');
  assert.ok((await page.locator('#scsel option').first().innerText()).startsWith('<img src=x onerror="window.__pwned=1">'));
  await goto('detection');
  assert.equal(await page.inputValue('#rtitle'), '<script>window.__pwned=2</script>');
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(await page.locator('img').count(), 0);
});

test('SEC-02 oversized import is rejected', async () => {
  const r = await page.evaluate(() => window.__purplelab.PL.parseWorkspace('x'.repeat(window.__purplelab.PL.LIMITS.maxImportBytes + 1)));
  assert.equal(r.ok, false);
});

test('A11Y-01 (partial) every visible control has an accessible name; studio usable at 1024x768', async () => {
  for (const h of ['home', 'studio', 'telemetry', 'detection', 'alerts', 'cases', 'coverage', 'attack', 'workspace']) {
    await goto(h);
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('button, select, input, textarea')].filter(el => el.offsetParent !== null).filter(el => {
      const name = (el.getAttribute('aria-label') || el.textContent || '').trim();
      const lab = el.id && document.querySelector('label[for="' + el.id + '"]');
      const wrapped = el.closest('label');
      return !name && !lab && !wrapped && !el.placeholder;
    }).map(el => el.outerHTML.slice(0, 80)));
    assert.deepEqual(unnamed, [], h);
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.reload(); await page.waitForSelector('nav button');
  await goto('studio');
  const cv = await page.locator('#wrap').boundingBox();
  assert.ok(cv.width > 400 && cv.height > 300, 'canvas has room at 1024x768');
  await shot('07-studio-1024');
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('SEC offline: no network requests, no dialogs, no console errors during the whole session', async () => {
  assert.deepEqual(requests, []);
  assert.deepEqual(dialogs, []);
  assert.deepEqual(problems, []);
});
