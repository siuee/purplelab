/* Builds the strict Content Security Policy for the bundled page: every inline script is allowed by its
 * SHA-256 hash, and nothing may connect anywhere. */
'use strict';
const crypto = require('crypto');

function scriptHashes(html) {
  const out = [];
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) out.push("'sha256-" + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
  if (/<script\s+[^>]*src=/i.test(html)) throw new Error('External scripts are not allowed in the desktop bundle.');
  return out;
}

function buildCsp(html) {
  return [
    "default-src 'none'",
    'script-src ' + scriptHashes(html).join(' '),
    // The UI sets inline style attributes and the report preview has an inline <style>; no script can come through these.
    "style-src 'unsafe-inline'",
    'img-src data:',
    "font-src 'none'",
    "connect-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

module.exports = { buildCsp, scriptHashes };
