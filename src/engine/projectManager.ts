import type {
  AppDefaults,
  ImageAsset,
  LayoutMode,
  Page,
  ProjectDocument,
  ProjectSaveMode,
  ProjectSettings,
} from '../types/tessera';
import { createUuid, DEFAULT_TILE_STYLE, generateLayoutTiles } from './layoutEngine';

export const DEFAULTS_STORAGE_KEY = 'foliogrid_defaults_v1';
const LEGACY_DEFAULTS_STORAGE_KEY = 'tessera_studio_defaults_v1';

export const DEFAULT_APP_DEFAULTS: AppDefaults = {
  paperFormat: 'A4',
  customSize: { width: 210, height: 297, unit: 'mm' },
  orientation: 'portrait',
  dpi: 300,
  tileSpacing: 16,
  marginVertical: 24,
  marginHorizontal: 24,
  marginLocked: true,
  backgroundType: 'solid',
  theme: 'light',
};

export function loadDefaultsSync(): AppDefaults {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw =
        localStorage.getItem(DEFAULTS_STORAGE_KEY) ||
        localStorage.getItem(LEGACY_DEFAULTS_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_APP_DEFAULTS, ...JSON.parse(raw) };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_APP_DEFAULTS };
}

export async function loadDefaults(): Promise<AppDefaults> {
  if (typeof window !== 'undefined' && window.electronAPI?.store) {
    try {
      const stored = await window.electronAPI.store.getDefaults();
      if (stored && typeof stored === 'object') {
        return { ...DEFAULT_APP_DEFAULTS, ...(stored as Partial<AppDefaults>) };
      }
    } catch {
      // fall back to localStorage
    }
  }
  return loadDefaultsSync();
}

export async function saveDefaults(defaults: AppDefaults): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEFAULTS_STORAGE_KEY, JSON.stringify(defaults));
    }
  } catch {
    // ignore storage quota issues
  }
  if (typeof window !== 'undefined' && window.electronAPI?.store) {
    try {
      await window.electronAPI.store.setDefaults(defaults);
    } catch {
      // ignore IPC failure
    }
  }
}

export function createSettingsFromDefaults(defaults: AppDefaults): ProjectSettings {
  return {
    paperFormat: defaults.paperFormat,
    customSize: defaults.customSize ? { ...defaults.customSize } : { width: 210, height: 297, unit: 'mm' },
    orientation: defaults.orientation,
    dpi: defaults.dpi,
    bleedMm: 0,
    cropMarks: false,
    background: {
      type: defaults.backgroundType,
      solidColor: '#ffffff',
      gradientKind: 'linear',
      gradientAngle: 135,
      gradientStops: ['#f8fafc', '#cbd5e1'],
    },
    margins: {
      vertical: defaults.marginVertical,
      horizontal: defaults.marginHorizontal,
      tileSpacing: defaults.tileSpacing,
      locked: defaults.marginLocked,
    },
    defaultTileStyle: { ...DEFAULT_TILE_STYLE },
    watermark: {
      enabled: false,
      imageSrc: null,
      position: 'bottom-right',
      x: 0.9,
      y: 0.9,
      scalePercent: 18,
      opacityPercent: 75,
      applyToAllPages: true,
    },
    snapEnabled: true,
  };
}

export function createEmptyPage(name: string, layoutMode: LayoutMode = 'hierarchical-mosaic'): Page {
  return {
    id: createUuid(),
    name,
    layoutMode,
    photoIds: [],
    tiles: [],
    textLayers: [],
  };
}

/**
 * Distributes a flat list of photo IDs across pages according to maxPerPage,
 * regenerating clean layouts for every generated page.
 */
