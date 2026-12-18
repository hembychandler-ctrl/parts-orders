const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  openDataFolder: () => ipcRenderer.invoke('data:openFolder'),
  saveText: (opts) => ipcRenderer.invoke('file:saveText', opts),
  openText: (opts) => ipcRenderer.invoke('file:openText', opts),
  readText: (p) => ipcRenderer.invoke('file:readText', p),
  statText: (p) => ipcRenderer.invoke('file:statText', p),
  print: () => ipcRenderer.invoke('print'),
  version: () => ipcRenderer.invoke('app:version'),
  weather: (lat, lon) => ipcRenderer.invoke('weather:get', { lat, lon }),
  geocode: (q) => ipcRenderer.invoke('weather:geocode', q),
  displays: () => ipcRenderer.invoke('win:displays'),
  moveTo: (id) => ipcRenderer.invoke('win:moveTo', id),
  fullscreen: (on) => ipcRenderer.invoke('win:fullscreen', on),
  isFullscreen: () => ipcRenderer.invoke('win:isFullscreen'),
  zoom: (f) => ipcRenderer.invoke('win:zoom', f),
});
