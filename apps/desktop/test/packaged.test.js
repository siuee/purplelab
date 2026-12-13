// Checks a packaged Linux build: hardened fuses, and the app starts and creates its SQLite database.
// The full UI smoke test cannot attach to a packaged build on purpose: the inspect fuse is off.
// Run as a normal user after `npm run dist:linux`: xvfb-run -a node --test test/packaged.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');
const bin = path.join(__dirname, '..', 'release', 'linux-unpacked', 'purplelab-desktop');
const skip = !fs.existsSync(bin) && 'no packaged build (run npm run dist:linux)';

test('packaged binary has hardened Electron fuses', { skip }, async () => {
  const w = await getCurrentFuseWire(bin);
  const on = o => w[o] === '1'.charCodeAt(0);
  assert.equal(on(FuseV1Options.RunAsNode), false);
  assert.equal(on(FuseV1Options.EnableNodeOptionsEnvironmentVariable), false);
  assert.equal(on(FuseV1Options.EnableNodeCliInspectArguments), false);
  assert.equal(on(FuseV1Options.GrantFileProtocolExtraPrivileges), false);
  assert.equal(on(FuseV1Options.OnlyLoadAppFromAsar), true);
  assert.equal(on(FuseV1Options.EnableEmbeddedAsarIntegrityValidation), true);
});

test('packaged app starts, creates and migrates its database, and stays up', { skip, timeout: 60000 }, async () => {
  if (process.getuid && process.getuid() === 0) return test.skip('Chromium will not start its sandbox as root');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-pkg-'));
  const p = spawn(bin, [], { env: Object.assign({}, process.env, { PURPLELAB_USER_DATA: dir }), stdio: 'ignore' });
  let exited = null; p.on('exit', c => { exited = c; });
  const db = path.join(dir, 'purplelab.sqlite');
  const t0 = Date.now();
  while (!fs.existsSync(db) && Date.now() - t0 < 30000) await new Promise(r => setTimeout(r, 250));
  await new Promise(r => setTimeout(r, 3000));
  assert.equal(exited, null, 'still running after start');
  p.kill('SIGTERM');
  const initSqlJs = require('sql.js/dist/sql-wasm.js');
  const SQL = await initSqlJs({ wasmBinary: fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm')) });
  const d = new SQL.Database(fs.readFileSync(db));
  assert.equal(d.exec('SELECT MAX(version) FROM migrations')[0].values[0][0], 1);
  assert.ok(fs.existsSync(path.join(dir, 'backups')));
  d.close();
});
