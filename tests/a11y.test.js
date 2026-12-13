// Automated accessibility scan with axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on every page and key states.
// axe-core is injected from node_modules into the local page; nothing is fetched.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const URL = 'file://' + path.join(__dirname, '..', 'dist', 'index.html');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const PAGES = ['home', 'studio', 'telemetry', 'detection', 'alerts', 'cases', 'coverage', 'attack', 'academy', 'reports', 'lab', 'workspace'];
let browser, page;
const found = [];

async function scan(label) {
  await page.evaluate(AXE);
  const r = await page.evaluate(async () => {
    const res = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] });
    return res.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ')) }));
  });
  for (const v of r) found.push(Object.assign({ page: label }, v));
  return r;
}
async function go(h) { await page.evaluate(x => { location.hash = x; }, h); await page.waitForTimeout(200); }

test.before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
  page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(URL);
  await page.waitForSelector('#p-home h1');
  // Produce realistic content: a finished run, an imported dataset, an open alert and an event.
  await go('studio'); await page.click('#playB').catch(() => {});
  await page.waitForFunction(() => window.__purplelab.ws.runs.some(r => r.status === 'done'), null, { timeout: 30000 }).catch(() => {});
  await go('lab'); await page.click('button[data-fx="fx-csv"]'); await page.click('#labCommit');
});
test.after(async () => { await browser.close(); });

test('A11Y-02 axe-core: no serious or critical WCAG A/AA violations on any page', async () => {
  for (const p of PAGES) await scan(p);
  // Extra states: an event open in Telemetry, an alert open, the import preview, the Academy quiz.
  await go('telemetry'); await page.locator('#p-telemetry tbody tr').first().click(); await scan('telemetry: event open');
  await go('alerts'); const a = page.locator('#p-alerts .alist button').first(); if (await a.count()) { await a.click(); await scan('alerts: alert open'); }
  await go('lab'); await page.click('button[data-fx="fx-xml"]'); await scan('lab: import preview');
  await go('academy'); await page.click('#les-import-safely'); await scan('academy: lesson 11');
  const bad = found.filter(v => v.impact === 'serious' || v.impact === 'critical');
  const summary = found.map(v => v.page + ' · ' + v.impact + ' · ' + v.id + ' · ' + v.nodes.join(' | ')).join('\n');
  if (process.env.A11Y_REPORT) fs.writeFileSync(process.env.A11Y_REPORT, summary + '\n');
  assert.deepEqual(bad, [], summary);
});
