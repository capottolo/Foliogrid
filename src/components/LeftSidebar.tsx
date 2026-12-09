import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Circle,
  Columns,
  Columns2,
  FileText,
  Frame,
  Grid2x2,
  Italic,
  LayoutGrid,
  Link,
  Link2,
  Link2Off,
  Lock,
  Maximize2,
  Plus,
  Ratio,
  RectangleHorizontal,
  RectangleVertical,
  Shuffle,
  SlidersHorizontal,
  Square,
  Stamp,
  Trash2,
  Type,
  Unlink,
  Unlock,
  Upload,
} from 'lucide-react';
import type {
  BackgroundType,
  BleedMm,
  CustomUnit,
  DpiOption,
  ImageAsset,
  LayoutMode,
  Orientation,
  PaperFormat,
  ProjectSettings,
  TextLayer,
  Tile,
  TileStyle,
  WatermarkPositionPreset,
} from '../types/tessera';
import {
  convertUnitValue,
  getPaperDimensionsMm,
  getSheetPixelDimensions,
} from '../engine/paperMetrics';
import { resolveTileStyle } from '../engine/layoutEngine';
import { useAvailableFonts } from '../hooks/useFonts';

export type SidebarTab = 'layout' | 'sheet' | 'text' | 'logo';

interface LeftSidebarProps {
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  activePageId: string;
  layoutMode: LayoutMode;
  onSelectLayout: (mode: LayoutMode) => void;
  onRandomizeLayout: () => void;
  settings: ProjectSettings;
  onUpdateSettings: (updater: (prev: ProjectSettings) => ProjectSettings) => void;
  tiles: Tile[];
  assets: ImageAsset[];
  selectedTiles: Tile[];
  editTileMode: boolean;
  onToggleEditTileMode: () => void;
  onToggleLockPositionSelected: () => void;
  onToggleLockAspectSelected: () => void;
  onUpdateGlobalTileStyle: (patch: Partial<TileStyle>) => void;
  onApplyTileStyleToSelected: (patch: Partial<TileStyle>) => void;
  onApplyTileStyleToAll: (style: TileStyle) => void;
  onApplyFitFillToAll: (fitMode: 'fill' | 'fit') => void;
  selectedTextLayer: TextLayer | null;
  linkTargetMode?: boolean;
  onToggleLinkTargetMode?: () => void;
  onAddTextLayer: () => void;
  onUpdateTextLayer: (id: string, patch: Partial<TextLayer>) => void;
  onCenterTextLayer: (id: string, axis: 'horizontal' | 'vertical') => void;
  onDeleteTextLayer: (id: string) => void;
  onImportPhotos: () => void;
  onSaveProject: () => void;
  onOpenProject: () => void;
  onOpenShortcuts: () => void;
}

const LAYOUT_ITEMS: Array<{
  mode: LayoutMode;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  { mode: 'all-square', label: 'All Square', desc: 'Uniform 1:1 grid', icon: <Square className="w-4 h-4" /> },
  { mode: 'all-circle', label: 'All Circle', desc: '1:1 circular masks', icon: <Circle className="w-4 h-4" /> },
  { mode: 'vertical-rect', label: 'Vertical Rect', desc: 'Full-height columns', icon: <RectangleVertical className="w-4 h-4" /> },
  { mode: 'horizontal-rect', label: 'Horizontal Rect', desc: 'Full-width rows', icon: <RectangleHorizontal className="w-4 h-4" /> },
  { mode: 'two-columns', label: 'Two Columns', desc: 'Balanced dual columns', icon: <Columns2 className="w-4 h-4" /> },
  { mode: 'center-frame', label: 'Center Frame', desc: 'Hero center & frame', icon: <Frame className="w-4 h-4" /> },
  { mode: 'adaptive-ratio', label: 'Adaptive Ratio', desc: 'Uncropped proportions', icon: <Columns className="w-4 h-4" /> },
  { mode: 'hierarchical-mosaic', label: 'Hierarchical Mosaic', desc: 'Asymmetric treemap', icon: <LayoutGrid className="w-4 h-4" /> },
];

