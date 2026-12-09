import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppDefaults,
  AppUpdateStatusEvent,
  ExportFormat,
  LayoutMode,
  Page,
  ProjectDocument,
  ProjectSaveMode,
  ProjectSettings,
  TextLayer,
  ThemeMode,
  Tile,
  TileImageTransform,
  TileStyle,
} from './types/tessera';
import { loadImageFilesAsAssets } from './data/sampleAssets';
import {
  adjustTilesForSpacing,
  computeSafeArea,
  createUuid,
  DEFAULT_TILE_TRANSFORM,
  generateLayoutTiles,
  randomizeTileAssignments,
  resolveTileStyle,
  swapTileContents,
  syncLinkedTextLayers,
} from './engine/layoutEngine';
import {
  createEmptyPage,
  createSettingsFromDefaults,
  deserializeProject,
  distributePhotosAcrossPages,
  loadDefaults,
  loadDefaultsSync,
  saveDefaults,
  serializeProject,
} from './engine/projectManager';
import { exportProject } from './engine/exportEngine';
import { isNewerVersion, normalizeReleaseNotesText, resolveGitHubReleasesUrl } from './engine/updaterHelpers';
import { useHistory } from './hooks/useHistory';
import { TopBar } from './components/TopBar';
import { LeftSidebar, SidebarTab } from './components/LeftSidebar';
import { WorkspaceCanvas } from './components/WorkspaceCanvas';
import { BottomFilmstrip } from './components/BottomFilmstrip';
import {
  CheckUpdatesModal,
  DistributePagesModal,
  ExportModal,
  SaveProjectModal,
  ShortcutsDefaultsModal,
} from './components/Modals';
import { OfflineBanner } from './components/PWAInstallButton';

function buildInitialDocument(defaults: AppDefaults): ProjectDocument {
  const settings = createSettingsFromDefaults(defaults);
  const layoutMode: LayoutMode = 'hierarchical-mosaic';
  const firstPage = createEmptyPage('Page 1', layoutMode);

  return {
    version: 1,
    name: 'Untitled Collage',
    settings,
    assets: [],
    pages: [firstPage],
    activePageId: firstPage.id,
  };
}

