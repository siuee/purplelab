// Inlines CSS and JS into one self-contained HTML file: node build.js
const fs = require('fs'), path = require('path');
const r = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
for (const f of ['domain.js', 'academy.js', 'report.js', 'app.js']) if (/<\/script/i.test(r(f))) throw new Error(f + ' contains a closing script tag');
const out = r('index.template.html').replace('/*CSS*/', () => r('style.css')).replace('/*DOMAIN*/', () => r('domain.js')).replace('/*ACADEMY*/', () => r('academy.js')).replace('/*REPORT*/', () => r('report.js')).replace('/*APP*/', () => r('app.js'));
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), out);
console.log('dist/index.html', out.length, 'bytes');
