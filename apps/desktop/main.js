/* PURPLELAB desktop main process (M6).
 * Secure defaults: sandboxed renderer, context isolation, no Node integration, strict CSP with script hashes,
 * custom app:// protocol (no localhost server), every non-app request blocked, permissions denied,
 * navigation and new windows blocked, single instance, narrow validated IPC, data under userData only. */
'use strict';
const { app, BrowserWindow, protocol, session, ipcMain, dialog, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { Storage } = require('./storage.js');
const { createHandlers, guarded, CHANNELS, APP_ORIGIN } = require('./ipc.js');
const { buildCsp } = require('./csp.js');
const PL = require('./app/domain.js');

const SMOKE_DIR = process.env.PURPLELAB_USER_DATA; // tests point userData at a temp folder
if (SMOKE_DIR) app.setPath('userData', SMOKE_DIR);

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false, stream: false } }]);
app.enableSandbox();
app.commandLine.appendSwitch('disable-features', 'Translate,AutofillServerCommunication,MediaRouter,OptimizationHints');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null, storage = null;
const html = fs.readFileSync(path.join(__dirname, 'app', 'index.html'), 'utf8');
const CSP = buildCsp(html);

function serve(request) {
  const u = new URL(request.url);
  if (u.host !== 'purplelab' || (u.pathname !== '/' && u.pathname !== '/index.html')) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  return new Response(html, { status: 200, headers: {
    'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff',
    'cross-origin-opener-policy': 'same-origin', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), bluetooth=()' } });
}

async function initStorage() {
  const initSqlJs = require('sql.js/dist/sql-wasm.js');
  const wasm = path.join(path.dirname(require.resolve('sql.js/dist/sql-wasm.js')), 'sql-wasm.wasm').replace('app.asar', 'app.asar.unpacked');
  const SQL = await initSqlJs({ wasmBinary: fs.readFileSync(wasm) });
  storage = new Storage(SQL, PL, app.getPath('userData'));
}

function registerIpc() {
  const handlers = createHandlers({
    storage,
    saveDialog: async name => { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), properties: ['createDirectory', 'showOverwriteConfirmation'] }); return r.canceled ? null : r.filePath; },
    writeFile: (file, text) => fs.writeFileSync(file, text, { encoding: 'utf8', mode: 0o600 }),
    info: () => ({ version: app.getVersion(), storage: 'SQLite (sql.js) in your user data folder', dataDir: app.getPath('userData'), schema: storage.schemaVersion(), electron: process.versions.electron }),
  });
  for (const ch of Object.keys(CHANNELS)) ipcMain.handle(ch, guarded(ch, handlers[ch], () => (win ? win.webContents.id : -1)));
}

function harden(ses) {
  // No spell-check dictionaries: Chromium would otherwise try to download them.
  ses.setSpellCheckerEnabled(false);
  ses.setSpellCheckerDictionaryDownloadURL(APP_ORIGIN + '/no-dictionaries/');
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  // No network at all: only the app:// page and in-page data:/about: resources load.
  ses.webRequest.onBeforeRequest((details, cb) => {
    const ok = details.url.startsWith(APP_ORIGIN + '/') || details.url.startsWith('data:') || details.url === 'about:blank' || details.url.startsWith('about:srcdoc') || details.url.startsWith('devtools://');
    cb({ cancel: !ok });
  });
  ses.on('will-download', e => e.preventDefault());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1024, minHeight: 700, show: false, backgroundColor: '#111317', title: 'PURPLELAB',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, spellcheck: false, navigateOnDragDrop: false,
      devTools: !app.isPackaged || !!process.env.PURPLELAB_DEVTOOLS,
    },
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(APP_ORIGIN + '/')) e.preventDefault(); });
  win.webContents.on('will-redirect', e => e.preventDefault());
  win.webContents.on('will-attach-webview', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.once('ready-to-show', () => win.show());
  win.loadURL(APP_ORIGIN + '/index.html');
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(APP_ORIGIN + '/')) e.preventDefault(); });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});
app.whenReady().then(async () => {
  protocol.handle('app', serve);
  harden(session.defaultSession);
  await initStorage();
  registerIpc();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'PURPLELAB', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]));
  createWindow();
});
app.on('window-all-closed', () => { if (storage) storage.close(); app.quit(); });
