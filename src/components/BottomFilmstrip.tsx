import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
  ImagePlus,
  LayoutTemplate,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ImageAsset, Page, ProjectSettings } from '../types/tessera';
import { checkTileResolution } from '../engine/paperMetrics';

interface BottomFilmstripProps {
  pages: Page[];
  activePageId: string;
  assets: ImageAsset[];
  settings: ProjectSettings;
  onSelectPage: (pageId: string) => void;
  onAddPage: () => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onReorderPages: (fromIndex: number, toIndex: number) => void;
  onOpenDistribute: () => void;
  onImportPhotos: () => void;
  onAssignAssetToActivePage: (assetId: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onRemoveMultipleAssets: (assetIds: string[]) => void;
  onClearAllAssets: () => void;
}

export const BottomFilmstrip: React.FC<BottomFilmstripProps> = ({
  pages,
  activePageId,
  assets,
  settings,
  onSelectPage,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onReorderPages,
  onOpenDistribute,
  onImportPhotos,
  onAssignAssetToActivePage,
  onRemoveAsset,
  onRemoveMultipleAssets,
  onClearAllAssets,
}) => {
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [dragPageIdx, setDragPageIdx] = useState<number | null>(null);
  const [dropInsertIdx, setDropInsertIdx] = useState<number | null>(null);
  const lastClickedIndexRef = useRef<number | null>(null);

  useEffect(() => {
    const validIds = new Set(assets.map((a) => a.id));
    setSelectedAssetIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [assets]);

  const activePage = pages.find((p) => p.id === activePageId) || pages[0];

  // Determine low-res status for any asset currently rendered on the active page
  const lowResAssetIds = new Set<string>();
  if (activePage) {
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    for (const tile of activePage.tiles) {
      if (!tile.imageId) continue;
      const res = checkTileResolution(
        tile,
        assetMap.get(tile.imageId),
        settings.paperFormat,
        settings.orientation,
        settings.dpi,
        settings.customSize
      );
      if (res.isLowRes) {
        lowResAssetIds.add(tile.imageId);
      }
    }
  }

  const activePagePhotoIds = new Set(activePage?.photoIds || []);

  const toggleAssetSelection = (assetId: string, idx: number, shiftKey: boolean) => {
    if (shiftKey && lastClickedIndexRef.current !== null) {
      const start = Math.min(lastClickedIndexRef.current, idx);
      const end = Math.max(lastClickedIndexRef.current, idx);
      const rangeIds = assets.slice(start, end + 1).map((a) => a.id);
      setSelectedAssetIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
    } else {
      setSelectedAssetIds((prev) =>
        prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
      );
      lastClickedIndexRef.current = idx;
    }
  };

  return (
    <footer
      aria-label="Pages and Imported Photos"
      className="h-36 shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col z-20"
    >
      {/* Multi-Page Bar & Bulk Actions */}
      <div className="min-h-10 py-1 px-3 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/50">
        <div
          className="flex items-center gap-1.5 overflow-x-auto studio-scroll py-0.5"
          onDragOver={(e) => {
            if (dragPageIdx !== null) e.preventDefault();
          }}
        >
          {pages.map((p, idx) => {
            const isActive = p.id === activePageId;
            const isDragging = dragPageIdx === idx;
            const showInsertBefore =
              dragPageIdx !== null &&
              dropInsertIdx === idx &&
              dragPageIdx !== idx &&
              dragPageIdx !== idx - 1;
            const showInsertAfter =
              dragPageIdx !== null &&
              idx === pages.length - 1 &&
              dropInsertIdx === pages.length &&
              dragPageIdx !== pages.length - 1;

            const finalizeDrop = (targetInsertIdx: number) => {
              if (dragPageIdx === null) return;
              const adjustedTarget =
                targetInsertIdx > dragPageIdx ? targetInsertIdx - 1 : targetInsertIdx;
              if (adjustedTarget !== dragPageIdx) {
                onReorderPages(dragPageIdx, adjustedTarget);
              }
              setDragPageIdx(null);
              setDropInsertIdx(null);
            };

            return (
              <div
                key={p.id}
                className="relative flex items-center shrink-0"
                onDragOver={(e) => {
                  if (dragPageIdx === null) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const rect = e.currentTarget.getBoundingClientRect();
                  const insertBefore = e.clientX < rect.left + rect.width / 2;
                  setDropInsertIdx(insertBefore ? idx : idx + 1);
                }}
                onDrop={(e) => {
                  if (dragPageIdx === null) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const insertBefore = e.clientX < rect.left + rect.width / 2;
                  finalizeDrop(insertBefore ? idx : idx + 1);
                }}
              >
                {showInsertBefore && (
                  <span
                    aria-hidden="true"
                    data-testid="page-drop-indicator"
                    className="absolute -left-1.5 top-0 bottom-0 w-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.6)] z-20 pointer-events-none"
                  />
                )}

                <div
                  draggable={pages.length > 1}
                  data-testid={`page-tab-${p.id}`}
                  onDragStart={(e) => {
                    setDragPageIdx(idx);
                    setDropInsertIdx(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', p.id);
                  }}
                  onDragEnd={() => {
                    setDragPageIdx(null);
                    setDropInsertIdx(null);
                  }}
                  className={`group inline-flex items-center gap-1 rounded-md border text-xs transition-all shrink-0 ${
                    isDragging ? 'opacity-45 scale-95 border-dashed border-blue-500' : ''
                  } ${
                    isActive
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {pages.length > 1 && (
                    <span
                      title="Drag to reorder page"
                      aria-hidden="true"
                      className="pl-1.5 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300 cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical className="w-3 h-3" />
                    </span>
                  )}

                  {/* Quick move left button */}
                  {pages.length > 1 && idx > 0 && (
                    <button
                      type="button"
                      aria-label={`Move ${p.name || `Page ${idx + 1}`} left`}
                      title="Move page left"
                      onClick={(e) => {
                        e.stopPropagation();
                        onReorderPages(idx, idx - 1);
                      }}
                      className="w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectPage(p.id)}
                    className={`inline-flex items-center gap-1.5 py-1 whitespace-nowrap ${
                      pages.length > 1 ? 'px-1' : 'px-2.5'
                    }`}
                  >
                    {/* Miniature page layout preview */}
                    <span
                      aria-hidden="true"
                      className={`relative inline-block rounded-[2px] border overflow-hidden shrink-0 ${
                        settings.orientation === 'landscape' ? 'w-4 h-3' : 'w-3 h-4'
                      } ${
                        isActive
                          ? 'border-blue-500 bg-white dark:bg-slate-900'
                          : 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800'
                      }`}
                    >
                      {p.tiles.slice(0, 6).map((tile) => (
                        <span
                          key={tile.id}
                          style={{
                            left: `${tile.x * 100}%`,
                            top: `${tile.y * 100}%`,
                            width: `${Math.max(12, tile.w * 100)}%`,
                            height: `${Math.max(12, tile.h * 100)}%`,
                          }}
                          className="absolute bg-blue-500/70 dark:bg-blue-400/70 border-[0.5px] border-white/80 dark:border-slate-900"
                        />
                      ))}
                    </span>
                    <span>
                      {p.name || `Page ${idx + 1}`} ({p.photoIds.length})
                    </span>
                  </button>

                  {/* Quick move right button */}
                  {pages.length > 1 && idx < pages.length - 1 && (
                    <button
                      type="button"
                      aria-label={`Move ${p.name || `Page ${idx + 1}`} right`}
                      title="Move page right"
                      onClick={(e) => {
                        e.stopPropagation();
                        onReorderPages(idx, idx + 1);
                      }}
                      className="w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}

                  {pages.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Delete ${p.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePage(p.id);
                      }}
                      className="pr-1.5 text-slate-400 hover:text-red-500"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {showInsertAfter && (
                  <span
                    aria-hidden="true"
                    data-testid="page-drop-indicator"
                    className="absolute -right-1.5 top-0 bottom-0 w-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.6)] z-20 pointer-events-none"
                  />
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={onAddPage}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Page</span>
          </button>

          {activePage && (
            <button
              type="button"
              onClick={() => onDuplicatePage(activePage.id)}
              title="Duplicate current page"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Duplicate</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedAssetIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onRemoveMultipleAssets(selectedAssetIds);
                setSelectedAssetIds([]);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Selected ({selectedAssetIds.length})</span>
            </button>
          )}

          {assets.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearAllAssets();
                setSelectedAssetIds([]);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-slate-700 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400 text-xs font-medium whitespace-nowrap transition-colors"
            >
              <span>Clear All</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenDistribute}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            <span>Distribute Across Pages</span>
          </button>
        </div>
      </div>

      {/* Imported Photos Filmstrip */}
      <div className="flex-1 px-3 py-2 flex items-center gap-2.5 overflow-x-auto studio-scroll">
        <button
          type="button"
          onClick={onImportPhotos}
          className="h-20 w-20 shrink-0 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 flex flex-col items-center justify-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
        >
          <ImagePlus className="w-5 h-5" />
          <span className="text-[11px] font-medium">Import</span>
        </button>

        {assets.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 px-3">
            No photos imported yet. Click Import or drag image files onto the workspace.
          </div>
        ) : (
          assets.map((asset, idx) => {
            const onCurrentPage = activePagePhotoIds.has(asset.id);
            const isLowRes = lowResAssetIds.has(asset.id);
            const isBulkSelected = selectedAssetIds.includes(asset.id);

            return (
              <div
                key={asset.id}
                data-testid={`filmstrip-item-${asset.id}`}
                className={`group relative h-20 w-24 shrink-0 rounded-lg overflow-hidden border transition-all ${
                  isBulkSelected
                    ? 'border-red-500 ring-2 ring-red-500/40'
                    : onCurrentPage
                      ? 'border-blue-600 ring-1 ring-blue-600/30'
                      : 'border-slate-200 dark:border-slate-700 opacity-90 hover:opacity-100'
                }`}
              >
                <button
                  type="button"
                  aria-label={
                    onCurrentPage
                      ? `Toggle ${asset.name} on active page`
                      : `Add ${asset.name} to active page`
                  }
                  onClick={(e) => {
                    if (e.ctrlKey || e.metaKey || e.shiftKey) {
                      toggleAssetSelection(asset.id, idx, e.shiftKey);
                    } else {
                      onAssignAssetToActivePage(asset.id);
                    }
                  }}
                  title={
                    onCurrentPage
                      ? `${asset.name} (${asset.naturalWidth}×${asset.naturalHeight}px) — Click to toggle on page, Ctrl/Shift+Click to select`
                      : `${asset.name} (${asset.naturalWidth}×${asset.naturalHeight}px) — Click to add to active page, Ctrl/Shift+Click to select`
                  }
                  className="w-full h-full block focus:outline-none relative"
                >
                  <img
                    src={asset.src}
                    alt={asset.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />

                  {/* Visible '+' Overlay for images NOT currently on active page */}
                  {!onCurrentPage && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 bg-slate-900/25 group-hover:bg-slate-900/35 flex items-center justify-center transition-colors pointer-events-none"
                    >
                      <span className="w-7 h-7 rounded-full bg-blue-600 text-white shadow-md flex items-center justify-center ring-2 ring-white/80">
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </span>
                    </span>
                  )}
                </button>

                {/* Multi-select checkbox */}
                <label
                  onClick={(e) => e.stopPropagation()}
                  title={`Select ${asset.name} for bulk delete`}
                  className={`absolute top-1 left-1 z-10 w-4 h-4 rounded bg-white/90 dark:bg-slate-900/90 border border-slate-300 dark:border-slate-600 flex items-center justify-center cursor-pointer transition-opacity ${
                    isBulkSelected || selectedAssetIds.length > 0
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${asset.name}`}
                    checked={isBulkSelected}
                    onChange={(e) =>
                      toggleAssetSelection(
                        asset.id,
                        idx,
                        (e.nativeEvent as MouseEvent).shiftKey ?? false
                      )
                    }
                    className="w-3 h-3 accent-red-600 cursor-pointer"
                  />
                </label>

                {/* Low-Res Warning Badge */}
                {isLowRes && (
                  <div
                    title={`Enlarged beyond native resolution (${asset.naturalWidth}×${asset.naturalHeight}px) at ${settings.dpi} DPI`}
                    className="absolute top-1 left-6 w-4 h-4 rounded bg-amber-500 text-slate-950 flex items-center justify-center shadow pointer-events-none"
                  >
                    <AlertTriangle className="w-3 h-3" />
                  </div>
                )}

                {/* Filename caption */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-1.5 py-0.5 pointer-events-none">
                  <p className="text-[10px] text-white truncate">{asset.name}</p>
                </div>

                {/* Remove photo button */}
                <button
                  type="button"
                  aria-label={`Remove ${asset.name}`}
                  title={`Remove ${asset.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveAsset(asset.id);
                  }}
                  className="absolute top-1 right-1 w-5 h-5 rounded bg-slate-900/80 hover:bg-red-600 text-white flex items-center justify-center opacity-85 group-hover:opacity-100 transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </footer>
  );
};
