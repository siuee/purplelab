/* PURPLELAB desktop IPC: a narrow, validated API between the sandboxed page and the main process.
 * There is no channel that runs commands, opens arbitrary paths or reaches the network.
 * Pure module: the main process passes in the storage object and a save-dialog function, so this is testable in Node. */
'use strict';

const APP_ORIGIN = 'app://purplelab';
const MAX_TEXT = 64 * 1024 * 1024; // whole workspace JSON
const MAX_EXPORT = 16 * 1024 * 1024;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,119}$/;
const EXPORT_EXT = ['.json', '.html', '.yml', '.yaml', '.txt', '.csv'];

const CHANNELS = {
  'pl:load': { args: [] },
  'pl:save': { args: ['text'] },
  'pl:backup': { args: ['label?'] },
  'pl:listBackups': { args: [] },
  'pl:restore': { args: ['backupName'] },
  'pl:exportFile': { args: ['fileName', 'exportText'] },
  'pl:info': { args: [] },
};

function senderAllowed(event, expectedWebContentsId) {
  const frame = event && event.senderFrame;
  const url = frame && typeof frame.url === 'string' ? frame.url : '';
  if (!url.startsWith(APP_ORIGIN + '/')) return false;
  if (frame.parent) return false; // only the top-level page, never an iframe (for example a report preview)
  if (expectedWebContentsId !== undefined && (!event.sender || event.sender.id !== expectedWebContentsId)) return false;
  return true;
}

function checkArgs(channel, args) {
  const spec = CHANNELS[channel];
  if (!spec) return 'Unknown channel.';
  if (!Array.isArray(args)) return 'Arguments must be a list.';
  const required = spec.args.filter(a => !a.endsWith('?')).length;
  if (args.length < required || args.length > spec.args.length) return 'Wrong number of arguments.';
  for (let i = 0; i < args.length; i++) {
    const kind = spec.args[i].replace('?', ''), v = args[i];
    if (kind === 'label' && v !== undefined && v !== null && (typeof v !== 'string' || v.length > 40)) return 'Backup label must be short text.';
    if (kind === 'text' && (typeof v !== 'string' || v.length > MAX_TEXT)) return 'Workspace must be text under 64 MB.';
    if (kind === 'backupName' && (typeof v !== 'string' || v.length > 80 || /[\\/]|\.\./.test(v))) return 'Invalid backup name.';
    if (kind === 'fileName') {
      if (typeof v !== 'string' || !NAME_RE.test(v) || v.includes('..')) return 'Invalid file name.';
      if (!EXPORT_EXT.some(e => v.toLowerCase().endsWith(e))) return 'Export type not allowed.';
    }
    if (kind === 'exportText' && (typeof v !== 'string' || v.length > MAX_EXPORT)) return 'Export must be text under 16 MB.';
  }
  return null;
}

/** Builds the handler table. deps: { storage, saveDialog(defaultName) -> Promise<path|null>, writeFile(path, text), info() } */
function createHandlers(deps) {
  const h = {
    'pl:load': () => ({ ok: true, text: deps.storage.load() }),
    'pl:save': text => deps.storage.save(text),
    'pl:backup': label => deps.storage.backup(label || ''),
    'pl:listBackups': () => ({ ok: true, backups: deps.storage.listBackups() }),
    'pl:restore': name => deps.storage.restore(name),
    'pl:exportFile': async (fileName, text) => {
      const target = await deps.saveDialog(fileName);
      if (!target) return { ok: false, cancelled: true };
      deps.writeFile(target, text);
      return { ok: true };
    },
    'pl:info': () => Object.assign({ ok: true }, deps.info()),
  };
  return h;
}

/** Wraps a handler with sender and argument checks; errors become plain messages, never stack traces. */
function guarded(channel, handler, expectedWebContentsId) {
  return async (event, ...args) => {
    if (!senderAllowed(event, typeof expectedWebContentsId === 'function' ? expectedWebContentsId() : expectedWebContentsId)) return { ok: false, errors: ['Request refused: unknown sender.'] };
    const bad = checkArgs(channel, args);
    if (bad) return { ok: false, errors: [bad] };
    try { return await handler(...args); } catch (e) { return { ok: false, errors: [String(e && e.message || e).slice(0, 200)] }; }
  };
}

module.exports = { CHANNELS, APP_ORIGIN, checkArgs, senderAllowed, createHandlers, guarded, EXPORT_EXT };
