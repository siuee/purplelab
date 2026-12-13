// Copies the built single-file app and the pure domain engine into apps/desktop/app/.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..', '..');
const out = path.join(__dirname, '..', 'app');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(root, 'dist', 'index.html'), path.join(out, 'index.html'));
fs.copyFileSync(path.join(root, 'src', 'domain.js'), path.join(out, 'domain.js'));
console.log('copied app to', out);
