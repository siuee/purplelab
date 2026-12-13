// SEC-03: the desktop IPC surface is narrow, checks the sender and validates every argument.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CHANNELS, checkArgs, senderAllowed, createHandlers, guarded } = require('../ipc.js');
const fs = require('fs'), path = require('path');

const okEvent = { senderFrame: { url: 'app://purplelab/index.html', parent: null }, sender: { id: 7 } };

test('only seven fixed channels exist, none of them runs commands or opens paths', () => {
  assert.deepEqual(Object.keys(CHANNELS).sort(), ['pl:backup', 'pl:exportFile', 'pl:info', 'pl:listBackups', 'pl:load', 'pl:restore', 'pl:save']);
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  assert.ok(!/ipcRenderer\.(send|on)\b|exposeInMainWorld\([^)]*ipcRenderer\b/.test(pre), 'preload never exposes ipcRenderer itself');
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.ok(!/child_process|shell\.|openExternal|openPath|exec\(/.test(main), 'no shell or process launching in main');
  assert.match(main, /sandbox: true/); assert.match(main, /contextIsolation: true/); assert.match(main, /nodeIntegration: false/);
  assert.match(main, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.match(main, /requestSingleInstanceLock/);
  assert.ok(!/listen\(|createServer/.test(main), 'no localhost server');
});

test('sender checks: only the top-level app:// page of the main window', () => {
  assert.ok(senderAllowed(okEvent, 7));
  assert.equal(senderAllowed(okEvent, 8), false);
  assert.equal(senderAllowed({ senderFrame: { url: 'https://example.invalid/', parent: null }, sender: { id: 7 } }, 7), false);
  assert.equal(senderAllowed({ senderFrame: { url: 'app://purplelab/index.html', parent: {} }, sender: { id: 7 } }, 7), false, 'iframes refused');
  assert.equal(senderAllowed({ senderFrame: { url: 'file:///etc/passwd', parent: null }, sender: { id: 7 } }, 7), false);
  assert.equal(senderAllowed({}, 7), false);
});

test('argument validation', () => {
  assert.equal(checkArgs('pl:shell', []), 'Unknown channel.');
  assert.equal(checkArgs('pl:load', ['x']), 'Wrong number of arguments.');
  assert.match(checkArgs('pl:save', [42]), /text/);
  assert.equal(checkArgs('pl:save', ['{}']), null);
  assert.match(checkArgs('pl:restore', ['../../x']), /Invalid backup/);
  assert.match(checkArgs('pl:restore', ['a/b']), /Invalid backup/);
  assert.match(checkArgs('pl:exportFile', ['../evil.json', 'x']), /Invalid file name/);
  assert.match(checkArgs('pl:exportFile', ['/etc/passwd.json', 'x']), /Invalid file name/);
  assert.match(checkArgs('pl:exportFile', ['run.exe', 'x']), /not allowed/);
  assert.match(checkArgs('pl:exportFile', ['run.bat', 'x']), /not allowed/);
  assert.equal(checkArgs('pl:exportFile', ['purplelab-report.html', '<html>']), null);
  assert.match(checkArgs('pl:backup', ['x'.repeat(41)]), /short/);
  assert.equal(checkArgs('pl:backup', []), null);
});

test('guarded handlers refuse bad senders and bad arguments without calling storage, and hide stack traces', async () => {
  const calls = [];
  const storage = { load: () => { calls.push('load'); return null; }, save: t => { calls.push('save'); return { ok: true }; }, backup: () => ({ ok: true }), listBackups: () => [], restore: () => { throw new Error('disk on fire\n    at secret.js:1'); } };
  const written = [];
  const h = createHandlers({ storage, saveDialog: async n => '/tmp/chosen/' + n, writeFile: (p, t) => written.push([p, t]), info: () => ({ version: '1' }) });
  const g = ch => guarded(ch, h[ch], 7);
  assert.deepEqual(await g('pl:load')({ senderFrame: { url: 'https://x.invalid/', parent: null }, sender: { id: 7 } }), { ok: false, errors: ['Request refused: unknown sender.'] });
  assert.deepEqual(calls, []);
  assert.equal((await g('pl:save')(okEvent, 12)).ok, false);
  assert.deepEqual(calls, []);
  assert.equal((await g('pl:save')(okEvent, '{}')).ok, true);
  const r = await g('pl:restore')(okEvent, 'purplelab-20261213T100000-000Z.sqlite');
  assert.equal(r.ok, false); assert.match(r.errors[0], /^disk on fire/); assert.ok(!('stack' in r));
  const ex = await g('pl:exportFile')(okEvent, 'report.html', '<p>x</p>');
  assert.ok(ex.ok); assert.deepEqual(written, [['/tmp/chosen/report.html', '<p>x</p>']]);
  const cancel = await guarded('pl:exportFile', createHandlers({ storage, saveDialog: async () => null, writeFile: () => { throw new Error('should not write'); }, info: () => ({}) })['pl:exportFile'], 7)(okEvent, 'a.json', '{}');
  assert.deepEqual(cancel, { ok: false, cancelled: true });
});
