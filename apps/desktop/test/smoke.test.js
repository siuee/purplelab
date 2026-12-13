// Desktop smoke test (SEC-03 / DATA): launches the real Electron app under Xvfb with Playwright.
// Run: npm run test:smoke  (needs a display; uses xvfb-run). Run it as a normal user, not root:
// Chromium refuses to start its sandbox as root, and this test must exercise the real sandbox.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { _electron: electron } = require('playwright');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-smoke-'));
let app, win;
const problems = [], requests = [];
async function launch() {
  // PURPLELAB_EXECUTABLE runs the same checks against a packaged build instead of the development app.
  const packaged = process.env.PURPLELAB_EXECUTABLE;
  app = await electron.launch({ args: packaged ? [] : [path.join(__dirname, '..')], env: Object.assign({}, process.env, { PURPLELAB_USER_DATA: dataDir }), executablePath: packaged ? path.resolve(packaged) : require('electron') });
  win = await app.firstWindow();
  win.on('pageerror', e => problems.push('pageerror: ' + e.message));
  win.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  win.on('request', r => { if (!/^(app|data|about):/.test(r.url())) requests.push(r.url()); });
  await win.waitForSelector('#p-home h1');
}
const ws = () => win.evaluate(() => JSON.parse(JSON.stringify(window.__purplelab.ws)));

test.after(async () => { if (app) await app.close(); });

test('renderer is sandboxed and isolated: no Node, no require, no process; only the narrow API', async () => {
  await launch();
  assert.equal(await win.evaluate(() => location.href), 'app://purplelab/index.html');
  const probe = await win.evaluate(() => ({ require: typeof require, process: typeof process, module: typeof module, buffer: typeof Buffer,
    api: Object.keys(window.PLDesktop || {}).sort(), frozen: Object.isFrozen(window.PLDesktop), ipc: typeof window.ipcRenderer }));
  assert.deepEqual(probe, { require: 'undefined', process: 'undefined', module: 'undefined', buffer: 'undefined', api: ['backup', 'exportFile', 'info', 'listBackups', 'load', 'restore', 'save'], frozen: true, ipc: 'undefined' });
  const prefs = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; const p = w.webContents.getLastWebPreferences(); return { sandbox: p.sandbox, contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, webviewTag: p.webviewTag }; });
  assert.deepEqual(prefs, { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false });
});

test('CSP and network: fetch, inline script injection, new windows and navigation are blocked', async () => {
  const r = await win.evaluate(async () => {
    const out = {};
    try { await fetch('https://example.invalid/'); out.fetch = 'allowed'; } catch (e) { out.fetch = 'blocked'; }
    try { await fetch('app://purplelab/index.html'); out.fetchSelf = 'allowed'; } catch (e) { out.fetchSelf = 'blocked'; }
    window.__inj = 0; const s = document.createElement('script'); s.textContent = 'window.__inj = 1'; document.body.appendChild(s); out.inline = window.__inj;
    out.open = window.open('https://example.invalid/') === null ? 'blocked' : 'opened';
    return out;
  });
  assert.deepEqual(r, { fetch: 'blocked', fetchSelf: 'blocked', inline: 0, open: 'blocked' });
  // The CSP violations above were deliberate; each was reported as a console error. Clear them for the next checks.
  assert.ok(problems.filter(p => /Content Security Policy/.test(p)).length >= 3);
  problems.length = 0;
  await win.evaluate(() => { location.href = 'https://example.invalid/'; }).catch(() => {});
  await win.waitForTimeout(300);
  assert.equal(await win.evaluate(() => location.href), 'app://purplelab/index.html');
  assert.equal((await app.windows()).length, 1);
});

test('IPC refuses bad arguments from the page', async () => {
  const r = await win.evaluate(async () => [await window.PLDesktop.restore('../../etc/passwd'), await window.PLDesktop.exportFile('../x.json', '{}'), await window.PLDesktop.save('{"schema":"nope"}')]);
  assert.equal(r[0].ok, false); assert.match(r[0].errors[0], /Invalid backup/);
  assert.equal(r[1].ok, false); assert.match(r[1].errors[0], /Invalid file name/);
  assert.equal(r[2].ok, false);
});

test('work is saved to SQLite, survives a restart, and backups can be made and restored', async () => {
  // Replay a fixture through the real UI so the database holds an imported run too.
  await win.evaluate(() => { location.hash = 'lab'; });
  await win.click('button[data-fx="fx-ndjson"]');
  await win.click('#labCommit');
  await win.waitForFunction(() => window.__purplelab.ws.runs.some(r => r.kind === 'import'));
  await win.waitForFunction(() => /Saved to the local database/.test(document.querySelector('#save').textContent));
  assert.ok(fs.existsSync(path.join(dataDir, 'purplelab.sqlite')));
  await win.evaluate(() => { location.hash = 'workspace'; });
  await win.click('#deskBackup');
  await win.waitForFunction(() => document.querySelectorAll('#deskSel option').length === 1);
  const beforeTitle = (await ws()).scenarios[0].title;
  // Change something, then restart the app: the change persists.
  await win.evaluate(() => { const w = window.__purplelab.ws; w.scenarios[0].title = 'Edited on desktop'; });
  await win.evaluate(() => window.PLDesktop.save(JSON.stringify(window.__purplelab.ws)));
  await app.close();
  await launch();
  let w = await ws();
  assert.equal(w.scenarios[0].title, 'Edited on desktop');
  assert.ok(w.runs.some(r => r.kind === 'import' && r.source.provenance === 'replay'));
  // Restore the backup through the UI.
  await win.evaluate(() => { location.hash = 'workspace'; });
  await win.waitForSelector('#deskRestore');
  await win.click('#deskRestore');
  await win.click('#modal button.warn');
  await win.waitForFunction(t => window.__purplelab.ws.scenarios[0].title === t, beforeTitle);
  const files = fs.readdirSync(path.join(dataDir, 'backups'));
  assert.ok(files.some(f => /before-restore/.test(f)));
  assert.deepEqual(problems, []);
  assert.deepEqual(requests, []);
});

test('report preview renders inside its sandboxed frame under the desktop CSP', async () => {
  await win.evaluate(() => { location.hash = 'reports'; });
  await win.waitForSelector('#rpframe');
  const frame = await (await win.$('#rpframe')).contentFrame();
  await frame.waitForSelector('.wm');
  assert.match(await frame.innerText('.wm'), /TRAINING DATA|SYNTHETIC|IMPORTED/);
  assert.deepEqual(problems, []);
  assert.deepEqual(requests, []);
});
