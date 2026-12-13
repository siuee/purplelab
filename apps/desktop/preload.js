/* Preload for the sandboxed renderer. Exposes a small, fixed API as window.PLDesktop.
 * No Node objects, no ipcRenderer, no generic invoke: each method maps to one validated channel. */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('PLDesktop', Object.freeze({
  load: () => call('pl:load'),
  save: text => call('pl:save', String(text)),
  backup: label => call('pl:backup', label === undefined ? undefined : String(label)),
  listBackups: () => call('pl:listBackups'),
  restore: name => call('pl:restore', String(name)),
  exportFile: (name, text) => call('pl:exportFile', String(name), String(text)),
  info: () => call('pl:info'),
}));
