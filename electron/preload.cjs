const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  store: {
    getDefaults: () => ipcRenderer.invoke('tessera:get-defaults'),
    setDefaults: (defaults) => ipcRenderer.invoke('tessera:set-defaults', defaults),
  },
  saveProject: (payload) => ipcRenderer.invoke('tessera:save-project', payload),
  openProject: () => ipcRenderer.invoke('tessera:open-project'),
  saveExport: (payload) => ipcRenderer.invoke('tessera:save-export', payload),
  readLinkedFile: (filePath) => ipcRenderer.invoke('tessera:read-linked-file', filePath),
});
