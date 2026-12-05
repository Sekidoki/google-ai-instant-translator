'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const h = (_e, p) => cb(p);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  saveKey: (key) => ipcRenderer.invoke('key:save', key),
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  start: () => ipcRenderer.invoke('pipeline:start'),
  stop: () => ipcRenderer.invoke('pipeline:stop'),
  sendAudio: (buf, ch) => ipcRenderer.send('audio:chunk', buf, ch),
  openOutput: (which) => ipcRenderer.invoke('output:open', which),
  outputInfo: () => ipcRenderer.invoke('output:info'),
  chooseOutput: () => ipcRenderer.invoke('output:choose'),
  resetOutput: () => ipcRenderer.invoke('output:reset'),
  listGlossaries: () => ipcRenderer.invoke('glossary:list'),
  saveGlossary: (g) => ipcRenderer.invoke('glossary:save', g),
  deleteGlossary: (id) => ipcRenderer.invoke('glossary:delete', id),
  chooseGlossaryDir: () => ipcRenderer.invoke('glossary:dir-choose'),
  resetGlossaryDir: () => ipcRenderer.invoke('glossary:dir-reset'),
  openGlossaryFolder: () => ipcRenderer.invoke('glossary:folder'),
  importGlossaries: () => ipcRenderer.invoke('glossary:import'),
  exportGlossaries: () => ipcRenderer.invoke('glossary:export'),
  setEditMode: (on) => ipcRenderer.invoke('overlay:edit', on),
  toggleOverlay: () => ipcRenderer.invoke('overlay:toggle'),
  onLog: on('pipeline:log'),
  onStatus: on('pipeline:status'),
  onError: on('pipeline:error'),
  onToggleRun: on('cmd:toggle-run'),
  onEdit: on('cmd:edit'),
  // overlay 專用
  onOverlayState: on('overlay:state'),
  onOverlaySettings: on('overlay:settings'),
  onOverlayEdit: on('overlay:edit'),
});
