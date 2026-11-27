const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let Store = null;
try {
  Store = require('electron-store');
} catch {
  Store = null;
}

const store = Store ? new Store({ name: 'foliogrid-preferences' }) : null;
const fallbackPrefsPath = path.join(app.getPath('userData'), 'foliogrid-preferences.json');

function readFallbackPrefs() {
  try {
    if (fs.existsSync(fallbackPrefsPath)) {
      return JSON.parse(fs.readFileSync(fallbackPrefsPath, 'utf8'));
    }
  } catch {
    // ignore corrupt fallback file
  }
  return {};
}

function writeFallbackPrefs(data) {
  try {
    fs.mkdirSync(path.dirname(fallbackPrefsPath), { recursive: true });
    fs.writeFileSync(fallbackPrefsPath, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // ignore write failure
  }
}

function resolveAppIconPath() {
  const distIcon = path.join(__dirname, '..', 'dist', 'pwa-512x512.png');
  if (fs.existsSync(distIcon)) return distIcon;
  return path.join(__dirname, '..', 'public', 'pwa-512x512.png');
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'FolioGrid',
    icon: resolveAppIconPath(),
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const startUrl = process.env.ELECTRON_START_URL;
  if (startUrl) {
    mainWindow.loadURL(startUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Persistent preferences IPC (electron-store or JSON fallback)
ipcMain.handle('tessera:get-defaults', () => {
  if (store) {
    return store.get('defaults', null);
  }
  const prefs = readFallbackPrefs();
  return prefs.defaults || null;
});

ipcMain.handle('tessera:set-defaults', (_event, defaults) => {
  if (store) {
    store.set('defaults', defaults);
    return true;
  }
  const prefs = readFallbackPrefs();
  prefs.defaults = defaults;
  writeFallbackPrefs(prefs);
  return true;
});

// Native Save Project (.foliogrid) dialog
ipcMain.handle('tessera:save-project', async (_event, { suggestedName, jsonContent }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Save FolioGrid Project',
    defaultPath: suggestedName || 'project.foliogrid',
    filters: [{ name: 'FolioGrid Project', extensions: ['foliogrid', 'json', 'tessera'] }],
  });
  if (canceled || !filePath) return { canceled: true };
  fs.writeFileSync(filePath, jsonContent, 'utf8');
  return { canceled: false, filePath };
});

// Native Open Project (.foliogrid) dialog
ipcMain.handle('tessera:open-project', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Open FolioGrid Project',
    properties: ['openFile'],
    filters: [{ name: 'FolioGrid Project', extensions: ['foliogrid', 'json', 'tessera'] }],
  });
  if (canceled || !filePaths.length) return { canceled: true };
  const filePath = filePaths[0];
  const content = fs.readFileSync(filePath, 'utf8');
  return { canceled: false, filePath, content };
});

// Native Export binary file dialog
ipcMain.handle('tessera:save-export', async (_event, { suggestedName, base64Data, filters }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Export Collage',
    defaultPath: suggestedName,
    filters: filters || [{ name: 'All Files', extensions: ['*'] }],
  });
  if (canceled || !filePath) return { canceled: true };
  const buffer = Buffer.from(base64Data, 'base64');
  fs.writeFileSync(filePath, buffer);
  return { canceled: false, filePath };
});

// Native Read Linked Image File (for Linked .tessera desktop projects)
ipcMain.handle('tessera:read-linked-file', async (_event, filePath) => {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'jpeg';
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const data = fs.readFileSync(filePath);
    return `data:${mime};base64,${data.toString('base64')}`;
  } catch {
    return null;
  }
});
