// The desktop CSP allows only the bundled inline scripts (by hash) and no connections at all.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { buildCsp, scriptHashes } = require('../csp.js');
test('CSP hashes every inline script and forbids network, objects, frames and base changes', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
  const csp = buildCsp(html);
  assert.equal(scriptHashes(html).length, (html.match(/<script>/g) || []).length);
  assert.ok(!/unsafe-eval/.test(csp));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp));
  for (const d of ["default-src 'none'", "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]) assert.ok(csp.includes(d), d);
  assert.throws(() => buildCsp('<script src="https://x.invalid/a.js"></script>'), /External scripts/);
});
