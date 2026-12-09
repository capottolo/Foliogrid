declare module 'utif' {
  export function encodeImage(
    rgba: Uint8Array | Uint8ClampedArray,
    w: number,
    h: number,
    metadata?: Record<string, unknown>
  ): ArrayBuffer;
  export function encode(ifds: Array<Record<string, unknown>>): ArrayBuffer;
  export function decode(buff: ArrayBuffer): Array<Record<string, unknown>>;
  export function decodeImage(buff: ArrayBuffer, ifd: Record<string, unknown>): void;
  export function toRGBA8(ifd: Record<string, unknown>): Uint8Array;
}

declare const __APP_VERSION__: string;
declare const __GITHUB_REPO__: string;

type GlobalAppUpdateStatusEvent = import('./tessera').AppUpdateStatusEvent;

interface ElectronAPI {
  isElectron: boolean;
  platform: string;
  store: {
    getDefaults: () => Promise<unknown>;
    setDefaults: (defaults: unknown) => Promise<boolean>;
  };
  updater?: {
    getInfo: () => Promise<{ version: string; isPackaged: boolean; releasesUrl: string }>;
    checkForUpdates: () => Promise<Partial<GlobalAppUpdateStatusEvent> & { ok?: boolean }>;
    downloadUpdate: () => Promise<{ ok: boolean; message?: string }>;
    quitAndInstall: () => Promise<boolean>;
    onStatus: (callback: (payload: GlobalAppUpdateStatusEvent) => void) => () => void;
  };
  openExternal?: (url: string) => Promise<boolean>;
  saveProject: (payload: { suggestedName: string; jsonContent: string }) => Promise<{ canceled: boolean; filePath?: string }>;
  openProject: () => Promise<{ canceled: boolean; filePath?: string; content?: string }>;
  saveExport: (payload: {
    suggestedName: string;
    base64Data: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  readLinkedFile: (filePath: string) => Promise<string | null>;
}

interface LocalFontData {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
}

interface Window {
  electronAPI?: ElectronAPI;
  queryLocalFonts?: () => Promise<LocalFontData[]>;
}
