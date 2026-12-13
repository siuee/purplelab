// Inlines CSS, JS and the bundled replay fixtures into one self-contained HTML file: node build.js
const fs = require('fs'), path = require('path');
const r = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const JS = ['domain.js', 'academy.js', 'report.js', 'importer.js', 'app.js'];
for (const f of JS) if (/<\/script/i.test(r(f))) throw new Error(f + ' contains a closing script tag');
const FX = [
  { id: 'fx-csv', name: 'replay-flat.csv', desc: 'CSV with a training label column.' },
  { id: 'fx-ndjson', name: 'replay-winlogbeat.ndjson', desc: 'Winlogbeat-style NDJSON with labels.' },
  { id: 'fx-xml', name: 'replay-eventviewer.xml', desc: 'Event Viewer XML export, unlabeled.' },
].map(f => Object.assign(f, { text: fs.readFileSync(path.join(__dirname, 'fixtures', f.name), 'utf8') }));
// Escape "<" so fixture text can never close or confuse the surrounding <script> element.
const fxJson = JSON.stringify(FX).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16));
const importer = r('importer.js');
if (!importer.includes('/*FIXTURES*/null')) throw new Error('importer.js fixture placeholder missing');
const out = r('index.template.html').replace('/*CSS*/', () => r('style.css')).replace('/*DOMAIN*/', () => r('domain.js')).replace('/*ACADEMY*/', () => r('academy.js'))
  .replace('/*REPORT*/', () => r('report.js')).replace('/*IMPORTER*/', () => importer.replace('/*FIXTURES*/null', () => fxJson)).replace('/*APP*/', () => r('app.js'));
if (/<\/script/i.test(fxJson)) throw new Error('fixture text contains a closing script tag');
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), out);
console.log('dist/index.html', out.length, 'bytes');
