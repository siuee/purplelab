// Validates exported Sigma YAML with pySigma (needs .venv with pysigma: python3 -m venv .venv && .venv/bin/pip install pysigma)
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const py = path.join(__dirname, '..', '.venv', 'bin', 'python');
test('Sigma exports parse and validate with pySigma', { skip: !fs.existsSync(py) && 'pySigma venv not installed' }, () => {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pl-')), 'sig.json');
  execFileSync('node', [path.join(__dirname, 'sigma_gen.js'), tmp]);
  let out;
  try { out = execFileSync(py, ['-I', path.join(__dirname, 'sigma_check.py'), tmp], { encoding: 'utf8' }); }
  catch (e) { assert.fail(e.stdout + e.stderr); }
  const lines = out.trim().split('\n');
  assert.equal(lines.length, 10);
  assert.ok(lines.every(l => l.startsWith('ok')), out);
});