export function distributePhotosAcrossPages(params: {
  photoIds: string[];
  maxPerPage: number;
  layoutMode: LayoutMode;
  assets: ImageAsset[];
  settings: ProjectSettings;
}): Page[] {
  const { photoIds, maxPerPage, layoutMode, assets, settings } = params;
  const perPage = Math.max(1, Math.floor(maxPerPage));

  if (photoIds.length === 0) {
    return [createEmptyPage('Page 1', layoutMode)];
  }

  const pages: Page[] = [];
  for (let i = 0; i < photoIds.length; i += perPage) {
    const chunk = photoIds.slice(i, i + perPage);
    const pageIndex = Math.floor(i / perPage) + 1;
    const tiles = generateLayoutTiles({
      photoIds: chunk,
      assets,
      layoutMode,
      paperFormat: settings.paperFormat,
      orientation: settings.orientation,
      margins: settings.margins,
      defaultStyle: settings.defaultTileStyle,
      customSize: settings.customSize,
      dpi: settings.dpi,
    });
    pages.push({
      id: createUuid(),
      name: `Page ${pageIndex}`,
      layoutMode,
      photoIds: chunk,
      tiles,
      textLayers: [],
    });
  }
  return pages;
}

export interface SerializedFolioGridProject {
  format: 'foliogrid-project' | 'tessera-studio-project';
  version: 1;
  saveMode: ProjectSaveMode;
  savedAt: string;
  document: ProjectDocument;
}

async function assetToEmbeddedDataUrl(src: string): Promise<string> {
  if (src.startsWith('data:')) return src;
  if (typeof fetch === 'undefined') return src;
  const response = await fetch(src);
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : src);
    reader.onerror = () => reject(new Error('Failed to encode asset as DataURL'));
    reader.readAsDataURL(blob);
  });
}

export async function serializeProject(
  doc: ProjectDocument,
  mode: ProjectSaveMode
): Promise<string> {
  let serializedAssets: ImageAsset[];

  if (mode === 'embedded') {
    serializedAssets = await Promise.all(
      doc.assets.map(async (asset) => {
        try {
          const embeddedSrc = await assetToEmbeddedDataUrl(asset.src);
          return { ...asset, src: embeddedSrc };
        } catch {
          return { ...asset };
        }
      })
    );
  } else {
    // Linked mode: strip heavy base64 payloads when a linkedPath or URL reference exists
    serializedAssets = doc.assets.map((asset) => ({
      ...asset,
      src: asset.linkedPath ? '' : asset.src.startsWith('data:') ? '' : asset.src,
    }));
  }

  const payload: SerializedFolioGridProject = {
    format: 'foliogrid-project',
    version: 1,
    saveMode: mode,
    savedAt: new Date().toISOString(),
    document: {
      ...doc,
      assets: serializedAssets,
    },
  };
  return JSON.stringify(payload, null, 2);
}

export async function deserializeProject(jsonString: string): Promise<{
  document: ProjectDocument;
  saveMode: ProjectSaveMode;
  missingLinks: string[];
}> {
  const parsed = JSON.parse(jsonString) as SerializedFolioGridProject;
  if (
    !parsed ||
    (parsed.format !== 'foliogrid-project' && parsed.format !== 'tessera-studio-project') ||
    !parsed.document
  ) {
    throw new Error('Invalid .foliogrid project file format.');
  }

  const missingLinks: string[] = [];
  const doc = parsed.document;
  const fallbackSettings = createSettingsFromDefaults(DEFAULT_APP_DEFAULTS);

  const resolvedAssets: ImageAsset[] = await Promise.all(
    doc.assets.map(async (asset) => {
      if (asset.src) return asset;
      if (asset.linkedPath && typeof window !== 'undefined' && window.electronAPI?.readLinkedFile) {
        const dataUrl = await window.electronAPI.readLinkedFile(asset.linkedPath);
        if (dataUrl) {
          return { ...asset, src: dataUrl };
        }
      }
      missingLinks.push(asset.linkedPath || asset.name);
      return asset;
    })
  );

  return {
    document: {
      ...doc,
      settings: {
        ...fallbackSettings,
        ...doc.settings,
        watermark: {
          ...fallbackSettings.watermark,
          ...(doc.settings?.watermark || {}),
        },
      },
      assets: resolvedAssets,
    },
    saveMode: parsed.saveMode || 'embedded',
    missingLinks,
  };
}