export default function App() {
  const initialDefaults = useMemo(() => loadDefaultsSync(), []);
  const [defaults, setDefaults] = useState<AppDefaults>(initialDefaults);
  const [theme, setTheme] = useState<ThemeMode>(initialDefaults.theme);

  const {
    state: doc,
    set: setDoc,
    undo,
    redo,
    reset: resetDoc,
    canUndo,
    canRedo,
  } = useHistory<ProjectDocument>(() => buildInitialDocument(initialDefaults));

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('layout');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [selectedTileIds, setSelectedTileIds] = useState<string[]>([]);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [editTileMode, setEditTileMode] = useState(false);
  const [linkTargetMode, setLinkTargetMode] = useState(false);

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [distributeOpen, setDistributeOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const githubRepoSlug = typeof __GITHUB_REPO__ !== 'undefined' ? __GITHUB_REPO__ : '';
  const buildAppVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatusEvent>(() => ({
    status: 'idle',
    currentVersion: buildAppVersion,
    releasesUrl: resolveGitHubReleasesUrl(githubRepoSlug),
  }));
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const replacePhotoInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetTileIdRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Sync Electron defaults and auto-updater listener on mount if available
  useEffect(() => {
    loadDefaults().then((loaded) => {
      setDefaults(loaded);
      setTheme(loaded.theme);
    });

    const updater = window.electronAPI?.updater;
    if (!updater) return;

    updater
      .getInfo()
      .then((info) => {
        setUpdateStatus((prev) => ({
          ...prev,
          currentVersion: info.version || prev.currentVersion,
          releasesUrl: info.releasesUrl || prev.releasesUrl,
        }));
      })
      .catch(() => {});

    const unsubscribe = updater.onStatus((payload) => {
      setUpdateStatus((prev) => ({
        ...prev,
        ...payload,
        currentVersion: payload.currentVersion || prev.currentVersion,
        releasesUrl: payload.releasesUrl || prev.releasesUrl,
      }));
      if (payload.status === 'available' || payload.status === 'downloaded') {
        setUpdatesOpen(true);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const handleCheckForUpdates = useCallback(async () => {
    setUpdatesOpen(true);
    const updater = window.electronAPI?.updater;
    if (updater) {
      setUpdateStatus((prev) => ({
        ...prev,
        status: 'checking',
        message: undefined,
      }));
      try {
        const result = await updater.checkForUpdates();
        setUpdateStatus((prev) => ({
          ...prev,
          ...result,
          status: result.status || prev.status,
          currentVersion: result.currentVersion || prev.currentVersion,
          releasesUrl: result.releasesUrl || prev.releasesUrl,
        }));
      } catch (err) {
        setUpdateStatus((prev) => ({
          ...prev,
          status: 'error',
          message: err instanceof Error ? err.message : 'Unable to check for updates.',
        }));
      }
      return;
    }

    if (!githubRepoSlug) {
      setUpdateStatus((prev) => ({
        ...prev,
        status: 'up-to-date',
        message:
          'Automatic desktop updates run in the packaged app connected to GitHub Releases. You can also download new installers directly from GitHub Releases.',
      }));
      return;
    }

    setUpdateStatus((prev) => ({
      ...prev,
      status: 'checking',
      message: undefined,
    }));

    try {
      const response = await fetch(`https://api.github.com/repos/${githubRepoSlug}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!response.ok) {
        throw new Error(
          response.status === 404
            ? 'No public GitHub Release found yet. If this repository is private, open GitHub Releases manually.'
            : `GitHub Releases check failed (${response.status}).`
        );
      }
      const data = (await response.json()) as {
        tag_name?: string;
        name?: string;
        body?: string;
        html_url?: string;
        published_at?: string;
      };
      const tag = data.tag_name || '';
      const cleanVersion = tag.replace(/^v/i, '');
      const current = updateStatus.currentVersion || buildAppVersion;
      if (tag && isNewerVersion(tag, current)) {
        setUpdateStatus((prev) => ({
          ...prev,
          status: 'available',
          version: cleanVersion,
          releaseName: data.name || tag,
          releaseDate: data.published_at || '',
          releaseNotes: normalizeReleaseNotesText(data.body),
          releasesUrl: data.html_url || prev.releasesUrl,
        }));
      } else {
        setUpdateStatus((prev) => ({
          ...prev,
          status: 'up-to-date',
          version: cleanVersion || current,
          releasesUrl: data.html_url || prev.releasesUrl,
          message: 'You are running the latest published release.',
        }));
      }
    } catch (err) {
      setUpdateStatus((prev) => ({
        ...prev,
        status: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to check GitHub Releases. Open the GitHub Releases page manually.',
      }));
    }
  }, [githubRepoSlug, buildAppVersion, updateStatus.currentVersion]);

  const handleDownloadUpdate = useCallback(async () => {
    const updater = window.electronAPI?.updater;
    if (!updater) return;
    setUpdateStatus((prev) => ({
      ...prev,
      status: 'downloading',
      percent: prev.percent ?? 0,
      message: undefined,
    }));
    const res = await updater.downloadUpdate();
    if (!res.ok) {
      setUpdateStatus((prev) => ({
        ...prev,
        status: 'error',
        message: res.message || 'Download failed. Use GitHub Releases to download manually.',
      }));
    }
  }, []);

  const handleRestartAndInstall = useCallback(async () => {
    await window.electronAPI?.updater?.quitAndInstall();
  }, []);

  const handleOpenReleases = useCallback((url: string) => {
    window.electronAPI?.openExternal?.(url);
  }, []);

  // Apply theme class to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const activePage = useMemo(
    () => doc.pages.find((p) => p.id === doc.activePageId) || doc.pages[0],
    [doc.pages, doc.activePageId]
  );

  const selectedTiles = useMemo(
    () => activePage.tiles.filter((t) => selectedTileIds.includes(t.id)),
    [activePage.tiles, selectedTileIds]
  );

  const selectedTextLayer = useMemo(
    () => activePage.textLayers.find((l) => l.id === selectedTextId) || null,
    [activePage.textLayers, selectedTextId]
  );

  const updateActivePage = useCallback(
    (updater: (page: Page, currentDoc: ProjectDocument) => Page, recordHistory = true) => {
      setDoc(
        (prev) => ({
          ...prev,
          pages: prev.pages.map((p) =>
            p.id === prev.activePageId ? updater(p, prev) : p
          ),
        }),
        recordHistory
      );
    },
    [setDoc]
  );

  // Switch mosaic layout mode on active page
  const handleSelectLayout = useCallback(
    (mode: LayoutMode) => {
      updateActivePage((page, currentDoc) => {
        const nextTiles = generateLayoutTiles({
          photoIds: page.photoIds,
          assets: currentDoc.assets,
          layoutMode: mode,
          paperFormat: currentDoc.settings.paperFormat,
          orientation: currentDoc.settings.orientation,
          margins: currentDoc.settings.margins,
          defaultStyle: currentDoc.settings.defaultTileStyle,
          existingTiles: page.tiles,
          customSize: currentDoc.settings.customSize,
          dpi: currentDoc.settings.dpi,
        });
        return {
          ...page,
          layoutMode: mode,
          tiles: nextTiles,
          textLayers: syncLinkedTextLayers(page.tiles, nextTiles, page.textLayers),
        };
      });
    },
    [updateActivePage]
  );

  // Randomize layout (preserving locked tiles)
  const handleRandomizeLayout = useCallback(() => {
    updateActivePage((page) => ({
      ...page,
      tiles: randomizeTileAssignments(page.tiles),
    }));
  }, [updateActivePage]);

  // Update Sheet/Margins/Background/Watermark settings & reflow unlocked tiles if geometry changed
  const handleUpdateSettings = useCallback(
    (updater: (prev: ProjectSettings) => ProjectSettings, recordHistory = true) => {
      setDoc((prev) => {
        const nextSettings = updater(prev.settings);
        const customChanged =
          nextSettings.paperFormat === 'Custom' &&
          (nextSettings.customSize.width !== prev.settings.customSize.width ||
            nextSettings.customSize.height !== prev.settings.customSize.height ||
            nextSettings.customSize.unit !== prev.settings.customSize.unit);
        const nonSpacingGeometryChanged =
          nextSettings.paperFormat !== prev.settings.paperFormat ||
          nextSettings.orientation !== prev.settings.orientation ||
          nextSettings.dpi !== prev.settings.dpi ||
          customChanged ||
          nextSettings.margins.vertical !== prev.settings.margins.vertical ||
          nextSettings.margins.horizontal !== prev.settings.margins.horizontal;
        const spacingChanged = nextSettings.margins.tileSpacing !== prev.settings.margins.tileSpacing;

        let nextPages = prev.pages;
        if (nonSpacingGeometryChanged) {
          nextPages = prev.pages.map((page) => {
            const nextTiles = generateLayoutTiles({
              photoIds: page.photoIds,
              assets: prev.assets,
              layoutMode: page.layoutMode,
              paperFormat: nextSettings.paperFormat,
              orientation: nextSettings.orientation,
              margins: nextSettings.margins,
              defaultStyle: nextSettings.defaultTileStyle,
              existingTiles: page.tiles,
              customSize: nextSettings.customSize,
              dpi: nextSettings.dpi,
            });
            return {
              ...page,
              tiles: nextTiles,
              textLayers: syncLinkedTextLayers(page.tiles, nextTiles, page.textLayers),
            };
          });
        } else if (spacingChanged) {
          const prevSafe = computeSafeArea(
            prev.settings.paperFormat,
            prev.settings.orientation,
            prev.settings.margins,
            prev.settings.customSize,
            prev.settings.dpi
          );
          const nextSafe = computeSafeArea(
            nextSettings.paperFormat,
            nextSettings.orientation,
            nextSettings.margins,
            nextSettings.customSize,
            nextSettings.dpi
          );
          nextPages = prev.pages.map((page) => {
            const nextTiles = adjustTilesForSpacing(page.tiles, prevSafe, nextSafe);
            return {
              ...page,
              tiles: nextTiles,
              textLayers: syncLinkedTextLayers(page.tiles, nextTiles, page.textLayers),
            };
          });
        }

        return {
          ...prev,
          settings: nextSettings,
          pages: nextPages,
        };
      }, recordHistory);
    },
    [setDoc]
  );

  // Import images (with unique UUID per item, safe for duplicate filenames)
  const handleImportFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const imported = await loadImageFilesAsAssets(fileList);
      if (imported.length === 0) return;

      setDoc((prev) => {
        const nextAssets = [...prev.assets, ...imported];
        const newIds = imported.map((a) => a.id);
        const nextPages = prev.pages.map((p) => {
          if (p.id !== prev.activePageId) return p;
          const nextPhotoIds = [...p.photoIds, ...newIds];
          const nextTiles = generateLayoutTiles({
            photoIds: nextPhotoIds,
            assets: nextAssets,
            layoutMode: p.layoutMode,
            paperFormat: prev.settings.paperFormat,
            orientation: prev.settings.orientation,
            margins: prev.settings.margins,
            defaultStyle: prev.settings.defaultTileStyle,
            existingTiles: p.tiles,
            customSize: prev.settings.customSize,
            dpi: prev.settings.dpi,
          });
          return {
            ...p,
            photoIds: nextPhotoIds,
            tiles: nextTiles,
            textLayers: syncLinkedTextLayers(p.tiles, nextTiles, p.textLayers),
          };
        });
        return { ...prev, assets: nextAssets, pages: nextPages };
      });
      showToast(`Imported ${imported.length} photo${imported.length > 1 ? 's' : ''}`);
    },
    [setDoc, showToast]
  );

  // Remove photo from import & update all pages cleanly
  const handleRemoveAsset = useCallback(
    (assetId: string) => {
      setDoc((prev) => {
        const nextAssets = prev.assets.filter((a) => a.id !== assetId);
        const nextPages = prev.pages.map((p) => {
          if (!p.photoIds.includes(assetId)) return p;
          const nextPhotoIds = p.photoIds.filter((id) => id !== assetId);
          const nextTiles = generateLayoutTiles({
            photoIds: nextPhotoIds,
            assets: nextAssets,
            layoutMode: p.layoutMode,
            paperFormat: prev.settings.paperFormat,
            orientation: prev.settings.orientation,
            margins: prev.settings.margins,
            defaultStyle: prev.settings.defaultTileStyle,
            existingTiles: p.tiles.filter((t) => t.imageId !== assetId),
            customSize: prev.settings.customSize,
            dpi: prev.settings.dpi,
          });
          return {
            ...p,
            photoIds: nextPhotoIds,
            tiles: nextTiles,
            textLayers: syncLinkedTextLayers(p.tiles, nextTiles, p.textLayers),
          };
        });
        return { ...prev, assets: nextAssets, pages: nextPages };
      });
      setSelectedTileIds([]);
    },
    [setDoc]
  );

  // Remove multiple selected assets in bulk
  const handleRemoveMultipleAssets = useCallback(
    (assetIds: string[]) => {
      if (assetIds.length === 0) return;
      const removeSet = new Set(assetIds);
      setDoc((prev) => {
        const nextAssets = prev.assets.filter((a) => !removeSet.has(a.id));
        const nextPages = prev.pages.map((p) => {
          if (!p.photoIds.some((id) => removeSet.has(id))) return p;
          const nextPhotoIds = p.photoIds.filter((id) => !removeSet.has(id));
          const nextTiles = generateLayoutTiles({
            photoIds: nextPhotoIds,
            assets: nextAssets,
            layoutMode: p.layoutMode,
            paperFormat: prev.settings.paperFormat,
            orientation: prev.settings.orientation,
            margins: prev.settings.margins,
            defaultStyle: prev.settings.defaultTileStyle,
            existingTiles: p.tiles.filter((t) => !t.imageId || !removeSet.has(t.imageId)),
            customSize: prev.settings.customSize,
            dpi: prev.settings.dpi,
          });
          return {
            ...p,
            photoIds: nextPhotoIds,
            tiles: nextTiles,
            textLayers: syncLinkedTextLayers(p.tiles, nextTiles, p.textLayers),
          };
        });
        return { ...prev, assets: nextAssets, pages: nextPages };
      });
      setSelectedTileIds([]);
      showToast(`Removed ${assetIds.length} photo${assetIds.length > 1 ? 's' : ''}`);
    },
    [setDoc, showToast]
  );

  // Clear all imported assets
  const handleClearAllAssets = useCallback(() => {
    setDoc((prev) => {
      if (prev.assets.length === 0) return prev;
      return {
        ...prev,
        assets: [],
        pages: prev.pages.map((p) => ({
          ...p,
          photoIds: [],
          tiles: [],
          textLayers: syncLinkedTextLayers(p.tiles, [], p.textLayers),
        })),
      };
    });
    setSelectedTileIds([]);
    showToast('Cleared all imported photos');
  }, [setDoc, showToast]);

  // Toggle asset inclusion on active page when clicked in filmstrip
  const handleAssignAssetToActivePage = useCallback(
    (assetId: string) => {
      updateActivePage((page, currentDoc) => {
        const exists = page.photoIds.includes(assetId);
        const nextPhotoIds = exists
          ? page.photoIds.filter((id) => id !== assetId)
          : [...page.photoIds, assetId];
        const nextTiles = generateLayoutTiles({
          photoIds: nextPhotoIds,
          assets: currentDoc.assets,
          layoutMode: page.layoutMode,
          paperFormat: currentDoc.settings.paperFormat,
          orientation: currentDoc.settings.orientation,
          margins: currentDoc.settings.margins,
          defaultStyle: currentDoc.settings.defaultTileStyle,
          existingTiles: exists ? page.tiles.filter((t) => t.imageId !== assetId) : page.tiles,
          customSize: currentDoc.settings.customSize,
          dpi: currentDoc.settings.dpi,
        });
        return {
          ...page,
          photoIds: nextPhotoIds,
          tiles: nextTiles,
          textLayers: syncLinkedTextLayers(page.tiles, nextTiles, page.textLayers),
        };
      });
    },
    [updateActivePage]
  );

  // Tile selections & locks
  const handleSelectTiles = useCallback((ids: string[], append = false) => {
    if (!append) {
      setSelectedTileIds(ids);
      return;
    }
    setSelectedTileIds((prev) => {
      const set = new Set(prev);
      for (const id of ids) {
        if (set.has(id)) set.delete(id);
        else set.add(id);
      }
      return Array.from(set);
    });
  }, []);

  const handleToggleLockPositionSelected = useCallback(() => {
    if (selectedTileIds.length === 0) return;
    updateActivePage((page) => {
      const targetTiles = page.tiles.filter((t) => selectedTileIds.includes(t.id));
      const allLocked = targetTiles.every((t) => t.lockPosition);
      const nextLock = !allLocked;
      return {
        ...page,
        tiles: page.tiles.map((t) => {
          if (!selectedTileIds.includes(t.id)) return t;
          // In multi-selection, preserve already-locked tiles when locking new ones
          if (selectedTileIds.length > 1 && t.lockPosition && !allLocked) {
            return t;
          }
          return { ...t, lockPosition: nextLock };
        }),
      };
    });
  }, [selectedTileIds, updateActivePage]);

  const handleToggleLockAspectSelected = useCallback(() => {
    if (selectedTileIds.length === 0) return;
    updateActivePage((page) => {
      const targetTiles = page.tiles.filter((t) => selectedTileIds.includes(t.id));
      const allLocked = targetTiles.every((t) => t.lockAspectRatio);
      const nextLock = !allLocked;
      return {
        ...page,
        tiles: page.tiles.map((t) => {
          if (!selectedTileIds.includes(t.id)) return t;
          if (selectedTileIds.length > 1 && t.lockAspectRatio && !allLocked) {
            return t;
          }
          return { ...t, lockAspectRatio: nextLock };
        }),
      };
    });
  }, [selectedTileIds, updateActivePage]);

  const handleUpdateGlobalTileStyle = useCallback(
    (patch: Partial<TileStyle>) => {
      setDoc((prev) => {
        const nextDefault = { ...prev.settings.defaultTileStyle, ...patch };
        return {
          ...prev,
          settings: {
            ...prev.settings,
            defaultTileStyle: nextDefault,
          },
          pages: prev.pages.map((p) => ({
            ...p,
            tiles: p.tiles.map((t) => ({
              ...t,
              style: resolveTileStyle(t, nextDefault),
            })),
          })),
        };
      });
    },
    [setDoc]
  );

  const handleApplyTileStyleToSelected = useCallback(
    (patch: Partial<TileStyle>) => {
      if (selectedTileIds.length === 0) return;
      updateActivePage((page, currentDoc) => ({
        ...page,
        tiles: page.tiles.map((t) => {
          if (!selectedTileIds.includes(t.id)) return t;
          const nextOverride: Partial<TileStyle> = {
            ...(t.styleOverride || {}),
            ...patch,
          };
          return {
            ...t,
            styleOverride: nextOverride,
            style: resolveTileStyle(
              { styleOverride: nextOverride },
              currentDoc.settings.defaultTileStyle
            ),
          };
        }),
      }));
    },
    [selectedTileIds, updateActivePage]
  );

  const handleApplyTileStyleToAll = useCallback(
    (style: TileStyle) => {
      setDoc((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          defaultTileStyle: { ...style },
        },
        pages: prev.pages.map((p) =>
          p.id === prev.activePageId
            ? {
                ...p,
                tiles: p.tiles.map((t) => ({
                  ...t,
                  styleOverride: undefined,
                  style: { ...style },
                })),
              }
            : p
        ),
      }));
    },
    [setDoc]
  );

  const handleApplyFitFillToAll = useCallback(
    (fitMode: 'fill' | 'fit') => {
      updateActivePage((page) => ({
        ...page,
        tiles: page.tiles.map((t) => ({
          ...t,
          transform: { ...t.transform, fitMode },
        })),
      }));
    },
    [updateActivePage]
  );

  const handleUpdateTileTransform = useCallback(
    (tileId: string, patch: Partial<TileImageTransform>, commitHistory = true) => {
      updateActivePage(
        (page) => ({
          ...page,
          tiles: page.tiles.map((t) =>
            t.id === tileId ? { ...t, transform: { ...t.transform, ...patch } } : t
          ),
        }),
        commitHistory
      );
    },
    [updateActivePage]
  );

  const handleReplaceTilePhotoTrigger = useCallback((tileId: string) => {
    replaceTargetTileIdRef.current = tileId;
    replacePhotoInputRef.current?.click();
  }, []);

  const handleReplaceTilePhotoFile = useCallback(
    async (files: FileList | null) => {
      const tileId = replaceTargetTileIdRef.current;
      if (!tileId || !files?.length) return;
      const loaded = await loadImageFilesAsAssets([files[0]]);
      if (loaded.length === 0) return;
      const newAsset = loaded[0];

      setDoc((prev) => {
        const nextAssets = [...prev.assets, newAsset];
        const nextPages = prev.pages.map((p) => {
          if (p.id !== prev.activePageId) return p;
          const oldTile = p.tiles.find((t) => t.id === tileId);
          const nextPhotoIds = p.photoIds.map((id) => (id === oldTile?.imageId ? newAsset.id : id));
          if (!oldTile?.imageId) nextPhotoIds.push(newAsset.id);
          return {
            ...p,
            photoIds: nextPhotoIds,
            tiles: p.tiles.map((t) =>
              t.id === tileId
                ? {
                    ...t,
                    imageId: newAsset.id,
                    transform: { ...DEFAULT_TILE_TRANSFORM, fitMode: t.transform.fitMode },
                  }
                : t
            ),
          };
        });
        return { ...prev, assets: nextAssets, pages: nextPages };
      });
    },
    [setDoc]
  );

  // Text Layer actions
  const handleAddTextLayer = useCallback(() => {
    const newLayer: TextLayer = {
      id: createUuid(),
      text: 'FolioGrid Title',
      x: 0.25,
      y: 0.44,
      w: 0.5,
      h: 0.12,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 28,
      color: '#0f172a',
      bold: true,
      italic: false,
      align: 'center',
      hasBackground: true,
      backgroundColor: '#ffffff',
      backgroundOpacity: 100,
      borderRadius: 0,
      vertical: false,
      linkedTileId: null,
      zOrder: 'above-tiles',
    };

    updateActivePage((page) => ({
      ...page,
      textLayers: [...page.textLayers, newLayer],
    }));
    setSelectedTextId(newLayer.id);
    setSelectedTileIds([]);
    setLinkTargetMode(false);
    setSidebarTab('text');
  }, [updateActivePage]);

  const handleUpdateTextLayer = useCallback(
    (id: string, patch: Partial<TextLayer>, commitHistory = true) => {
      updateActivePage(
        (page) => ({
          ...page,
          textLayers: page.textLayers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
        }),
        commitHistory
      );
    },
    [updateActivePage]
  );

  const handleCenterTextLayer = useCallback(
    (id: string, axis: 'horizontal' | 'vertical') => {
      updateActivePage((page) => ({
        ...page,
        textLayers: page.textLayers.map((l) => {
          if (l.id !== id) return l;
          return axis === 'horizontal' ? { ...l, x: (1 - l.w) / 2 } : { ...l, y: (1 - l.h) / 2 };
        }),
      }));
    },
    [updateActivePage]
  );

  const handleDeleteTextLayer = useCallback(
    (id: string) => {
      updateActivePage((page) => ({
        ...page,
        textLayers: page.textLayers.filter((l) => l.id !== id),
      }));
      if (selectedTextId === id) {
        setSelectedTextId(null);
        setLinkTargetMode(false);
      }
    },
    [selectedTextId, updateActivePage]
  );

  // Delete selected items
  const handleDeleteSelected = useCallback(() => {
    if (selectedTextId) {
      handleDeleteTextLayer(selectedTextId);
      return;
    }
    if (selectedTileIds.length > 0) {
      updateActivePage((page, currentDoc) => {
        const tilesToRemove = new Set(
          page.tiles.filter((t) => selectedTileIds.includes(t.id) && !t.lockPosition).map((t) => t.id)
        );
        if (tilesToRemove.size === 0) return page;
        const removedImageIds = new Set(
          page.tiles.filter((t) => tilesToRemove.has(t.id)).map((t) => t.imageId).filter(Boolean)
        );
        const nextPhotoIds = page.photoIds.filter((id) => !removedImageIds.has(id));
        const nextTiles = generateLayoutTiles({
          photoIds: nextPhotoIds,
          assets: currentDoc.assets,
          layoutMode: page.layoutMode,
          paperFormat: currentDoc.settings.paperFormat,
          orientation: currentDoc.settings.orientation,
          margins: currentDoc.settings.margins,
          defaultStyle: currentDoc.settings.defaultTileStyle,
          existingTiles: page.tiles.filter((t) => !tilesToRemove.has(t.id)),
          customSize: currentDoc.settings.customSize,
          dpi: currentDoc.settings.dpi,
        });
        return {
          ...page,
          photoIds: nextPhotoIds,
          tiles: nextTiles,
          textLayers: syncLinkedTextLayers(page.tiles, nextTiles, page.textLayers),
        };
      });
      setSelectedTileIds([]);
    }
  }, [selectedTextId, selectedTileIds, handleDeleteTextLayer, updateActivePage]);

  // Multi-page operations
  const handleAddPage = useCallback(() => {
    setDoc((prev) => {
      const nextPage = createEmptyPage(`Page ${prev.pages.length + 1}`, activePage.layoutMode);
      return {
        ...prev,
        pages: [...prev.pages, nextPage],
        activePageId: nextPage.id,
      };
    });
    setSelectedTileIds([]);
    setSelectedTextId(null);
    setLinkTargetMode(false);
  }, [activePage.layoutMode, setDoc]);

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      setDoc((prev) => {
        const src = prev.pages.find((p) => p.id === pageId);
        if (!src) return prev;
        const tileIdMap = new Map<string, string>();
        const copiedTiles = src.tiles.map((t) => {
          const nextId = createUuid();
          tileIdMap.set(t.id, nextId);
          return { ...t, id: nextId };
        });
        const copy: Page = {
          ...src,
          id: createUuid(),
          name: `${src.name} Copy`,
          tiles: copiedTiles,
          textLayers: src.textLayers.map((l) => ({
            ...l,
            id: createUuid(),
            linkedTileId: l.linkedTileId ? tileIdMap.get(l.linkedTileId) ?? null : null,
          })),
        };
        return {
          ...prev,
          pages: [...prev.pages, copy],
          activePageId: copy.id,
        };
      });
    },
    [setDoc]
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      setDoc((prev) => {
        if (prev.pages.length <= 1) return prev;
        const remaining = prev.pages.filter((p) => p.id !== pageId);
        const nextActive =
          prev.activePageId === pageId ? remaining[0].id : prev.activePageId;
        return {
          ...prev,
          pages: remaining,
          activePageId: nextActive,
        };
      });
    },
    [setDoc]
  );

  const handleDistributeAcrossPages = useCallback(
    (maxPerPage: number) => {
      setDoc((prev) => {
        const nextPages = distributePhotosAcrossPages({
          photoIds: prev.assets.map((a) => a.id),
          maxPerPage,
          layoutMode: activePage.layoutMode,
          assets: prev.assets,
          settings: prev.settings,
        });
        return {
          ...prev,
          pages: nextPages,
          activePageId: nextPages[0].id,
        };
      });
      setSelectedTileIds([]);
      setSelectedTextId(null);
      showToast('Distributed photos across pages');
    },
    [activePage.layoutMode, setDoc, showToast]
  );

  // Project Save / Open (.foliogrid)
  const handleSaveProjectFile = useCallback(
    async (mode: ProjectSaveMode) => {
      const jsonContent = await serializeProject(doc, mode);
      const suggestedName = `${(doc.name || 'foliogrid-project').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}.foliogrid`;

      if (window.electronAPI?.saveProject) {
        const res = await window.electronAPI.saveProject({ suggestedName, jsonContent });
        if (!res.canceled) showToast(`Saved ${suggestedName} (${mode})`);
        return;
      }

      const blob = new Blob([jsonContent], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = suggestedName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Saved ${suggestedName} (${mode})`);
    },
    [doc, showToast]
  );

  const handleOpenProjectTrigger = useCallback(async () => {
    if (window.electronAPI?.openProject) {
      const res = await window.electronAPI.openProject();
      if (!res.canceled && res.content) {
        const loaded = await deserializeProject(res.content);
        resetDoc(loaded.document);
        showToast(
          loaded.missingLinks.length > 0
            ? `Opened project (${loaded.missingLinks.length} linked file(s) missing)`
            : `Opened ${loaded.document.name}`
        );
      }
      return;
    }
    projectInputRef.current?.click();
  }, [resetDoc, showToast]);

  const handleOpenProjectFromFile = useCallback(
    async (files: FileList | null) => {
      if (!files?.length) return;
      const text = await files[0].text();
      try {
        const loaded = await deserializeProject(text);
        resetDoc(loaded.document);
        showToast(`Opened ${loaded.document.name}`);
      } catch {
        showToast('Invalid .foliogrid project file');
      }
    },
    [resetDoc, showToast]
  );

  // Save Defaults
  const handleSaveDefaults = useCallback(
    async (nextDefaults: AppDefaults) => {
      setDefaults(nextDefaults);
      setTheme(nextDefaults.theme);
      await saveDefaults(nextDefaults);
      showToast('Startup defaults saved');
    },
    [showToast]
  );

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTyping =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setSaveOpen(true);
        return;
      }
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        photoInputRef.current?.click();
        return;
      }
      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setExportOpen(true);
        return;
      }

      if (isTyping || e.altKey) return;

      const key = e.key.toLowerCase();

      if (key === 'r' && e.shiftKey && !mod) {
        if (selectedTileIds.length > 0) {
          e.preventDefault();
          handleReplaceTilePhotoTrigger(selectedTileIds[0]);
        }
      } else if (key === 'r' && !e.shiftKey && !mod) {
        e.preventDefault();
        handleRandomizeLayout();
      } else if (key === 't' && !mod) {
        e.preventDefault();
        handleAddTextLayer();
      } else if (key === 'f' && !mod) {
        if (selectedTileIds.length > 0) {
          e.preventDefault();
          updateActivePage((page) => {
            const first = page.tiles.find((t) => selectedTileIds.includes(t.id));
            const nextFit = first?.transform.fitMode === 'fill' ? 'fit' : 'fill';
            return {
              ...page,
              tiles: page.tiles.map((t) =>
                selectedTileIds.includes(t.id)
                  ? { ...t, transform: { ...t.transform, fitMode: nextFit } }
                  : t
              ),
            };
          });
        }
      } else if (key === 'c' && !mod) {
        if (selectedTileIds.length > 0) {
          e.preventDefault();
          updateActivePage((page) => ({
            ...page,
            tiles: page.tiles.map((t) =>
              selectedTileIds.includes(t.id)
                ? { ...t, transform: { ...t.transform, panX: 0, panY: 0 } }
                : t
            ),
          }));
        }
      } else if (key === 'h' && !mod) {
        if (selectedTileIds.length > 0) {
          e.preventDefault();
          updateActivePage((page) => ({
            ...page,
            tiles: page.tiles.map((t) =>
              selectedTileIds.includes(t.id)
                ? { ...t, transform: { ...t.transform, flipH: !t.transform.flipH } }
                : t
            ),
          }));
        }
      } else if (key === 'v' && !mod) {
        if (selectedTileIds.length > 0) {
          e.preventDefault();
          updateActivePage((page) => ({
            ...page,
            tiles: page.tiles.map((t) =>
              selectedTileIds.includes(t.id)
                ? { ...t, transform: { ...t.transform, flipV: !t.transform.flipV } }
                : t
            ),
          }));
        }
      } else if (key === 'l' && !mod) {
        e.preventDefault();
        handleToggleLockPositionSelected();
      } else if (key === 'p' && !mod) {
        e.preventDefault();
        handleToggleLockAspectSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undo,
    redo,
    selectedTileIds,
    handleRandomizeLayout,
    handleAddTextLayer,
    handleReplaceTilePhotoTrigger,
    updateActivePage,
    handleToggleLockPositionSelected,
    handleToggleLockAspectSelected,
    handleDeleteSelected,
  ]);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Hidden File Inputs */}
      <input
        ref={photoInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={projectInputRef}
        type="file"
        accept=".foliogrid,.tessera,.json,application/json"
        className="hidden"
        onChange={(e) => {
          handleOpenProjectFromFile(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replacePhotoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleReplaceTilePhotoFile(e.target.files);
          e.target.value = '';
        }}
      />

      <TopBar
        projectName={doc.name}
        onProjectNameChange={(name) => setDoc((prev) => ({ ...prev, name }), false)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onImportPhotos={() => photoInputRef.current?.click()}
        onOpenProject={handleOpenProjectTrigger}
        onSaveProject={() => setSaveOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenExport={() => setExportOpen(true)}
        snapEnabled={doc.settings.snapEnabled !== false}
        onToggleSnap={() =>
          handleUpdateSettings(
            (prev) => ({ ...prev, snapEnabled: prev.snapEnabled === false ? true : false }),
            false
          )
        }
        appVersion={updateStatus.currentVersion || buildAppVersion}
        updateAvailable={updateStatus.status === 'available' || updateStatus.status === 'downloaded'}
        onCheckForUpdates={handleCheckForUpdates}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onToggleMobileSidebar={() => setMobileSidebarOpen((o) => !o)}
      />

      {/* Middle Studio Area: Left Sidebar + Central Canvas */}
      <div className="flex-1 min-h-0 flex relative">
        {mobileSidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMobileSidebarOpen(false)}
            className="fixed inset-0 top-14 bg-black/40 z-30 lg:hidden"
          />
        )}

        {/* Desktop Sidebar & Mobile Drawer */}
        <div
          className={`${
            mobileSidebarOpen ? 'fixed inset-y-14 left-0 z-40 shadow-2xl' : 'hidden'
          } lg:block lg:static h-full`}
        >
          <LeftSidebar
            activeTab={sidebarTab}
            onTabChange={setSidebarTab}
            activePageId={activePage.id}
            layoutMode={activePage.layoutMode}
            onSelectLayout={handleSelectLayout}
            onRandomizeLayout={handleRandomizeLayout}
            settings={doc.settings}
            onUpdateSettings={handleUpdateSettings}
            tiles={activePage.tiles}
            assets={doc.assets}
            selectedTiles={selectedTiles}
            editTileMode={editTileMode}
            onToggleEditTileMode={() => setEditTileMode((m) => !m)}
            onToggleLockPositionSelected={handleToggleLockPositionSelected}
            onToggleLockAspectSelected={handleToggleLockAspectSelected}
            onUpdateGlobalTileStyle={handleUpdateGlobalTileStyle}
            onApplyTileStyleToSelected={handleApplyTileStyleToSelected}
            onApplyTileStyleToAll={handleApplyTileStyleToAll}
            onApplyFitFillToAll={handleApplyFitFillToAll}
            selectedTextLayer={selectedTextLayer}
            linkTargetMode={linkTargetMode}
            onToggleLinkTargetMode={() => setLinkTargetMode((m) => !m)}
            onAddTextLayer={handleAddTextLayer}
            onUpdateTextLayer={(id, patch) => handleUpdateTextLayer(id, patch, true)}
            onCenterTextLayer={handleCenterTextLayer}
            onDeleteTextLayer={handleDeleteTextLayer}
            onImportPhotos={() => photoInputRef.current?.click()}
            onSaveProject={() => setSaveOpen(true)}
            onOpenProject={handleOpenProjectTrigger}
            onOpenShortcuts={() => setShortcutsOpen(true)}
          />
        </div>

        <WorkspaceCanvas
          page={activePage}
          settings={doc.settings}
          assets={doc.assets}
          selectedTileIds={selectedTileIds}
          selectedTextId={selectedTextId}
          editTileMode={editTileMode}
          linkTargetMode={linkTargetMode}
          onPickTileForTextLink={(tileId) => {
            if (selectedTextId) {
              handleUpdateTextLayer(selectedTextId, { linkedTileId: tileId }, true);
            }
            setLinkTargetMode(false);
          }}
          onSelectTiles={handleSelectTiles}
          onSelectText={(id) => {
            setSelectedTextId(id);
            if (!id) setLinkTargetMode(false);
            if (id) setSidebarTab('text');
          }}
          onToggleEditTileMode={(active) =>
            setEditTileMode((prev) => (typeof active === 'boolean' ? active : !prev))
          }
          onUpdateTiles={(nextTiles, commit = true) =>
            updateActivePage(
              (p) => ({
                ...p,
                tiles: nextTiles,
                textLayers: syncLinkedTextLayers(p.tiles, nextTiles, p.textLayers),
              }),
              commit
            )
          }
          onSwapTiles={(sourceId, targetId) =>
            updateActivePage((p) => ({
              ...p,
              tiles: swapTileContents(p.tiles, sourceId, targetId),
            }))
          }
          onUpdateTileTransform={handleUpdateTileTransform}
          onReplaceTilePhoto={handleReplaceTilePhotoTrigger}
          onApplyFitFillToAll={handleApplyFitFillToAll}
          onUpdateTextLayer={handleUpdateTextLayer}
          onUpdateWatermark={(patch, commit = true) =>
            handleUpdateSettings(
              (prev) => ({
                ...prev,
                watermark: { ...prev.watermark, ...patch },
              }),
              commit
            )
          }
          onImportPhotos={() => photoInputRef.current?.click()}
          onDropFiles={(files) => handleImportFiles(files)}
        />
      </div>

      <BottomFilmstrip
        pages={doc.pages}
        activePageId={activePage.id}
        assets={doc.assets}
        settings={doc.settings}
        onSelectPage={(id) => {
          setDoc((prev) => ({ ...prev, activePageId: id }), false);
          setSelectedTileIds([]);
          setSelectedTextId(null);
          setLinkTargetMode(false);
        }}
        onAddPage={handleAddPage}
        onDuplicatePage={handleDuplicatePage}
        onDeletePage={handleDeletePage}
        onOpenDistribute={() => setDistributeOpen(true)}
        onImportPhotos={() => photoInputRef.current?.click()}
        onAssignAssetToActivePage={handleAssignAssetToActivePage}
        onRemoveAsset={handleRemoveAsset}
        onRemoveMultipleAssets={handleRemoveMultipleAssets}
        onClearAllAssets={handleClearAllAssets}
      />

      {/* Modals */}
      <ShortcutsDefaultsModal
        open={shortcutsOpen}
        defaults={defaults}
        onSaveDefaults={handleSaveDefaults}
        onClose={() => setShortcutsOpen(false)}
      />

      <SaveProjectModal
        open={saveOpen}
        projectName={doc.name}
        onSave={handleSaveProjectFile}
        onClose={() => setSaveOpen(false)}
      />

      <DistributePagesModal
        open={distributeOpen}
        totalPhotos={doc.assets.length}
        onDistribute={handleDistributeAcrossPages}
        onClose={() => setDistributeOpen(false)}
      />

      <ExportModal
        open={exportOpen}
        document={doc}
        onExport={async (format: ExportFormat, onProgress) => {
          await exportProject(doc, format, onProgress);
          showToast(`Exported ${format.toUpperCase()} successfully`);
        }}
        onClose={() => setExportOpen(false)}
      />

      <CheckUpdatesModal
        open={updatesOpen}
        status={updateStatus}
        isElectron={Boolean(window.electronAPI?.isElectron)}
        onCheckNow={handleCheckForUpdates}
        onDownloadAndInstall={handleDownloadUpdate}
        onRestartAndInstall={handleRestartAndInstall}
        onOpenReleases={handleOpenReleases}
        onClose={() => setUpdatesOpen(false)}
      />

      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg"
        >
          {toastMsg}
        </div>
      )}

      <OfflineBanner />
    </div>
  );
}
