const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  store: {
    getDefaults: () => ipcRenderer.invoke('tessera:get-defaults'),
    setDefaults: (defaults) => ipcRenderer.invoke('tessera:set-defaults', defaults),
  },
  updater: {
    getInfo: () => ipcRenderer.invoke('tessera:updater-get-info'),
    checkForUpdates: () => ipcRenderer.invoke('tessera:updater-check'),
    downloadUpdate: () => ipcRenderer.invoke('tessera:updater-download'),
    quitAndInstall: () => ipcRenderer.invoke('tessera:updater-install'),
    onStatus: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('tessera:updater-event', handler);
      return () => ipcRenderer.removeListener('tessera:updater-event', handler);
    },
  },
  openExternal: (url) => ipcRenderer.invoke('tessera:open-external', url),
  saveProject: (payload) => ipcRenderer.invoke('tessera:save-project', payload),
  openProject: () => ipcRenderer.invoke('tessera:open-project'),
  saveExport: (payload) => ipcRenderer.invoke('tessera:save-export', payload),
  readLinkedFile: (filePath) => ipcRenderer.invoke('tessera:read-linked-file', filePath),
});