const PAPER_FORMATS: PaperFormat[] = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'Custom'];
const CUSTOM_UNITS: CustomUnit[] = ['px', 'mm', 'cm', 'm', 'in'];
const DPI_OPTIONS: DpiOption[] = [72, 120, 300];
const BLEED_OPTIONS: BleedMm[] = [0, 3, 5];

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  activeTab,
  onTabChange,
  activePageId,
  layoutMode,
  onSelectLayout,
  onRandomizeLayout,
  settings,
  onUpdateSettings,
  tiles,
  assets,
  selectedTiles,
  editTileMode,
  onToggleEditTileMode,
  onToggleLockPositionSelected,
  onToggleLockAspectSelected,
  onUpdateGlobalTileStyle,
  onApplyTileStyleToSelected,
  onApplyTileStyleToAll,
  onApplyFitFillToAll,
  selectedTextLayer,
  linkTargetMode = false,
  onToggleLinkTargetMode,
  onAddTextLayer,
  onUpdateTextLayer,
  onCenterTextLayer,
  onDeleteTextLayer,
  onImportPhotos,
  onSaveProject,
  onOpenProject,
  onOpenShortcuts,
}) => {
  const { fonts, hasLocalFonts, canQueryLocalFonts, loadLocalFonts } = useAvailableFonts();
  const [applyToSelectedOnly, setApplyToSelectedOnly] = useState(false);
  const logoInputRef = React.useRef<HTMLInputElement>(null);

  const handleUploadWatermarkFile = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        onUpdateSettings((prev) => ({
          ...prev,
          watermark: {
            ...prev.watermark,
            enabled: true,
            imageSrc: dataUrl,
            imageName: file.name,
            naturalWidth: img.naturalWidth || 200,
            naturalHeight: img.naturalHeight || 200,
          },
        }));
      };
      img.onerror = () => {
        onUpdateSettings((prev) => ({
          ...prev,
          watermark: {
            ...prev.watermark,
            enabled: true,
            imageSrc: dataUrl,
            imageName: file.name,
            naturalWidth: 200,
            naturalHeight: 200,
          },
        }));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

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

  const activeStyle =
    applyToSelectedOnly && selectedTiles.length > 0
      ? resolveTileStyle(selectedTiles[0], settings.defaultTileStyle)
      : settings.defaultTileStyle;

  const styleControlsDisabled = applyToSelectedOnly && selectedTiles.length === 0;

  const updateActiveTileStyle = (patch: Partial<TileStyle>) => {
    if (applyToSelectedOnly) {
      if (selectedTiles.length === 0) return;
      onApplyTileStyleToSelected(patch);
      return;
    }
    onUpdateGlobalTileStyle(patch);
  };

  const anySelectedPosLocked = selectedTiles.some((t) => t.lockPosition);
  const anySelectedRatioLocked = selectedTiles.some((t) => t.lockAspectRatio);

  return (
    <aside
      aria-label="Studio Controls"
      className="w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden select-none"
    >
      {/* Clear Icon + Label Navigation Tabs */}
      <div className="grid grid-cols-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-1 gap-1 shrink-0">
        {(
          [
            { id: 'layout', label: 'Layout', icon: <Grid2x2 className="w-4 h-4" /> },
            { id: 'sheet', label: 'Sheet', icon: <FileText className="w-4 h-4" /> },
            { id: 'text', label: 'Text', icon: <Type className="w-4 h-4" /> },
            { id: 'logo', label: 'Logo', icon: <Stamp className="w-4 h-4" /> },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800/40'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Tool Content */}
      <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-5">
        {/* Mobile quick file actions */}
        <div className="flex md:hidden items-center gap-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onImportPhotos}
            className="flex-1 py-1.5 px-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            Import
          </button>
          <button
            type="button"
            onClick={onOpenProject}
            className="flex-1 py-1.5 px-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            Open
          </button>
          <button
            type="button"
            onClick={onSaveProject}
            className="flex-1 py-1.5 px-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            Save
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="py-1.5 px-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            Prefs
          </button>
        </div>

        {activeTab === 'layout' && (
          <>
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Mosaic Layouts
                </h2>
                <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                  {settings.paperFormat} · {settings.dpi} DPI
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {LAYOUT_ITEMS.map((item) => {
                  const isActive = layoutMode === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() => onSelectLayout(item.mode)}
                      className={`flex flex-col items-start gap-1.5 p-2.5 rounded-lg border text-left transition-all ${
                        isActive
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start gap-1.5 min-w-0 w-full">
                        <span className="shrink-0 mt-0.5">{item.icon}</span>
                        <span className="text-xs font-semibold leading-tight break-words">{item.label}</span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                        {item.desc}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={onRandomizeLayout}
                title="Randomize Layout (R)"
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Randomize Layout</span>
              </button>
            </section>

            {/* Tile Selection & Locks */}
            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Tile Controls
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedTiles.length > 0 ? `${selectedTiles.length} selected` : 'No tile selected'}
                </span>
              </div>

              <button
                type="button"
                onClick={onToggleEditTileMode}
                aria-pressed={editTileMode}
                className={`w-full inline-flex items-center justify-between py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                  editTileMode
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Edit Tile Mode</span>
                </span>
                <span className="text-[11px] opacity-85">{editTileMode ? 'Active' : 'Off'}</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={selectedTiles.length === 0}
                  onClick={onToggleLockPositionSelected}
                  title="Lock Position (L)"
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none ${
                    anySelectedPosLocked
                      ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {anySelectedPosLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  <span>Lock Position</span>
                </button>

                <button
                  type="button"
                  disabled={selectedTiles.length === 0}
                  onClick={onToggleLockAspectSelected}
                  title="Lock Aspect Ratio (P)"
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none ${
                    anySelectedRatioLocked
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Ratio className="w-3.5 h-3.5" />
                  <span>Lock Ratio</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onApplyFitFillToAll('fill')}
                  className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Fill All Tiles</span>
                </button>
                <button
                  type="button"
                  onClick={() => onApplyFitFillToAll('fit')}
                  className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Square className="w-3 h-3" />
                  <span>Fit All Tiles</span>
                </button>
              </div>
            </section>

            {/* Margins & Spacing */}
            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Margins &amp; Spacing
              </h2>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                  <span>Tile Spacing</span>
                  <span className="font-mono-tabular">{settings.margins.tileSpacing} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={settings.margins.tileSpacing}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      margins: { ...prev.margins, tileSpacing: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </div>

              <div className="flex items-center gap-2">
                <div className="flex-1 space-y-2">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                      <span>Vertical Margin</span>
                      <span className="font-mono-tabular">{settings.margins.vertical} px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.margins.vertical}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onUpdateSettings((prev) => ({
                          ...prev,
                          margins: {
                            ...prev.margins,
                            vertical: val,
                            horizontal: prev.margins.locked ? val : prev.margins.horizontal,
                          },
                        }));
                      }}
                      className="w-full accent-blue-600"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                      <span>Horizontal Margin</span>
                      <span className="font-mono-tabular">{settings.margins.horizontal} px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.margins.horizontal}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onUpdateSettings((prev) => ({
                          ...prev,
                          margins: {
                            ...prev.margins,
                            horizontal: val,
                            vertical: prev.margins.locked ? val : prev.margins.vertical,
                          },
                        }));
                      }}
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      margins: {
                        ...prev.margins,
                        locked: !prev.margins.locked,
                        horizontal: !prev.margins.locked ? prev.margins.vertical : prev.margins.horizontal,
                      },
                    }))
                  }
                  aria-label="Lock Margin Proportions"
                  title="Lock Margin Proportions"
                  className={`p-2 rounded-lg border transition-colors ${
                    settings.margins.locked
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  {settings.margins.locked ? <Link2 className="w-4 h-4" /> : <Link2Off className="w-4 h-4" />}
                </button>
              </div>
            </section>

            {/* Tile Styling */}
            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Tile Appearance
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {applyToSelectedOnly
                    ? selectedTiles.length > 0
                      ? `${selectedTiles.length} tile${selectedTiles.length > 1 ? 's' : ''}`
                      : 'Select tile'
                    : 'All tiles'}
                </span>
              </div>

              <label className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Apply to selected tiles
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={applyToSelectedOnly}
                  checked={applyToSelectedOnly}
                  onChange={(e) => setApplyToSelectedOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </label>

              {styleControlsDisabled && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Select one or more tiles on the sheet to customize their style individually.
                </p>
              )}

              <div className={`space-y-3 ${styleControlsDisabled ? 'opacity-50 pointer-events-none' : ''}`}>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Corner Radius</span>
                    <span className="font-mono-tabular">{activeStyle.cornerRadius} px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Corner Radius"
                    min={0}
                    max={100}
                    disabled={styleControlsDisabled}
                    value={activeStyle.cornerRadius}
                    onChange={(e) => updateActiveTileStyle({ cornerRadius: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Border Width</span>
                    <span className="font-mono-tabular">{activeStyle.borderWidth} px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Border Width"
                    min={0}
                    max={16}
                    disabled={styleControlsDisabled}
                    value={activeStyle.borderWidth}
                    onChange={(e) => updateActiveTileStyle({ borderWidth: Number(e.target.value) })}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <label htmlFor="tile-border-color" className="text-xs text-slate-600 dark:text-slate-300">
                    Border Color
                  </label>
                  <input
                    id="tile-border-color"
                    type="color"
                    disabled={styleControlsDisabled}
                    value={activeStyle.borderColor}
                    onChange={(e) => updateActiveTileStyle({ borderColor: e.target.value })}
                    className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                  />
                </div>

                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-xs text-slate-700 dark:text-slate-200">Drop Shadow</span>
                  <input
                    type="checkbox"
                    aria-label="Drop Shadow"
                    disabled={styleControlsDisabled}
                    checked={activeStyle.shadow}
                    onChange={(e) => updateActiveTileStyle({ shadow: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                </label>
              </div>

              <button
                type="button"
                onClick={() => onApplyTileStyleToAll(activeStyle)}
                className="w-full py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Apply to All Tiles
              </button>
            </section>
          </>
        )}

        {activeTab === 'sheet' && (
          <>
            <section className="space-y-3">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Paper Format &amp; Orientation
              </h2>

              <div className="space-y-1">
                <label htmlFor="sheet-paper-format" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Page Format
                </label>
                <select
                  id="sheet-paper-format"
                  value={settings.paperFormat}
                  onChange={(e) => {
                    const fmt = e.target.value as PaperFormat;
                    onUpdateSettings((prev) => {
                      if (fmt === 'Custom' && prev.paperFormat !== 'Custom') {
                        const curMm = getPaperDimensionsMm(
                          prev.paperFormat,
                          prev.orientation,
                          prev.customSize,
                          prev.dpi
                        );
                        return {
                          ...prev,
                          paperFormat: fmt,
                          customSize: {
                            width: Math.round(convertUnitValue(curMm.widthMm, 'mm', prev.customSize.unit, prev.dpi) * 100) / 100,
                            height: Math.round(convertUnitValue(curMm.heightMm, 'mm', prev.customSize.unit, prev.dpi) * 100) / 100,
                            unit: prev.customSize.unit,
                          },
                        };
                      }
                      return { ...prev, paperFormat: fmt };
                    });
                  }}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  {PAPER_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt === 'Custom' ? 'Custom Size' : fmt}
                    </option>
                  ))}
                </select>
              </div>

              {settings.paperFormat === 'Custom' && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="space-y-1">
                      <label htmlFor="custom-width-input" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Width
                      </label>
                      <input
                        id="custom-width-input"
                        type="number"
                        min={1}
                        step="any"
                        value={settings.customSize.width}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          onUpdateSettings((prev) => ({
                            ...prev,
                            customSize: { ...prev.customSize, width: val },
                          }));
                        }}
                        className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="custom-height-input" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Height
                      </label>
                      <input
                        id="custom-height-input"
                        type="number"
                        min={1}
                        step="any"
                        value={settings.customSize.height}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          onUpdateSettings((prev) => ({
                            ...prev,
                            customSize: { ...prev.customSize, height: val },
                          }));
                        }}
                        className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="custom-unit-select" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Unit
                      </label>
                      <select
                        id="custom-unit-select"
                        value={settings.customSize.unit}
                        onChange={(e) => {
                          const nextUnit = e.target.value as CustomUnit;
                          onUpdateSettings((prev) => ({
                            ...prev,
                            customSize: {
                              width: convertUnitValue(prev.customSize.width, prev.customSize.unit, nextUnit, prev.dpi),
                              height: convertUnitValue(prev.customSize.height, prev.customSize.unit, nextUnit, prev.dpi),
                              unit: nextUnit,
                            },
                          }));
                        }}
                        className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                      >
                        {CUSTOM_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
                {(['portrait', 'landscape'] as Orientation[]).map((ori) => (
                  <button
                    key={ori}
                    type="button"
                    onClick={() =>
                      onUpdateSettings((prev) => {
                        if (prev.paperFormat === 'Custom') {
                          const { width, height } = prev.customSize;
                          const shouldSwap =
                            (ori === 'portrait' && width > height) ||
                            (ori === 'landscape' && height > width);
                          return {
                            ...prev,
                            orientation: ori,
                            customSize: shouldSwap
                              ? { ...prev.customSize, width: height, height: width }
                              : prev.customSize,
                          };
                        }
                        return { ...prev, orientation: ori };
                      })
                    }
                    className={`py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                      settings.orientation === ori
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {ori}
                  </button>
                ))}
              </div>
            </section>

            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Resolution (DPI)
                </h2>
                <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                  {pxDims.trimWidthPx} × {pxDims.trimHeightPx} px
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {DPI_OPTIONS.map((dpi) => (
                  <button
                    key={dpi}
                    type="button"
                    onClick={() => onUpdateSettings((prev) => ({ ...prev, dpi }))}
                    className={`py-2 rounded-md text-xs font-semibold border font-mono-tabular transition-colors ${
                      settings.dpi === dpi
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {dpi} DPI
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                Physical: {dimsMm.widthMm} × {dimsMm.heightMm} mm
                {settings.bleedMm > 0 ? ` (+${settings.bleedMm}mm bleed)` : ''}
              </p>
            </section>

            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Print &amp; Typography Marks
              </h2>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Bleed Allowance
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {BLEED_OPTIONS.map((bleed) => (
                    <button
                      key={bleed}
                      type="button"
                      onClick={() => onUpdateSettings((prev) => ({ ...prev, bleedMm: bleed }))}
                      className={`py-1.5 rounded-md text-xs font-medium border transition-colors ${
                        settings.bleedMm === bleed
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {bleed === 0 ? 'None' : `${bleed} mm`}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between py-1 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Include Crop Marks
                </span>
                <input
                  type="checkbox"
                  checked={settings.cropMarks}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, cropMarks: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </label>
            </section>
            {/* Sheet Background */}
            <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Sheet Background
              </h2>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
                {(['solid', 'gradient', 'transparent'] as BackgroundType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        background: { ...prev.background, type },
                      }))
                    }
                    className={`py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                      settings.background.type === type
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {type}
                  </button>
                ))}
              </div>

              {settings.background.type === 'solid' && (
                <div className="flex items-center justify-between">
                  <label htmlFor="bg-solid-color" className="text-xs text-slate-600 dark:text-slate-300">
                    Background Color
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono-tabular text-slate-500">
                      {settings.background.solidColor}
                    </span>
                    <input
                      id="bg-solid-color"
                      type="color"
                      value={settings.background.solidColor}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          background: { ...prev.background, solidColor: e.target.value },
                        }))
                      }
                      className="w-8 h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent"
                    />
                  </div>
                </div>
              )}

              {settings.background.type === 'gradient' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['linear', 'radial'] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            background: { ...prev.background, gradientKind: kind },
                          }))
                        }
                        className={`py-1.5 rounded-md text-xs font-medium capitalize border ${
                          settings.background.gradientKind === kind
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {kind}
                      </button>
                    ))}
                  </div>

                  {settings.background.gradientKind === 'linear' && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                        <span>Gradient Angle</span>
                        <span className="font-mono-tabular">{settings.background.gradientAngle}°</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        value={settings.background.gradientAngle}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            background: {
                              ...prev.background,
                              gradientAngle: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Color Stops
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            background: {
                              ...prev.background,
                              gradientStops: [...prev.background.gradientStops, '#94a3b8'],
                            },
                          }))
                        }
                        className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        + Add Stop
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {settings.background.gradientStops.map((stop, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <input
                            type="color"
                            value={stop}
                            aria-label={`Gradient stop ${idx + 1}`}
                            onChange={(e) => {
                              const nextStops = [...settings.background.gradientStops];
                              nextStops[idx] = e.target.value;
                              onUpdateSettings((prev) => ({
                                ...prev,
                                background: { ...prev.background, gradientStops: nextStops },
                              }));
                            }}
                            className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                          />
                          {settings.background.gradientStops.length > 2 && (
                            <button
                              type="button"
                              aria-label={`Remove stop ${idx + 1}`}
                              onClick={() => {
                                const nextStops = settings.background.gradientStops.filter((_, i) => i !== idx);
                                onUpdateSettings((prev) => ({
                                  ...prev,
                                  background: { ...prev.background, gradientStops: nextStops },
                                }));
                              }}
                              className="text-slate-400 hover:text-red-500 text-xs px-1"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {settings.background.type === 'transparent' && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Alpha transparency preserved for PNG and multi-layer TIFF exports.
                </p>
              )}
            </section>
          </>
        )}

        {activeTab === 'text' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Text &amp; Layers
              </h2>
              <button
                type="button"
                onClick={onAddTextLayer}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Text</span>
              </button>
            </div>

            {!selectedTextLayer ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click <strong>Add Text</strong> to place a typography overlay, or double-click any text box on the sheet to edit.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Text Content
                  </label>
                  <textarea
                    rows={2}
                    value={selectedTextLayer.text}
                    onChange={(e) => onUpdateTextLayer(selectedTextLayer.id, { text: e.target.value })}
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="text-font-select" className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Font Family
                    </label>
                    {canQueryLocalFonts && !hasLocalFonts && (
                      <button
                        type="button"
                        onClick={loadLocalFonts}
                        className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Load Local Fonts
                      </button>
                    )}
                  </div>
                  <select
                    id="text-font-select"
                    value={selectedTextLayer.fontFamily}
                    onChange={(e) =>
                      onUpdateTextLayer(selectedTextLayer.id, { fontFamily: e.target.value })
                    }
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {fonts.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Size ({selectedTextLayer.fontSize}pt)
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={120}
                      value={selectedTextLayer.fontSize}
                      onChange={(e) =>
                        onUpdateTextLayer(selectedTextLayer.id, { fontSize: Number(e.target.value) })
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Text Color
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={selectedTextLayer.color}
                        onChange={(e) =>
                          onUpdateTextLayer(selectedTextLayer.id, { color: e.target.value })
                        }
                        className="w-8 h-7 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                      />
                      <span className="text-[11px] font-mono-tabular text-slate-500">
                        {selectedTextLayer.color}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Formatting & Alignment */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Bold"
                    onClick={() =>
                      onUpdateTextLayer(selectedTextLayer.id, { bold: !selectedTextLayer.bold })
                    }
                    className={`p-2 rounded-md border ${
                      selectedTextLayer.bold
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-600'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Italic"
                    onClick={() =>
                      onUpdateTextLayer(selectedTextLayer.id, { italic: !selectedTextLayer.italic })
                    }
                    className={`p-2 rounded-md border ${
                      selectedTextLayer.italic
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-600'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>

                  <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

                  {(
                    [
                      { align: 'left', icon: <AlignLeft className="w-3.5 h-3.5" /> },
                      { align: 'center', icon: <AlignCenter className="w-3.5 h-3.5" /> },
                      { align: 'right', icon: <AlignRight className="w-3.5 h-3.5" /> },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.align}
                      type="button"
                      aria-label={`Align ${item.align}`}
                      onClick={() =>
                        onUpdateTextLayer(selectedTextLayer.id, { align: item.align })
                      }
                      className={`p-2 rounded-md border ${
                        selectedTextLayer.align === item.align
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-600'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {item.icon}
                    </button>
                  ))}
                </div>

                {/* Sheet Centering */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onCenterTextLayer(selectedTextLayer.id, 'horizontal')}
                    className="py-1.5 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Center Horizontally
                  </button>
                  <button
                    type="button"
                    onClick={() => onCenterTextLayer(selectedTextLayer.id, 'vertical')}
                    className="py-1.5 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Center Vertically
                  </button>
                </div>

                {/* Vertical Orientation Toggle */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-xs text-slate-700 dark:text-slate-200">Vertical Text</span>
                    <input
                      type="checkbox"
                      aria-label="Vertical Text"
                      checked={Boolean(selectedTextLayer.vertical)}
                      onChange={(e) => {
                        const nextVertical = e.target.checked;
                        const sheetDims = getPaperDimensionsMm(
                          settings.paperFormat,
                          settings.orientation,
                          settings.customSize,
                          settings.dpi
                        );
                        const physW = selectedTextLayer.w * sheetDims.widthMm;
                        const physH = selectedTextLayer.h * sheetDims.heightMm;
                        const nextW = Math.max(0.06, Math.min(0.9, physH / Math.max(1, sheetDims.widthMm)));
                        const nextH = Math.max(0.06, Math.min(0.9, physW / Math.max(1, sheetDims.heightMm)));
                        const cx = selectedTextLayer.x + selectedTextLayer.w / 2;
                        const cy = selectedTextLayer.y + selectedTextLayer.h / 2;
                        onUpdateTextLayer(selectedTextLayer.id, {
                          vertical: nextVertical,
                          w: nextW,
                          h: nextH,
                          x: Math.max(0, Math.min(1 - nextW, cx - nextW / 2)),
                          y: Math.max(0, Math.min(1 - nextH, cy - nextH / 2)),
                        });
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                  </label>
                </div>

                {/* Optional Label Background & Opacity */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-xs text-slate-700 dark:text-slate-200">Label Background</span>
                    <input
                      type="checkbox"
                      checked={selectedTextLayer.hasBackground}
                      onChange={(e) =>
                        onUpdateTextLayer(selectedTextLayer.id, {
                          hasBackground: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                  </label>
                  {selectedTextLayer.hasBackground && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-slate-500">Badge Fill</span>
                        <input
                          type="color"
                          aria-label="Badge Fill Color"
                          value={selectedTextLayer.backgroundColor}
                          onChange={(e) =>
                            onUpdateTextLayer(selectedTextLayer.id, {
                              backgroundColor: e.target.value,
                            })
                          }
                          className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Background Opacity</span>
                          <span className="font-mono-tabular">
                            {selectedTextLayer.backgroundOpacity ?? 100}%
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Background Opacity"
                          min={0}
                          max={100}
                          value={selectedTextLayer.backgroundOpacity ?? 100}
                          onChange={(e) =>
                            onUpdateTextLayer(selectedTextLayer.id, {
                              backgroundOpacity: Number(e.target.value),
                            })
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Background Corner Radius</span>
                          <span className="font-mono-tabular">
                            {selectedTextLayer.borderRadius ?? 0} px
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Background Corner Radius"
                          min={0}
                          max={50}
                          value={selectedTextLayer.borderRadius ?? 0}
                          onChange={(e) =>
                            onUpdateTextLayer(selectedTextLayer.id, {
                              borderRadius: Number(e.target.value),
                            })
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Link Text Box to Image Tile */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="text-link-tile-select"
                      className="text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      Link to Tile
                    </label>
                    {selectedTextLayer.linkedTileId && (
                      <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                        Linked
                      </span>
                    )}
                  </div>

                  <select
                    id="text-link-tile-select"
                    aria-label="Link to Image Tile"
                    value={selectedTextLayer.linkedTileId || ''}
                    onChange={(e) =>
                      onUpdateTextLayer(selectedTextLayer.id, {
                        linkedTileId: e.target.value || null,
                      })
                    }
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Unlinked (Free Position)</option>
                    {tiles.map((t, idx) => {
                      const asset = t.imageId ? assets.find((a) => a.id === t.imageId) : undefined;
                      return (
                        <option key={t.id} value={t.id}>
                          {`Tile #${idx + 1}${asset ? ` — ${asset.name}` : ''}`}
                        </option>
                      );
                    })}
                  </select>

                  <div className="flex items-center gap-1.5">
                    {onToggleLinkTargetMode && (
                      <button
                        type="button"
                        onClick={onToggleLinkTargetMode}
                        disabled={tiles.length === 0}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors disabled:opacity-40 ${
                          linkTargetMode
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Link className="w-3 h-3" />
                        <span>{linkTargetMode ? 'Pick a Tile on Sheet...' : 'Link to Image'}</span>
                      </button>
                    )}

                    {selectedTextLayer.linkedTileId && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTextLayer(selectedTextLayer.id, { linkedTileId: null })
                        }
                        className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>Unlink</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Z-Index Ordering */}
                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTextLayer(selectedTextLayer.id, { zOrder: 'above-tiles' })
                    }
                    className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border text-[11px] font-medium ${
                      selectedTextLayer.zOrder === 'above-tiles'
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <ArrowUpToLine className="w-3 h-3" />
                    <span>Above Tiles</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTextLayer(selectedTextLayer.id, { zOrder: 'behind-tiles' })
                    }
                    className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border text-[11px] font-medium ${
                      selectedTextLayer.zOrder === 'behind-tiles'
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <ArrowDownToLine className="w-3 h-3" />
                    <span>Behind Tiles</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteTextLayer(selectedTextLayer.id)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Text Box</span>
                </button>
              </div>
            )}
          </section>
        )}

        {activeTab === 'logo' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Watermark / Logo
              </h2>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Show Watermark"
                  checked={settings.watermark.enabled}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      watermark: { ...prev.watermark, enabled: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Show Watermark
                </span>
              </label>
            </div>

            <input
              ref={logoInputRef}
              type="file"
              accept="image/*,.svg"
              aria-label="Upload Watermark Logo File"
              className="hidden"
              onChange={(e) => {
                handleUploadWatermarkFile(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{settings.watermark.imageSrc ? 'Replace Logo' : 'Upload Logo'}</span>
            </button>

            {settings.watermark.imageSrc ? (
              <div className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <div className="w-10 h-10 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={settings.watermark.imageSrc}
                    alt={settings.watermark.imageName || 'Watermark logo'}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {settings.watermark.imageName || 'Custom Logo'}
                  </p>
                  <p className="text-[11px] font-mono-tabular text-slate-500">
                    {settings.watermark.naturalWidth || 200}×{settings.watermark.naturalHeight || 200}px
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Remove logo"
                  title="Remove logo"
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      watermark: {
                        ...prev.watermark,
                        enabled: false,
                        imageSrc: null,
                        imageName: undefined,
                      },
                    }))
                  }
                  className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Upload a transparent PNG, JPG, or SVG logo to stamp across your pages and exports.
                </p>
              </div>
            )}

            {(settings.watermark.enabled || settings.watermark.imageSrc) && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Position
                    </span>
                    {settings.watermark.position === 'custom' && (
                      <span className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                        Custom (Dragged)
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'top-left', label: 'Top-Left' },
                        { id: 'center', label: 'Center' },
                        { id: 'top-right', label: 'Top-Right' },
                        { id: 'bottom-left', label: 'Bottom-Left' },
                        { id: 'bottom-right', label: 'Bottom-Right' },
                      ] as Array<{ id: WatermarkPositionPreset; label: string }>
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            watermark: { ...prev.watermark, position: pos.id },
                          }))
                        }
                        className={`py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors ${
                          settings.watermark.position === pos.id
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Or drag the watermark directly on the sheet.
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Scale (%)</span>
                    <span className="font-mono-tabular">{settings.watermark.scalePercent}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Watermark Scale"
                    min={5}
                    max={60}
                    value={settings.watermark.scalePercent}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        watermark: {
                          ...prev.watermark,
                          scalePercent: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Opacity (%)</span>
                    <span className="font-mono-tabular">{settings.watermark.opacityPercent}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Watermark Opacity"
                    min={5}
                    max={100}
                    value={settings.watermark.opacityPercent}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        watermark: {
                          ...prev.watermark,
                          opacityPercent: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>

                <label className="flex items-center justify-between py-1 cursor-pointer pt-1 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Apply to All Pages
                  </span>
                  <input
                    type="checkbox"
                    aria-label="Apply to All Pages"
                    checked={settings.watermark.applyToAllPages}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        watermark: {
                          ...prev.watermark,
                          applyToAllPages: e.target.checked,
                          pageId: e.target.checked ? undefined : activePageId,
                        },
                      }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                </label>
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
};
