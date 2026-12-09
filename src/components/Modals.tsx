import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileArchive,
  Layers,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppDefaults,
  AppUpdateStatusEvent,
  BackgroundType,
  CustomUnit,
  DpiOption,
  ExportFormat,
  Orientation,
  PaperFormat,
  ProjectDocument,
  ProjectSaveMode,
  ThemeMode,
} from '../types/tessera';
import { convertUnitValue, getPaperDimensionsMm, getSheetPixelDimensions } from '../engine/paperMetrics';
import { formatTransferBytes, normalizeReleaseNotesText } from '../engine/updaterHelpers';

/* ==================== SHORTCUTS & DEFAULTS MODAL ==================== */
interface ShortcutsModalProps {
  open: boolean;
  defaults: AppDefaults;
  onSaveDefaults: (next: AppDefaults) => void;
  onClose: () => void;
}

const KEYBOARD_SHORTCUTS: Array<{ keys: string; action: string }> = [
  { keys: 'Ctrl / Cmd + Z', action: 'Undo last change' },
  { keys: 'Ctrl / Cmd + Y', action: 'Redo change' },
  { keys: 'Ctrl / Cmd + S', action: 'Save .foliogrid project' },
  { keys: 'Ctrl / Cmd + O', action: 'Import photos' },
  { keys: 'Ctrl / Cmd + E', action: 'Export collage' },
  { keys: 'R', action: 'Randomize layout (preserves locked tiles)' },
  { keys: 'Shift + R', action: 'Replace photo in selected tile' },
  { keys: 'L', action: 'Lock / unlock selected tile position' },
  { keys: 'P', action: 'Lock / unlock selected tile aspect ratio' },
  { keys: 'T', action: 'Activate Text tool & add text layer' },
  { keys: 'F', action: 'Toggle Fit / Fill on selected tile' },
  { keys: 'C', action: 'Center image inside selected tile' },
  { keys: 'H / V', action: 'Flip selected tile horizontally / vertically' },
  { keys: 'Space + Drag', action: 'Pan sheet workspace' },
  { keys: 'Delete / Backspace', action: 'Remove selected tile or text box' },
];

