const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

let Store = null;
try {
  Store = require('electron-store');
} catch {
  Store = null;
}

const store = Store ? new Store({ name: 'foliogrid-preferences' }) : null;
const fallbackPrefsPath = path.join(app.getPath('userData'), 'foliogrid-preferences.json');

let mainWindow = null;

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

function normalizeReleaseNotes(notes) {
  if (!notes) return '';
  if (typeof notes === 'string') {
    return notes
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  if (Array.isArray(notes)) {
    return notes
      .map((entry) => {
        const heading = entry && entry.version ? `v${entry.version}` : '';
        const body = entry && entry.note ? normalizeReleaseNotes(String(entry.note)) : '';
        return [heading, body].filter(Boolean).join('\n');
      })
      .filter(Boolean)
      .join('\n\n');
  }
  return String(notes).trim();
}

function resolveReleasesUrl() {
  try {
    const appUpdatePath = path.join(process.resourcesPath || '', 'app-update.yml');
    if (appUpdatePath && fs.existsSync(appUpdatePath)) {
      const yml = fs.readFileSync(appUpdatePath, 'utf8');
      const ownerMatch = yml.match(/^owner:\s*['"]?([^\s'"]+)['"]?/m);
      const repoMatch = yml.match(/^repo:\s*['"]?([^\s'"]+)['"]?/m);
      if (ownerMatch && repoMatch) {
        return `https://github.com/${ownerMatch[1]}/${repoMatch[1]}/releases`;
      }
    }
  } catch {
    // fallback below
  }

  try {
    const pkgPath = path.join(__dirname, '..', 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const pub = Array.isArray(pkg?.build?.publish)
        ? pkg.build.publish.find((p) => p && p.provider === 'github')
        : pkg?.build?.publish;
      if (pub && pub.owner && pub.repo) {
        return `https://github.com/${pub.owner}/${pub.repo}/releases`;
      }
      const rawRepo =
        process.env.GITHUB_REPOSITORY ||
        (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || '');
      const clean = String(rawRepo)
        .replace(/^.*github\.com[:/]/i, '')
        .replace(/\.git$/i, '')
        .replace(/^\/+|\/+$/g, '');
      if (clean && clean.includes('/')) {
        return `https://github.com/${clean}/releases`;
      }
    }
  } catch {
    // ignore
  }

  return 'https://github.com';
}

function sendUpdaterEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tessera:updater-event', payload);
  }
}

function setupAutoUpdater() {
  if (!autoUpdater) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdaterEvent({ status: 'checking', currentVersion: app.getVersion() });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdaterEvent({
      status: 'available',
      currentVersion: app.getVersion(),
      version: info?.version || '',
      releaseName: info?.releaseName || '',
      releaseDate: info?.releaseDate || '',
      releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
      releasesUrl: resolveReleasesUrl(),
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    sendUpdaterEvent({
      status: 'up-to-date',
      currentVersion: app.getVersion(),
      version: info?.version || app.getVersion(),
      releasesUrl: resolveReleasesUrl(),
    });
  });

  autoUpdater.on('download-progress', (progressObj) => {
    sendUpdaterEvent({
      status: 'downloading',
      currentVersion: app.getVersion(),
      percent: Math.round((progressObj?.percent || 0) * 10) / 10,
      transferred: progressObj?.transferred || 0,
      total: progressObj?.total || 0,
      bytesPerSecond: progressObj?.bytesPerSecond || 0,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdaterEvent({
      status: 'downloaded',
      currentVersion: app.getVersion(),
      version: info?.version || '',
      releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
      releasesUrl: resolveReleasesUrl(),
    });
  });

  autoUpdater.on('error', (err) => {
    sendUpdaterEvent({
      status: 'error',
      currentVersion: app.getVersion(),
      message: err?.message || String(err || 'Update check failed'),
      releasesUrl: resolveReleasesUrl(),
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const startUrl = process.env.ELECTRON_START_URL;
  if (startUrl) {
    mainWindow.loadURL(startUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  setupAutoUpdater();
  createWindow();

  if (app.isPackaged && autoUpdater) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {
        // Silent background startup check; errors surface when user checks manually
      });
    }, 3500);
  }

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

// Auto-Updater IPC
ipcMain.handle('tessera:updater-get-info', () => ({
  version: app.getVersion(),
  isPackaged: app.isPackaged,
  releasesUrl: resolveReleasesUrl(),
}));

ipcMain.handle('tessera:updater-check', async () => {
  const releasesUrl = resolveReleasesUrl();
  if (!autoUpdater) {
    const errPayload = {
      status: 'error',
      currentVersion: app.getVersion(),
      message: 'electron-updater module is unavailable.',
      releasesUrl,
    };
    sendUpdaterEvent(errPayload);
    return errPayload;
  }

  if (!app.isPackaged) {
    const devPayload = {
      status: 'up-to-date',
      currentVersion: app.getVersion(),
      version: app.getVersion(),
      devMode: true,
      releasesUrl,
    };
    sendUpdaterEvent(devPayload);
    return devPayload;
  }

  try {
    sendUpdaterEvent({ status: 'checking', currentVersion: app.getVersion() });
    await autoUpdater.checkForUpdates();
    return {
      ok: true,
      currentVersion: app.getVersion(),
      releasesUrl,
    };
  } catch (err) {
    const errPayload = {
      status: 'error',
      currentVersion: app.getVersion(),
      message: err?.message || 'Unable to check GitHub Releases.',
      releasesUrl,
    };
    sendUpdaterEvent(errPayload);
    return errPayload;
  }
});

ipcMain.handle('tessera:updater-download', async () => {
  if (!autoUpdater || !app.isPackaged) {
    return { ok: false, message: 'Auto-download is only available in packaged builds.' };
  }
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    const errPayload = {
      status: 'error',
      currentVersion: app.getVersion(),
      message: err?.message || 'Download failed.',
      releasesUrl: resolveReleasesUrl(),
    };
    sendUpdaterEvent(errPayload);
    return { ok: false, message: errPayload.message };
  }
});

ipcMain.handle('tessera:updater-install', () => {
  if (!autoUpdater || !app.isPackaged) return false;
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return true;
});

ipcMain.handle('tessera:open-external', async (_event, targetUrl) => {
  try {
    const parsed = new URL(String(targetUrl || ''));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    await shell.openExternal(parsed.toString());
    return true;
  } catch {
    return false;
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