export const ShortcutsDefaultsModal: React.FC<ShortcutsModalProps> = ({
  open,
  defaults,
  onSaveDefaults,
  onClose,
}) => {
  const [draft, setDraft] = useState<AppDefaults>(defaults);

  useEffect(() => {
    if (open) {
      setDraft(defaults);
    }
  }, [open, defaults]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 id="shortcuts-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Shortcuts &amp; Startup Defaults
          </h2>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto studio-scroll grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Startup Defaults Form */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Startup Defaults
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="def-format" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Paper Format
                </label>
                <select
                  id="def-format"
                  value={draft.paperFormat}
                  onChange={(e) => setDraft({ ...draft, paperFormat: e.target.value as PaperFormat })}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  {(['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'Custom'] as PaperFormat[]).map((f) => (
                    <option key={f} value={f}>
                      {f === 'Custom' ? 'Custom Size' : f}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="def-orientation" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Orientation
                </label>
                <select
                  id="def-orientation"
                  value={draft.orientation}
                  onChange={(e) => setDraft({ ...draft, orientation: e.target.value as Orientation })}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            </div>

            {draft.paperFormat === 'Custom' && (
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label htmlFor="def-cw" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Width
                  </label>
                  <input
                    id="def-cw"
                    type="number"
                    min={1}
                    step="any"
                    value={draft.customSize?.width ?? 210}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        customSize: {
                          ...(draft.customSize || { width: 210, height: 297, unit: 'mm' }),
                          width: Math.max(1, Number(e.target.value) || 1),
                        },
                      })
                    }
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="def-ch" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Height
                  </label>
                  <input
                    id="def-ch"
                    type="number"
                    min={1}
                    step="any"
                    value={draft.customSize?.height ?? 297}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        customSize: {
                          ...(draft.customSize || { width: 210, height: 297, unit: 'mm' }),
                          height: Math.max(1, Number(e.target.value) || 1),
                        },
                      })
                    }
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="def-cu" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Unit
                  </label>
                  <select
                    id="def-cu"
                    value={draft.customSize?.unit ?? 'mm'}
                    onChange={(e) => {
                      const nextUnit = e.target.value as CustomUnit;
                      const cur = draft.customSize || { width: 210, height: 297, unit: 'mm' as CustomUnit };
                      setDraft({
                        ...draft,
                        customSize: {
                          width: convertUnitValue(cur.width, cur.unit, nextUnit, draft.dpi),
                          height: convertUnitValue(cur.height, cur.unit, nextUnit, draft.dpi),
                          unit: nextUnit,
                        },
                      });
                    }}
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {(['px', 'mm', 'cm', 'm', 'in'] as CustomUnit[]).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="def-dpi" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Default DPI
                </label>
                <select
                  id="def-dpi"
                  value={draft.dpi}
                  onChange={(e) => setDraft({ ...draft, dpi: Number(e.target.value) as DpiOption })}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value={72}>72 DPI</option>
                  <option value={120}>120 DPI</option>
                  <option value={300}>300 DPI</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="def-bg" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Background Type
                </label>
                <select
                  id="def-bg"
                  value={draft.backgroundType}
                  onChange={(e) =>
                    setDraft({ ...draft, backgroundType: e.target.value as BackgroundType })
                  }
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="solid">Solid</option>
                  <option value="gradient">Gradient</option>
                  <option value="transparent">Transparent</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label htmlFor="def-spacing" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Spacing (px)
                </label>
                <input
                  id="def-spacing"
                  type="number"
                  min={0}
                  max={100}
                  value={draft.tileSpacing}
                  onChange={(e) => setDraft({ ...draft, tileSpacing: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="def-mv" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  V Margin (px)
                </label>
                <input
                  id="def-mv"
                  type="number"
                  min={0}
                  max={100}
                  value={draft.marginVertical}
                  onChange={(e) => setDraft({ ...draft, marginVertical: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="def-mh" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  H Margin (px)
                </label>
                <input
                  id="def-mh"
                  type="number"
                  min={0}
                  max={100}
                  value={draft.marginHorizontal}
                  onChange={(e) => setDraft({ ...draft, marginHorizontal: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="def-theme" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Theme
              </label>
              <select
                id="def-theme"
                value={draft.theme}
                onChange={(e) => setDraft({ ...draft, theme: e.target.value as ThemeMode })}
                className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="light">Light Mode</option>
                <option value="dark">Dark Mode</option>
              </select>
            </div>
          </div>

          {/* Active Keyboard Shortcuts */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Keyboard Shortcuts
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {KEYBOARD_SHORTCUTS.map((sc) => (
                <div key={sc.keys} className="px-3 py-2 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-600 dark:text-slate-300">{sc.action}</span>
                  <kbd className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono-tabular text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {sc.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/70 dark:bg-slate-950/50">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveDefaults(draft);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Save Defaults</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== SAVE PROJECT MODAL (.foliogrid) ==================== */
interface SaveProjectModalProps {
  open: boolean;
  projectName: string;
  onSave: (mode: ProjectSaveMode) => Promise<void>;
  onClose: () => void;
}

export const SaveProjectModal: React.FC<SaveProjectModalProps> = ({
  open,
  projectName,
  onSave,
  onClose,
}) => {
  const [mode, setMode] = useState<ProjectSaveMode>('embedded');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 id="save-project-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Save Project (.foliogrid)
          </h2>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Choose how image assets in <strong>{projectName}</strong> should be stored inside the <code className="font-mono-tabular">.foliogrid</code> file:
          </p>

          <button
            type="button"
            onClick={() => setMode('embedded')}
            className={`w-full p-3 rounded-lg border text-left transition-colors ${
              mode === 'embedded'
                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Embedded (Portable)
              </span>
              <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                Recommended
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Embeds all image data inside the project file for seamless portability across Desktop, Web, and Mobile.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setMode('linked')}
            className={`w-full p-3 rounded-lg border text-left transition-colors ${
              mode === 'linked'
                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Linked (Lightweight)
            </span>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Saves only file paths and references for compact desktop project files.
            </p>
          </button>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 bg-slate-50/70 dark:bg-slate-950/50">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave(mode);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{busy ? 'Saving...' : 'Save .foliogrid'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== DISTRIBUTE ACROSS PAGES MODAL ==================== */
interface DistributeModalProps {
  open: boolean;
  totalPhotos: number;
  onDistribute: (maxPerPage: number) => void;
  onClose: () => void;
}

export const DistributePagesModal: React.FC<DistributeModalProps> = ({
  open,
  totalPhotos,
  onDistribute,
  onClose,
}) => {
  const [maxPerPage, setMaxPerPage] = useState(4);

  if (!open) return null;
  const pageCount = Math.max(1, Math.ceil(totalPhotos / Math.max(1, maxPerPage)));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="distribute-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 id="distribute-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Distribute Across Pages
          </h2>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Automatically generate pages and distribute all <strong>{totalPhotos}</strong> imported photos.
          </p>

          <div className="space-y-2">
            <label htmlFor="max-per-page-input" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Maximum Photos per Page
            </label>
            <div className="flex items-center gap-2">
              {[2, 4, 6, 9].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMaxPerPage(preset)}
                  className={`flex-1 py-1.5 rounded-md border text-xs font-semibold font-mono-tabular ${
                    maxPerPage === preset
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
              <input
                id="max-per-page-input"
                type="number"
                min={1}
                max={36}
                value={maxPerPage}
                onChange={(e) => setMaxPerPage(Math.max(1, Number(e.target.value)))}
                className="w-16 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-700 dark:text-slate-300">
            Result: <strong>{pageCount}</strong> {pageCount === 1 ? 'page' : 'pages'} will be generated using the active mosaic layout.
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 bg-slate-50/70 dark:bg-slate-950/50">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onDistribute(maxPerPage);
              onClose();
            }}
            className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            Distribute
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== EXPORT MODAL (.JPG / .PNG / .PDF / .TIF) ==================== */
interface ExportModalProps {
  open: boolean;
  document: ProjectDocument;
  onExport: (format: ExportFormat, onProgress: (pct: number, msg: string) => void) => Promise<void>;
  onClose: () => void;
}

const EXPORT_FORMATS: Array<{
  format: ExportFormat;
  title: string;
  desc: string;
}> = [
  { format: 'jpg', title: 'JPEG (.jpg)', desc: 'High-quality print & web raster per page' },
  { format: 'png', title: 'PNG (.png)', desc: 'Lossless raster preserving transparency' },
  { format: 'pdf', title: 'PDF (.pdf)', desc: 'Single multi-page physical ISO PDF with vector crop marks' },
  { format: 'tif', title: 'TIFF (.tif)', desc: 'Multi-layer TIFF keeping background, tiles, text & watermark separate' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  document,
  onExport,
  onClose,
}) => {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('pdf');
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const { settings, pages } = document;
  const dimsMm = getPaperDimensionsMm(
    settings.paperFormat,
    settings.orientation,
    settings.customSize,
    settings.dpi
  );
  const pxDims = getSheetPixelDimensions(
    settings.paperFormat,
    settings.orientation,
    settings.dpi,
    settings.bleedMm,
    settings.customSize
  );

  const handleRunExport = async () => {
    setExporting(true);
    setErrorMsg(null);
    setProgress(5);
    setStatusMsg('Preparing export...');
    try {
      await onExport(selectedFormat, (pct, msg) => {
        setProgress(pct);
        setStatusMsg(msg);
      });
      setTimeout(() => {
        setExporting(false);
        onClose();
      }, 350);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
      setExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 id="export-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Export Collage
          </h2>
          <button
            type="button"
            aria-label="Close modal"
            disabled={exporting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Output Specifications Summary */}
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
            <div>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {settings.paperFormat} {settings.orientation}
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono-tabular">{dimsMm.widthMm}×{dimsMm.heightMm}mm</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono-tabular">{settings.dpi} DPI</span>
            </div>
            <div className="font-mono-tabular text-[11px]">
              {pxDims.totalWidthPx}×{pxDims.totalHeightPx}px · {pages.length} {pages.length === 1 ? 'page' : 'pages'}
            </div>
          </div>

          {/* Format Selection */}
          <div className="grid grid-cols-2 gap-2.5">
            {EXPORT_FORMATS.map((item) => {
              const active = selectedFormat === item.format;
              return (
                <button
                  key={item.format}
                  type="button"
                  disabled={exporting}
                  onClick={() => setSelectedFormat(item.format)}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.format === 'tif' ? (
                      <Layers className="w-3.5 h-3.5 text-blue-600" />
                    ) : (
                      <FileArchive className="w-3.5 h-3.5 text-blue-600" />
                    )}
                    <span>{item.title}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {item.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {exporting && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                <span>{statusMsg}</span>
                <span className="font-mono-tabular">{progress}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 bg-slate-50/70 dark:bg-slate-950/50">
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleRunExport}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Exporting...' : `Export ${selectedFormat.toUpperCase()}`}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== CHECK FOR UPDATES MODAL ==================== */
interface CheckUpdatesModalProps {
  open: boolean;
  status: AppUpdateStatusEvent;
  isElectron: boolean;
  onCheckNow: () => void;
  onDownloadAndInstall: () => void;
  onRestartAndInstall: () => void;
  onOpenReleases: (url: string) => void;
  onClose: () => void;
}

export const CheckUpdatesModal: React.FC<CheckUpdatesModalProps> = ({
  open,
  status,
  isElectron,
  onCheckNow,
  onDownloadAndInstall,
  onRestartAndInstall,
  onOpenReleases,
  onClose,
}) => {
  if (!open) return null;

  const currentVersion = status.currentVersion || '1.0.0';
  const releasesUrl = status.releasesUrl || 'https://github.com';
  const notesText = normalizeReleaseNotesText(status.releaseNotes);
  const percent = Math.max(0, Math.min(100, Math.round(status.percent ?? 0)));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="updates-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 id="updates-modal-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
              Software Updates
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current version: <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">v{currentVersion}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Updates"
            className="w-8 h-8 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {status.status === 'checking' && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 flex items-center gap-3">
              <RefreshCw className="w-5 h-5 text-blue-600 animate-spin shrink-0" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Checking GitHub Releases...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Looking for newer builds compatible with your system.
                </p>
              </div>
            </div>
          )}

          {(status.status === 'idle' || status.status === 'up-to-date') && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  You&apos;re up to date (v{currentVersion})
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {status.message || 'No newer version is currently published on GitHub Releases.'}
                </p>
              </div>
            </div>
          )}

          {status.status === 'available' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-4 flex items-start gap-3">
                <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Update Available: v{status.version || 'New Release'}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {status.releaseName && status.releaseName !== `v${status.version}`
                      ? `${status.releaseName} is ready to install.`
                      : 'A newer desktop release is available on GitHub Releases.'}
                  </p>
                </div>
              </div>

              {notesText && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Release Notes
                  </p>
                  <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {notesText}
                  </div>
                </div>
              )}

              {!isElectron && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Automatic in-app installation is available inside the packaged desktop app. Use the GitHub Releases link below to download installers directly.
                </p>
              )}
            </div>
          )}

          {status.status === 'downloading' && (
            <div className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-100">
                <span>Downloading v{status.version || 'update'}...</span>
                <span className="font-mono-tabular">{percent}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${percent}%` }}
                />
              </div>
              {typeof status.total === 'number' && status.total > 0 && (
                <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                  {formatTransferBytes(status.transferred || 0)} / {formatTransferBytes(status.total)}
                </p>
              )}
            </div>
          )}

          {status.status === 'downloaded' && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  v{status.version || 'Update'} Ready to Install
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  The installer has finished downloading. Restart FolioGrid now to apply the update.
                </p>
              </div>
            </div>
          )}

          {status.status === 'error' && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Unable to complete update check
                </p>
                <p className="text-xs text-red-700 dark:text-red-300 break-words leading-relaxed">
                  {status.message || 'Could not reach GitHub Releases. You can open the GitHub Releases page manually.'}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/50">
          <a
            href={releasesUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={
              isElectron
                ? (e) => {
                    e.preventDefault();
                    onOpenReleases(releasesUrl);
                  }
                : undefined
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open GitHub Releases</span>
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Close
            </button>

            {status.status === 'available' && isElectron && (
              <button
                type="button"
                onClick={onDownloadAndInstall}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download &amp; Install</span>
              </button>
            )}

            {status.status === 'downloaded' && isElectron && (
              <button
                type="button"
                onClick={onRestartAndInstall}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restart &amp; Install</span>
              </button>
            )}

            {(status.status === 'idle' || status.status === 'up-to-date' || status.status === 'error') && (
              <button
                type="button"
                onClick={onCheckNow}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Check Again</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

