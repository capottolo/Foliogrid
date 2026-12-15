import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crosshair,
  FlipHorizontal2,
  FlipVertical2,
  Hand,
  ImagePlus,
  Link as LinkIcon,
  Lock,
  Maximize2,
  Minus,
  Move,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ImageAsset,
  Page,
  ProjectSettings,
  SnapGuide,
  TextLayer,
  Tile,
  TileImageTransform,
  TileStyle,
  WatermarkConfig,
} from '../types/tessera';
import {
  checkTileResolution,
  computeTileImageDrawBox,
  computeWatermarkRect,
  getPaperDimensionsMm,
  getSheetPixelDimensions,
  hexToRgba,
  isWatermarkVisibleOnPage,
} from '../engine/paperMetrics';
import {
  clampTileImageZoom,
  clampWorkspaceZoom,
  computeResizeSmartGuides,
  computeSafeArea,
  computeSmartGuides,
  computeZoomPanOffset,
  reflowOnTileResize,
  resolveTileStyle,
  stepWorkspaceZoom,
  TILE_IMAGE_ZOOM_MAX,
  TILE_IMAGE_ZOOM_MIN,
  WORKSPACE_ZOOM_MAX,
  WORKSPACE_ZOOM_MIN,
} from '../engine/layoutEngine';

export type ZoomPreset = 'fit' | 'custom' | 0.5 | 1 | 2 | 4;
const GHOST_OVERFLOW_PAD = 220;

export function renderEditTileGhostCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    tile: Tile;
    img: HTMLImageElement;
    sheetW: number;
    sheetH: number;
    effectiveZoom: number;
    defaultStyle?: TileStyle;
    pad?: number;
  }
) {
  const { tile, img, sheetW, sheetH, effectiveZoom, defaultStyle, pad = GHOST_OVERFLOW_PAD } = params;
  const effStyle = defaultStyle ? resolveTileStyle(tile, defaultStyle) : tile.style;
  const canvasW = sheetW + pad * 2;
  const canvasH = sheetH + pad * 2;
  ctx.clearRect(0, 0, canvasW, canvasH);

  const x = tile.x * sheetW;
  const y = tile.y * sheetH;
  const w = tile.w * sheetW;
  const h = tile.h * sheetH;
  const box = computeTileImageDrawBox(
    x,
    y,
    w,
    h,
    img.naturalWidth,
    img.naturalHeight,
    tile.transform
  );

  const buildTileMaskPath = () => {
    if (tile.shape === 'circle') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.closePath();
    } else {
      const r = Math.max(0, Math.min(effStyle.cornerRadius * effectiveZoom, Math.min(w, h) / 2));
      ctx.beginPath();
      if (r <= 0) {
        ctx.rect(x, y, w, h);
      } else {
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      }
    }
  };

  const drawTransformedImage = () => {
    ctx.translate(box.cx, box.cy);
    ctx.rotate((tile.transform.rotation * Math.PI) / 180);
    ctx.scale(
      (tile.transform.flipH ? -1 : 1) * tile.transform.zoom,
      (tile.transform.flipV ? -1 : 1) * tile.transform.zoom
    );
    ctx.drawImage(img, -box.rawW / 2, -box.rawH / 2, box.rawW, box.rawH);
  };

  ctx.save();
  ctx.translate(pad, pad);

  // 1. Draw the full uncropped image (zoom, pan, rotation, flip) at reduced opacity (0.35)
  ctx.save();
  ctx.globalAlpha = 0.35;
  drawTransformedImage();
  ctx.restore();

  // 2. Draw the cropped image inside the tile mask (Corner Radius or Circle) at full opacity (1.0)
  ctx.save();
  buildTileMaskPath();
  ctx.clip();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1.0;
  drawTransformedImage();
  ctx.restore();

  // Tile configured border (if any)
  if (effStyle.borderWidth > 0) {
    ctx.save();
    buildTileMaskPath();
    ctx.strokeStyle = effStyle.borderColor || '#ffffff';
    ctx.lineWidth = effStyle.borderWidth * effectiveZoom;
    ctx.stroke();
    ctx.restore();
  }

  // Crisp perimeter outline distinguishing active crop boundary from translucent overflow
  ctx.save();
  buildTileMaskPath();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

interface WorkspaceCanvasProps {
  page: Page;
  settings: ProjectSettings;
  assets: ImageAsset[];
  selectedTileIds: string[];
  selectedTextId: string | null;
  editTileMode: boolean;
  linkTargetMode?: boolean;
  onPickTileForTextLink?: (tileId: string) => void;
  onSelectTiles: (ids: string[], append?: boolean) => void;
  onSelectText: (id: string | null) => void;
  onToggleEditTileMode: (active?: boolean) => void;
  onUpdateTiles: (nextTiles: Tile[], commitHistory?: boolean) => void;
  onDeleteTile?: (tileId: string) => void;
  onSwapTiles: (sourceId: string, targetId: string) => void;
  onUpdateTileTransform: (tileId: string, patch: Partial<TileImageTransform>, commitHistory?: boolean) => void;
  onReplaceTilePhoto: (tileId: string) => void;
  onApplyFitFillToAll: (fitMode: 'fill' | 'fit') => void;
  onUpdateTextLayer: (id: string, patch: Partial<TextLayer>, commitHistory?: boolean) => void;
  onUpdateWatermark: (patch: Partial<WatermarkConfig>, commitHistory?: boolean) => void;
  onImportPhotos: () => void;
  onDropFiles: (files: FileList) => void;
}

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const WorkspaceCanvas: React.FC<WorkspaceCanvasProps> = ({
  page,
  settings,
  assets,
  selectedTileIds,
  selectedTextId,
  editTileMode,
  linkTargetMode = false,
  onPickTileForTextLink,
  onSelectTiles,
  onSelectText,
  onToggleEditTileMode,
  onUpdateTiles,
  onDeleteTile,
  onSwapTiles,
  onUpdateTileTransform,
  onReplaceTilePhoto,
  onApplyFitFillToAll,
  onUpdateTextLayer,
  onUpdateWatermark,
  onImportPhotos,
  onDropFiles,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = useState({ w: 960, h: 640 });
  const [zoomMode, setZoomMode] = useState<ZoomPreset>('fit');
  const [customZoom, setCustomZoom] = useState<number>(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [panToolActive, setPanToolActive] = useState(false);
  const [isPanningSheet, setIsPanningSheet] = useState(false);
  const [smartGuides, setSmartGuides] = useState<SnapGuide[]>([]);
  const [swapTargetId, setSwapTargetId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [marqueeRect, setMarqueeRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const touchGestureRef = useRef<{
    panOrigin: { x: number; y: number };
    midX: number;
    midY: number;
    startDist: number;
    startZoom: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Spacebar pan key listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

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

  // Logical reference sheet pixel size at 72 DPI for display 100% scale
  const base72 = useMemo(
    () =>
      getSheetPixelDimensions(
        settings.paperFormat,
        settings.orientation,
        72,
        0,
        settings.customSize
      ),
    [settings.paperFormat, settings.orientation, settings.customSize]
  );

  const fitZoom = useMemo(() => {
    const availW = Math.max(200, containerSize.w - 80);
    const availH = Math.max(200, containerSize.h - 100);
    return Math.min(availW / base72.trimWidthPx, availH / base72.trimHeightPx, 1.5);
  }, [containerSize, base72]);

  const effectiveZoom = zoomMode === 'fit' ? fitZoom : customZoom;
  const sheetW = Math.round(base72.trimWidthPx * effectiveZoom);
  const sheetH = Math.round(base72.trimHeightPx * effectiveZoom);
  const bleedPxDisplay = (settings.bleedMm / dimsMm.widthMm) * sheetW;

  const zoomStateRef = useRef({
    effectiveZoom,
    panOffset,
    editTileMode,
    selectedTileIds,
  });
  zoomStateRef.current = { effectiveZoom, panOffset, editTileMode, selectedTileIds };

  const applyZoomWithAnchor = useCallback((nextZoomRaw: number, clientX?: number, clientY?: number) => {
    const { effectiveZoom: prevZ, panOffset: prevPan } = zoomStateRef.current;
    const nextZ = clampWorkspaceZoom(nextZoomRaw);
    setZoomMode('custom');
    setCustomZoom(nextZ);

    const el = containerRef.current;
    if (el && typeof clientX === 'number' && typeof clientY === 'number') {
      const rect = el.getBoundingClientRect();
      const relX = clientX - (rect.left + rect.width / 2);
      const relY = clientY - (rect.top + rect.height / 2);
      setPanOffset(
        computeZoomPanOffset({
          panOffset: prevPan,
          prevZoom: prevZ,
          nextZoom: nextZ,
          relX,
          relY,
        })
      );
    } else {
      setPanOffset(
        computeZoomPanOffset({
          panOffset: prevPan,
          prevZoom: prevZ,
          nextZoom: nextZ,
          relX: 0,
          relY: 0,
        })
      );
    }
  }, []);

  // Non-passive wheel & trackpad pinch-to-zoom listener on stage (up to 400%)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[role="toolbar"]')) return;

      const { effectiveZoom: curZ, editTileMode: inEdit, selectedTileIds: selIds } = zoomStateRef.current;
      // Plain wheel over a selected tile in Edit Tile Mode zooms the image inside the tile;
      // Ctrl/Meta+wheel or wheel anywhere else zooms the sheet workspace smoothly up to 400%.
      if (inEdit && !e.ctrlKey && !e.metaKey) {
        const tileEl = target?.closest('[data-testid^="tile-"]') as HTMLElement | null;
        const tileId = tileEl?.dataset.testid?.replace(/^tile-/, '');
        if (tileId && selIds.includes(tileId)) {
          return;
        }
      }

      e.preventDefault();
      const factor =
        e.ctrlKey || e.metaKey
          ? Math.exp(-e.deltaY * 0.01)
          : e.deltaY < 0
            ? 1.12
            : 1 / 1.12;
      applyZoomWithAnchor(curZ * factor, e.clientX, e.clientY);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyZoomWithAnchor]);

  const assetsMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const safeArea = useMemo(
    () =>
      computeSafeArea(
        settings.paperFormat,
        settings.orientation,
        settings.margins,
        settings.customSize,
        settings.dpi
      ),
    [settings.paperFormat, settings.orientation, settings.margins, settings.customSize, settings.dpi]
  );

  const activeEditTile = useMemo(
    () =>
      editTileMode && selectedTileIds.length === 1
        ? page.tiles.find((t) => t.id === selectedTileIds[0]) || null
        : null,
    [editTileMode, selectedTileIds, page.tiles]
  );

  const activeEditAsset = useMemo(
    () => (activeEditTile?.imageId ? assetsMap.get(activeEditTile.imageId) || null : null),
    [activeEditTile, assetsMap]
  );

  const editGhostCanvasRef = useRef<HTMLCanvasElement>(null);
  const [loadedEditImage, setLoadedEditImage] = useState<{
    src: string;
    img: HTMLImageElement;
  } | null>(null);

  useEffect(() => {
    const src = activeEditAsset?.src;
    if (!activeEditTile || !src) {
      setLoadedEditImage(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) setLoadedEditImage({ src, img });
    };
    img.src = src;
    if (img.complete && img.naturalWidth > 0) {
      setLoadedEditImage({ src, img });
    }
    return () => {
      cancelled = true;
    };
  }, [activeEditTile?.id, activeEditAsset?.src]);

  useEffect(() => {
    const canvas = editGhostCanvasRef.current;
    if (!canvas || !activeEditTile || !activeEditAsset?.src) return;
    if (!loadedEditImage || loadedEditImage.src !== activeEditAsset.src) return;
    if (!loadedEditImage.img.complete || loadedEditImage.img.naturalWidth <= 0) return;

    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cssW = sheetW + GHOST_OVERFLOW_PAD * 2;
    const cssH = sheetH + GHOST_OVERFLOW_PAD * 2;
    const dpr = Math.max(0.5, Math.min(rawDpr, 4096 / Math.max(1, cssW, cssH)));
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderEditTileGhostCanvas(ctx, {
      tile: activeEditTile,
      img: loadedEditImage.img,
      sheetW,
      sheetH,
      effectiveZoom,
      defaultStyle: settings.defaultTileStyle,
      pad: GHOST_OVERFLOW_PAD,
    });
  }, [activeEditTile, activeEditAsset?.src, loadedEditImage, sheetW, sheetH, effectiveZoom, settings.defaultTileStyle]);

  const selectZoomPreset = (preset: ZoomPreset) => {
    if (preset === 'fit') {
      setZoomMode('fit');
      setPanOffset({ x: 0, y: 0 });
    } else if (typeof preset === 'number') {
      applyZoomWithAnchor(preset);
    }
  };

  // Sheet Pan (Space + Drag / Hand Tool / Middle Mouse) OR Marquee Rectangle Selection
  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (spacePressed || panToolActive || e.button === 1) {
      e.preventDefault();
      setIsPanningSheet(true);
      const startX = e.clientX;
      const startY = e.clientY;
      const origin = { ...panOffset };

      const onMove = (ev: MouseEvent) => {
        setPanOffset({
          x: origin.x + (ev.clientX - startX),
          y: origin.y + (ev.clientY - startY),
        });
      };
      const onUp = () => {
        setIsPanningSheet(false);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (e.button !== 0) return;

    const targetEl = e.target as HTMLElement;
    const blocked = targetEl.closest(
      '[data-tile-item], [data-text-item], [data-watermark-item], button, input, select, textarea, [role="toolbar"]'
    );
    if (blocked) return;

    const stageEl = containerRef.current;
    if (!stageEl) return;
    const stageBounds = stageEl.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const additive = e.shiftKey;
    let didDrag = false;
    let finalClientBox = { left: startClientX, top: startClientY, right: startClientX, bottom: startClientY };

    const onMove = (ev: MouseEvent) => {
      const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
      if (dist >= 4) didDrag = true;
      if (!didDrag) return;

      const left = Math.min(startClientX, ev.clientX);
      const top = Math.min(startClientY, ev.clientY);
      const right = Math.max(startClientX, ev.clientX);
      const bottom = Math.max(startClientY, ev.clientY);
      finalClientBox = { left, top, right, bottom };

      setMarqueeRect({
        left: left - stageBounds.left,
        top: top - stageBounds.top,
        width: right - left,
        height: bottom - top,
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setMarqueeRect(null);

      if (!didDrag) {
        if (!additive) {
          onSelectTiles([]);
        }
        onSelectText(null);
        setEditingTextId(null);
        return;
      }

      const sheetEl = document.getElementById('foliogrid-sheet-surface');
      if (!sheetEl) return;
      const sheetRect = sheetEl.getBoundingClientRect();
      const hitIds = page.tiles
        .filter((tile) => {
          const tileLeft = sheetRect.left + tile.x * sheetRect.width;
          const tileTop = sheetRect.top + tile.y * sheetRect.height;
          const tileRight = tileLeft + tile.w * sheetRect.width;
          const tileBottom = tileTop + tile.h * sheetRect.height;
          return (
            tileRight >= finalClientBox.left &&
            tileLeft <= finalClientBox.right &&
            tileBottom >= finalClientBox.top &&
            tileTop <= finalClientBox.bottom
          );
        })
        .map((t) => t.id);

      onSelectText(null);
      setEditingTextId(null);
      if (additive) {
        onSelectTiles(hitIds, true);
      } else {
        onSelectTiles(hitIds, false);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Two-finger touch pinch-to-zoom (up to 400%) & pan on workspace
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const cx = (t1.clientX + t2.clientX) / 2;
      const cy = (t1.clientY + t2.clientY) / 2;
      const dist = Math.max(1, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
      touchGestureRef.current = {
        panOrigin: { ...panOffset },
        midX: cx,
        midY: cy,
        startDist: dist,
        startZoom: effectiveZoom,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && touchGestureRef.current) {
      e.preventDefault();
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const cx = (t1.clientX + t2.clientX) / 2;
      const cy = (t1.clientY + t2.clientY) / 2;
      const dist = Math.max(1, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
      const { panOrigin, midX, midY, startDist, startZoom } = touchGestureRef.current;
      const nextZ = clampWorkspaceZoom(startZoom * (dist / startDist));
      setZoomMode('custom');
      setCustomZoom(nextZ);

      const el = containerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const relX = midX - (rect.left + rect.width / 2);
        const relY = midY - (rect.top + rect.height / 2);
        const anchored = computeZoomPanOffset({
          panOffset: panOrigin,
          prevZoom: startZoom,
          nextZoom: nextZ,
          relX,
          relY,
        });
        setPanOffset({
          x: anchored.x + (cx - midX),
          y: anchored.y + (cy - midY),
        });
      } else {
        setPanOffset({
          x: panOrigin.x + (cx - midX),
          y: panOrigin.y + (cy - midY),
        });
      }
    }
  };

  const handleTouchEnd = () => {
    touchGestureRef.current = null;
  };

  // Background CSS style for sheet preview
  const sheetBgStyle = useMemo<React.CSSProperties>(() => {
    const bg = settings.background;
    if (bg.type === 'transparent') return {};
    if (bg.type === 'solid') return { background: bg.solidColor || '#ffffff' };
    const stops = bg.gradientStops.length >= 2 ? bg.gradientStops.join(', ') : '#f8fafc, #cbd5e1';
    if (bg.gradientKind === 'radial') {
      return { background: `radial-gradient(circle, ${stops})` };
    }
    return { background: `linear-gradient(${bg.gradientAngle}deg, ${stops})` };
  }, [settings.background]);

  const snapEnabled = settings.snapEnabled !== false;
  const snapThreshold = Math.min(0.028, 7 / Math.max(200, Math.min(sheetW, sheetH)));

  // Direct tile position drag (via Move tile handle or Alt+Drag) with magnetic alignment snap
  const handleTileMoveStart = (e: React.MouseEvent, tile: Tile) => {
    if (spacePressed || panToolActive || e.button !== 0 || tile.lockPosition) return;
    e.stopPropagation();
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = tile.x;
    const origY = tile.y;
    let latestTiles = page.tiles;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 2) moved = true;
      const dx = (ev.clientX - startX) / sheetW;
      const dy = (ev.clientY - startY) / sheetH;
      const rawX = Math.max(0, Math.min(1 - tile.w, origX + dx));
      const rawY = Math.max(0, Math.min(1 - tile.h, origY + dy));

      let nextX = rawX;
      let nextY = rawY;
      if (snapEnabled) {
        const { snapped, guides } = computeSmartGuides({
          activeId: tile.id,
          bounds: { x: rawX, y: rawY, w: tile.w, h: tile.h },
          tiles: page.tiles,
          textLayers: page.textLayers,
          safeArea,
          threshold: snapThreshold,
        });
        nextX = Math.max(0, Math.min(1 - tile.w, snapped.x));
        nextY = Math.max(0, Math.min(1 - tile.h, snapped.y));
        setSmartGuides(guides);
      } else {
        setSmartGuides([]);
      }

      latestTiles = page.tiles.map((t) => (t.id === tile.id ? { ...t, x: nextX, y: nextY } : t));
      onUpdateTiles(latestTiles, false);
    };

    const onUp = () => {
      setSmartGuides([]);
      if (moved) {
        onUpdateTiles(latestTiles, true);
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Tile mouse interactions (Link pick, Alt+Drag move, Drag to Swap OR Move, Edit Tile Pan)
  const handleTileMouseDown = (e: React.MouseEvent, tile: Tile) => {
    if (spacePressed || panToolActive || e.button === 1) return;
    e.stopPropagation();

    if (linkTargetMode) {
      e.preventDefault();
      onPickTileForTextLink?.(tile.id);
      return;
    }

    const append = e.shiftKey;
    if (!selectedTileIds.includes(tile.id) || append) {
      onSelectTiles([tile.id], append);
    }
    onSelectText(null);
    setEditingTextId(null);

    if (editTileMode && selectedTileIds.includes(tile.id) && selectedTileIds.length === 1) {
      // Pan image inside tile mask
      const startX = e.clientX;
      const startY = e.clientY;
      const origPanX = tile.transform.panX;
      const origPanY = tile.transform.panY;
      const tilePxW = Math.max(20, tile.w * sheetW);
      const tilePxH = Math.max(20, tile.h * sheetH);

      const onMove = (ev: MouseEvent) => {
        const dx = ((ev.clientX - startX) / tilePxW) * 2;
        const dy = ((ev.clientY - startY) / tilePxH) * 2;
        onUpdateTileTransform(
          tile.id,
          {
            panX: Math.max(-1.5, Math.min(1.5, origPanX + dx)),
            panY: Math.max(-1.5, Math.min(1.5, origPanY + dy)),
          },
          false
        );
      };
      const onUp = () => {
        onUpdateTileTransform(tile.id, {}, true);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (tile.lockPosition) return;

    if (e.altKey) {
      handleTileMoveStart(e, tile);
      return;
    }

    // Drag to swap onto another tile, or move freely if released on empty canvas area
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = tile.x;
    const origY = tile.y;
    let currentTarget: string | null = null;
    let moved = false;
    let lastRawX = origX;
    let lastRawY = origY;

    const onMove = (ev: MouseEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        moved = true;
      }
      if (!moved) return;

      const sheetEl = document.getElementById('foliogrid-sheet-surface');
      if (!sheetEl) return;
      const rect = sheetEl.getBoundingClientRect();
      const nx = (ev.clientX - rect.left) / rect.width;
      const ny = (ev.clientY - rect.top) / rect.height;
      lastRawX = Math.max(0, Math.min(1 - tile.w, origX + (ev.clientX - startX) / sheetW));
      lastRawY = Math.max(0, Math.min(1 - tile.h, origY + (ev.clientY - startY) / sheetH));

      const hit = page.tiles.find(
        (cand) =>
          cand.id !== tile.id &&
          !cand.lockPosition &&
          nx >= cand.x &&
          nx <= cand.x + cand.w &&
          ny >= cand.y &&
          ny <= cand.y + cand.h
      );
      currentTarget = hit ? hit.id : null;
      setSwapTargetId(currentTarget);

      if (snapEnabled) {
        const { guides } = computeSmartGuides({
          activeId: tile.id,
          bounds: { x: lastRawX, y: lastRawY, w: tile.w, h: tile.h },
          tiles: page.tiles,
          textLayers: page.textLayers,
          safeArea,
        });
        setSmartGuides(guides);
      } else {
        setSmartGuides([]);
      }
    };

    const onUp = () => {
      if (currentTarget) {
        onSwapTiles(tile.id, currentTarget);
      } else if (moved) {
        let nextX = lastRawX;
        let nextY = lastRawY;
        if (snapEnabled) {
          const { snapped } = computeSmartGuides({
            activeId: tile.id,
            bounds: { x: lastRawX, y: lastRawY, w: tile.w, h: tile.h },
            tiles: page.tiles,
            textLayers: page.textLayers,
            safeArea,
          });
          nextX = Math.max(0, Math.min(1 - tile.w, snapped.x));
          nextY = Math.max(0, Math.min(1 - tile.h, snapped.y));
        }
        const nextTiles = page.tiles.map((t) =>
          t.id === tile.id ? { ...t, x: nextX, y: nextY } : t
        );
        onUpdateTiles(nextTiles, true);
      }
      setSwapTargetId(null);
      setSmartGuides([]);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Resize handle drag with Lock Aspect Ratio + Reflow + Smart Guides (Edges + Equal Size)
  const handleTileResizeStart = (e: React.MouseEvent, tile: Tile, handle: ResizeHandle) => {
    e.stopPropagation();
    e.preventDefault();
    if (tile.lockPosition) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: tile.x, y: tile.y, w: tile.w, h: tile.h };
    const origPhysRatio = (orig.w * sheetW) / Math.max(1, orig.h * sheetH);
    let latestTiles = page.tiles;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / sheetW;
      const dy = (ev.clientY - startY) / sheetH;

      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.w;
      let nh = orig.h;

      if (handle.includes('e')) nw = Math.max(0.06, orig.w + dx);
      if (handle.includes('s')) nh = Math.max(0.06, orig.h + dy);
      if (handle.includes('w')) {
        const nextW = Math.max(0.06, orig.w - dx);
        nx = orig.x + (orig.w - nextW);
        nw = nextW;
      }
      if (handle.includes('n')) {
        const nextH = Math.max(0.06, orig.h - dy);
        ny = orig.y + (orig.h - nextH);
        nh = nextH;
      }

      if (tile.lockAspectRatio) {
        if (handle === 'n' || handle === 's') {
          nw = ((nh * sheetH) * origPhysRatio) / sheetW;
        } else {
          nh = ((nw * sheetW) / origPhysRatio) / sheetH;
        }
      }

      if (snapEnabled) {
        const { snapped, guides } = computeResizeSmartGuides({
          activeId: tile.id,
          handle,
          bounds: { x: nx, y: ny, w: nw, h: nh },
          origBounds: orig,
          tiles: page.tiles,
          textLayers: page.textLayers,
          safeArea,
          lockAspectRatio: tile.lockAspectRatio,
          origPhysRatio,
          sheetW,
          sheetH,
          threshold: snapThreshold,
        });
        nx = snapped.x;
        ny = snapped.y;
        nw = snapped.w;
        nh = snapped.h;
        setSmartGuides(guides);
      } else {
        setSmartGuides([]);
      }

      latestTiles = reflowOnTileResize(
        page.tiles,
        tile.id,
        { x: nx, y: ny, w: nw, h: nh },
        safeArea.gapX,
        safeArea.gapY
      );
      onUpdateTiles(latestTiles, false);
    };

    const onUp = () => {
      setSmartGuides([]);
      onUpdateTiles(latestTiles, true);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Text box drag & resize
  const handleTextMouseDown = (e: React.MouseEvent, layer: TextLayer) => {
    if (spacePressed || panToolActive || e.button === 1 || editingTextId === layer.id) return;
    e.stopPropagation();
    onSelectText(layer.id);
    onSelectTiles([]);

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = layer.x;
    const origY = layer.y;
    let latestPatch: Partial<TextLayer> = {};

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / sheetW;
      const dy = (ev.clientY - startY) / sheetH;
      const rawX = Math.max(0, Math.min(1 - layer.w, origX + dx));
      const rawY = Math.max(0, Math.min(1 - layer.h, origY + dy));

      if (snapEnabled) {
        const { snapped, guides } = computeSmartGuides({
          activeId: layer.id,
          bounds: { x: rawX, y: rawY, w: layer.w, h: layer.h },
          tiles: page.tiles,
          textLayers: page.textLayers,
          safeArea,
        });
        setSmartGuides(guides);
        latestPatch = {
          x: Math.max(0, Math.min(1 - layer.w, snapped.x)),
          y: Math.max(0, Math.min(1 - layer.h, snapped.y)),
        };
      } else {
        setSmartGuides([]);
        latestPatch = { x: rawX, y: rawY };
      }
      onUpdateTextLayer(layer.id, latestPatch, false);
    };

    const onUp = () => {
      setSmartGuides([]);
      onUpdateTextLayer(layer.id, latestPatch, true);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTextResizeStart = (e: React.MouseEvent, layer: TextLayer) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = layer.w;
    const origH = layer.h;
    let latestPatch: Partial<TextLayer> = {};

    const onMove = (ev: MouseEvent) => {
      const dw = (ev.clientX - startX) / sheetW;
      const dh = (ev.clientY - startY) / sheetH;
      latestPatch = {
        w: Math.max(0.08, Math.min(1 - layer.x, origW + dw)),
        h: Math.max(0.04, Math.min(1 - layer.y, origH + dh)),
      };
      onUpdateTextLayer(layer.id, latestPatch, false);
    };
    const onUp = () => {
      onUpdateTextLayer(layer.id, latestPatch, true);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Watermark free drag on sheet
  const handleWatermarkMouseDown = (e: React.MouseEvent) => {
    if (spacePressed || panToolActive || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const currentRect = computeWatermarkRect(settings.watermark, sheetW, sheetH);
    const startCenterX = currentRect.x + currentRect.w / 2;
    const startCenterY = currentRect.y + currentRect.h / 2;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let latestNorm = {
      x: startCenterX / Math.max(1, sheetW),
      y: startCenterY / Math.max(1, sheetH),
    };
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (Math.hypot(dx, dy) >= 2) moved = true;
      const halfW = currentRect.w / 2;
      const halfH = currentRect.h / 2;
      const clampedCX = Math.max(halfW, Math.min(sheetW - halfW, startCenterX + dx));
      const clampedCY = Math.max(halfH, Math.min(sheetH - halfH, startCenterY + dy));
      latestNorm = {
        x: clampedCX / Math.max(1, sheetW),
        y: clampedCY / Math.max(1, sheetH),
      };
      onUpdateWatermark({ position: 'custom', x: latestNorm.x, y: latestNorm.y }, false);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) {
        onUpdateWatermark({ position: 'custom', x: latestNorm.x, y: latestNorm.y }, true);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const renderTextLayer = useCallback(
    (layer: TextLayer) => {
      const isSelected = selectedTextId === layer.id;
      const isEditing = editingTextId === layer.id;
      const scaledFontSize = Math.max(8, layer.fontSize * effectiveZoom);
      const isVertical = Boolean(layer.vertical);
      const resolvedBg = layer.hasBackground
        ? hexToRgba(layer.backgroundColor || '#ffffff', layer.backgroundOpacity ?? 100)
        : 'transparent';

      return (
        <div
          key={layer.id}
          data-text-item="true"
          data-testid={`text-layer-${layer.id}`}
          onMouseDown={(e) => handleTextMouseDown(e, layer)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setEditingTextId(layer.id);
          }}
          style={{
            left: `${layer.x * 100}%`,
            top: `${layer.y * 100}%`,
            width: `${layer.w * 100}%`,
            height: `${layer.h * 100}%`,
            zIndex: layer.zOrder === 'above-tiles' ? 30 : 5,
            backgroundColor: resolvedBg,
            borderRadius: layer.hasBackground
              ? `${(layer.borderRadius ?? 0) * effectiveZoom}px`
              : undefined,
            writingMode: isVertical ? 'vertical-rl' : undefined,
          }}
          className={`absolute flex items-center justify-center p-2 cursor-move select-none ${
            isSelected ? 'ring-2 ring-blue-500 ring-offset-1' : 'hover:ring-1 hover:ring-blue-400/60'
          }`}
        >
          {isEditing ? (
            <textarea
              autoFocus
              value={layer.text}
              onChange={(e) => onUpdateTextLayer(layer.id, { text: e.target.value }, false)}
              onBlur={() => setEditingTextId(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEditingTextId(null);
              }}
              style={{
                fontFamily: `"${layer.fontFamily}", sans-serif`,
                fontSize: `${scaledFontSize}px`,
                color: layer.color,
                fontWeight: layer.bold ? 700 : 400,
                fontStyle: layer.italic ? 'italic' : 'normal',
                textAlign: layer.align,
                writingMode: isVertical ? 'vertical-rl' : undefined,
              }}
              className="w-full h-full bg-transparent resize-none focus:outline-none leading-tight"
            />
          ) : (
            <div
              style={{
                fontFamily: `"${layer.fontFamily}", sans-serif`,
                fontSize: `${scaledFontSize}px`,
                color: layer.color,
                fontWeight: layer.bold ? 700 : 400,
                fontStyle: layer.italic ? 'italic' : 'normal',
                textAlign: layer.align,
                writingMode: isVertical ? 'vertical-rl' : undefined,
              }}
              className={`${
                isVertical ? 'h-full' : 'w-full'
              } whitespace-pre-wrap break-words leading-tight pointer-events-none`}
            >
              {layer.text}
            </div>
          )}

          {layer.linkedTileId && (
            <div
              title="Linked to Image Tile"
              aria-hidden="true"
              className="absolute -top-2 -left-2 w-4 h-4 rounded bg-blue-600 text-white flex items-center justify-center shadow pointer-events-none"
            >
              <LinkIcon className="w-2.5 h-2.5" />
            </div>
          )}

          {isSelected && !isEditing && (
            <button
              type="button"
              aria-label="Resize text box"
              onMouseDown={(e) => handleTextResizeStart(e, layer)}
              className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-blue-600 border-2 border-white shadow cursor-nwse-resize"
            />
          )}
        </div>
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedTextId, editingTextId, effectiveZoom, sheetW, sheetH, page.tiles, page.textLayers, snapEnabled]
  );

  return (
    <main
      ref={containerRef}
      data-testid="workspace-canvas"
      onMouseDown={handleStageMouseDown}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onDragOver={(e) => {
        e.preventDefault();
        setIsFileDragOver(true);
      }}
      onDragLeave={() => setIsFileDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsFileDragOver(false);
        if (e.dataTransfer.files?.length) {
          onDropFiles(e.dataTransfer.files);
        }
      }}
      className={`relative flex-1 overflow-hidden bg-slate-100 dark:bg-slate-950 flex items-center justify-center ${
        spacePressed || panToolActive || isPanningSheet ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      {/* Responsive Top Workspace Bar (Sheet Readout + Zoom Toolbar up to 400%) */}
      <div className="absolute top-2.5 inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 shadow-sm pointer-events-auto">
          <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {settings.paperFormat === 'Custom' && settings.customSize
              ? `Custom (${settings.customSize.width}×${settings.customSize.height} ${settings.customSize.unit})`
              : `${settings.paperFormat} ${settings.orientation === 'portrait' ? 'Portrait' : 'Landscape'}`}
          </span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline font-mono-tabular whitespace-nowrap">
            {pxDims.trimWidthPx}×{pxDims.trimHeightPx}px @ {settings.dpi} DPI
          </span>
          {settings.bleedMm > 0 && (
            <>
              <span className="hidden md:inline" aria-hidden="true">·</span>
              <span className="hidden md:inline whitespace-nowrap">+{settings.bleedMm}mm Bleed</span>
            </>
          )}
        </div>

        <div
          role="toolbar"
          aria-label="Workspace Zoom Controls"
          onMouseDown={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-sm pointer-events-auto ml-auto"
        >
          <button
            type="button"
            aria-label="Toggle pan mode"
            aria-pressed={panToolActive}
            title="Pan Sheet (or hold Space + Drag)"
            onClick={() => setPanToolActive((p) => !p)}
            className={`inline-flex items-center justify-center w-6 h-6 rounded transition-colors ${
              panToolActive
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />

          {(
            [
              { id: 'fit', label: 'Fit' },
              { id: 0.5, label: '50%' },
              { id: 1, label: '100%' },
              { id: 2, label: '200%' },
              { id: 4, label: '400%' },
            ] as Array<{ id: ZoomPreset; label: string }>
          ).map((z) => {
            const isPresetActive =
              z.id === 'fit'
                ? zoomMode === 'fit'
                : zoomMode !== 'fit' && typeof z.id === 'number' && Math.abs(effectiveZoom - z.id) < 0.005;
            return (
              <button
                key={String(z.id)}
                type="button"
                onClick={() => selectZoomPreset(z.id)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  isPresetActive
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {z.label}
              </button>
            );
          })}

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />

          <button
            type="button"
            aria-label="Zoom out workspace"
            title="Zoom out"
            disabled={effectiveZoom <= WORKSPACE_ZOOM_MIN + 0.001}
            onClick={() => applyZoomWithAnchor(stepWorkspaceZoom(effectiveZoom, -0.25))}
            className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            aria-label="Workspace zoom"
            min={Math.round(WORKSPACE_ZOOM_MIN * 100)}
            max={Math.round(WORKSPACE_ZOOM_MAX * 100)}
            step={5}
            value={Math.round(effectiveZoom * 100)}
            onChange={(e) => applyZoomWithAnchor(Number(e.target.value) / 100)}
            className="w-20 accent-blue-600 cursor-pointer"
          />

          <button
            type="button"
            aria-label="Zoom in workspace"
            title="Zoom in (up to 400%)"
            disabled={effectiveZoom >= WORKSPACE_ZOOM_MAX - 0.001}
            onClick={() => applyZoomWithAnchor(stepWorkspaceZoom(effectiveZoom, 0.25))}
            className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <span
            data-testid="workspace-zoom-percent"
            className="px-1.5 w-11 text-right text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300"
          >
            {Math.round(effectiveZoom * 100)}%
          </span>
        </div>
      </div>

      {/* Click-to-Link Target Mode Banner */}
      {linkTargetMode && (
        <div
          role="status"
          className="absolute top-12 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold shadow-lg pointer-events-none"
        >
          Click any image tile on the sheet to link selected text
        </div>
      )}

      {/* Contextual Floating Edit Tile Bar */}
      {activeEditTile && (
        <div
          role="toolbar"
          aria-label="Edit Tile Controls"
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-24px)] flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-xl backdrop-blur"
        >
          <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 pr-1">
            Edit Tile
          </span>

          {/* Pan Nudge Arrows */}
          <div className="flex items-center gap-0.5 border-r border-slate-200 dark:border-slate-700 pr-2">
            <button
              type="button"
              aria-label="Pan left"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  panX: Math.max(-1.5, activeEditTile.transform.panX - 0.1),
                })
              }
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Pan up"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  panY: Math.max(-1.5, activeEditTile.transform.panY - 0.1),
                })
              }
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Pan down"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  panY: Math.min(1.5, activeEditTile.transform.panY + 0.1),
                })
              }
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Pan right"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  panX: Math.min(1.5, activeEditTile.transform.panX + 0.1),
                })
              }
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Image Zoom 10-400% */}
          <div className="flex items-center gap-1 border-r border-slate-200 dark:border-slate-700 pr-2">
            <button
              type="button"
              aria-label="Zoom out tile image"
              title="Zoom out tile image"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  zoom: clampTileImageZoom(activeEditTile.transform.zoom - 0.15),
                })
              }
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              aria-label="Tile image zoom"
              min={Math.round(TILE_IMAGE_ZOOM_MIN * 100)}
              max={Math.round(TILE_IMAGE_ZOOM_MAX * 100)}
              value={Math.round(activeEditTile.transform.zoom * 100)}
              onChange={(e) =>
                onUpdateTileTransform(
                  activeEditTile.id,
                  { zoom: clampTileImageZoom(Number(e.target.value) / 100) },
                  false
                )
              }
              onMouseUp={() => onUpdateTileTransform(activeEditTile.id, {}, true)}
              className="w-24 accent-blue-600"
            />
            <button
              type="button"
              aria-label="Zoom in tile image"
              title="Zoom in tile image (up to 400%)"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  zoom: clampTileImageZoom(activeEditTile.transform.zoom + 0.15),
                })
              }
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="w-10 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300">
              {Math.round(activeEditTile.transform.zoom * 100)}%
            </span>
          </div>

          {/* Rotate & Flip */}
          <div className="flex items-center gap-1 border-r border-slate-200 dark:border-slate-700 pr-2">
            <button
              type="button"
              title="Rotate 90° CCW"
              aria-label="Rotate 90 degrees counter-clockwise"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  rotation: (((activeEditTile.transform.rotation + 270) % 360) as 0 | 90 | 180 | 270),
                })
              }
              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Rotate 90° CW"
              aria-label="Rotate 90 degrees clockwise"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  rotation: (((activeEditTile.transform.rotation + 90) % 360) as 0 | 90 | 180 | 270),
                })
              }
              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Flip Horizontal"
              aria-label="Flip Horizontal"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  flipH: !activeEditTile.transform.flipH,
                })
              }
              className={`p-1.5 rounded ${
                activeEditTile.transform.flipH
                  ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-600'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Flip Vertical"
              aria-label="Flip Vertical"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  flipV: !activeEditTile.transform.flipV,
                })
              }
              className={`p-1.5 rounded ${
                activeEditTile.transform.flipV
                  ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-600'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center / Fit-Fill / Replace / Apply All */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="Center Image"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, { panX: 0, panY: 0 })
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <Crosshair className="w-3 h-3" />
              <span>Center</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateTileTransform(activeEditTile.id, {
                  fitMode: activeEditTile.transform.fitMode === 'fill' ? 'fit' : 'fill',
                })
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              {activeEditTile.transform.fitMode === 'fill' ? (
                <>
                  <Maximize2 className="w-3 h-3" />
                  <span>Fill</span>
                </>
              ) : (
                <>
                  <Square className="w-3 h-3" />
                  <span>Fit</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onReplaceTilePhoto(activeEditTile.id)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Replace Photo</span>
            </button>

            <button
              type="button"
              onClick={() => onApplyFitFillToAll(activeEditTile.transform.fitMode)}
              className="px-2 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-medium hover:opacity-90"
            >
              Apply to All
            </button>

            <button
              type="button"
              onClick={() => onToggleEditTileMode(false)}
              className="px-2 py-1 rounded text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Drag-and-drop photo overlay */}
      {isFileDragOver && (
        <div className="absolute inset-4 z-40 rounded-xl border-2 border-dashed border-blue-500 bg-blue-500/10 backdrop-blur-xs flex items-center justify-center pointer-events-none">
          <div className="rounded-lg bg-white dark:bg-slate-900 px-5 py-3 shadow-lg text-sm font-semibold text-blue-600 dark:text-blue-400">
            Drop images to add to FolioGrid
          </div>
        </div>
      )}

      {/* Centered Panned & Zoomed Sheet Container */}
      <div
        style={{
          transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)`,
          willChange: isPanningSheet ? 'transform' : undefined,
        }}
        className="relative flex items-center justify-center"
      >
        {/* Optional Bleed Frame around Trim Sheet */}
        <div
          style={{
            padding: `${bleedPxDisplay}px`,
          }}
          className="relative"
        >
          {settings.bleedMm > 0 && (
            <div
              aria-hidden="true"
              className="absolute inset-0 border border-dashed border-rose-400/70 pointer-events-none"
            />
          )}

          {/* Crop Marks Preview */}
          {settings.cropMarks && (
            <div aria-hidden="true" className="pointer-events-none">
              <span className="absolute top-0 left-0 w-3 h-px bg-slate-900 dark:bg-slate-200" />
              <span className="absolute top-0 left-0 w-px h-3 bg-slate-900 dark:bg-slate-200" />
              <span className="absolute top-0 right-0 w-3 h-px bg-slate-900 dark:bg-slate-200" />
              <span className="absolute top-0 right-0 w-px h-3 bg-slate-900 dark:bg-slate-200" />
              <span className="absolute bottom-0 left-0 w-3 h-px bg-slate-900 dark:bg-slate-200" />
              <span className="absolute bottom-0 left-0 w-px h-3 bg-slate-900 dark:bg-slate-200" />
              <span className="absolute bottom-0 right-0 w-3 h-px bg-slate-900 dark:bg-slate-200" />
              <span className="absolute bottom-0 right-0 w-px h-3 bg-slate-900 dark:bg-slate-200" />
            </div>
          )}

          {/* Printable Trim Sheet Surface */}
          <div
            id="foliogrid-sheet-surface"
            data-testid="sheet-surface"
            style={{
              width: `${sheetW}px`,
              height: `${sheetH}px`,
              ...sheetBgStyle,
            }}
            className={`relative shadow-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden ${
              settings.background.type === 'transparent' ? 'checkerboard-bg' : ''
            }`}
          >
            {/* Empty Page State */}
            {page.tiles.length === 0 && page.textLayers.length === 0 && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3 pointer-events-none">
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  This page has no photos yet.
                </p>
                <button
                  type="button"
                  onClick={onImportPhotos}
                  className="pointer-events-auto inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>Import Photos</span>
                </button>
              </div>
            )}

            {/* Behind-Tiles Text Layers */}
            {page.textLayers.filter((l) => l.zOrder === 'behind-tiles').map(renderTextLayer)}

            {/* Tiles */}
            {page.tiles.map((tile) => {
              const asset = tile.imageId ? assetsMap.get(tile.imageId) : undefined;
              const isSelected = selectedTileIds.includes(tile.id);
              const isSwapHover = swapTargetId === tile.id;
              const lowRes = checkTileResolution(
                tile,
                asset,
                settings.paperFormat,
                settings.orientation,
                settings.dpi,
                settings.customSize
              );

              const effStyle = resolveTileStyle(tile, settings.defaultTileStyle);
              const borderPx = effStyle.borderWidth * effectiveZoom;
              const radiusPx = tile.shape === 'circle' ? 99999 : effStyle.cornerRadius * effectiveZoom;
              const imgFitClass =
                tile.transform.fitMode === 'fill' ? 'object-cover' : 'object-contain';

              return (
                <div
                  key={tile.id}
                  data-tile-item="true"
                  data-testid={`tile-${tile.id}`}
                  onMouseDown={(e) => handleTileMouseDown(e, tile)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSelectTiles([tile.id]);
                    onToggleEditTileMode(true);
                  }}
                  onWheel={(e) => {
                    if (editTileMode && isSelected && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault();
                      const delta = e.deltaY < 0 ? 0.1 : -0.1;
                      onUpdateTileTransform(
                        tile.id,
                        { zoom: clampTileImageZoom(tile.transform.zoom + delta) },
                        true
                      );
                    }
                  }}
                  style={{
                    left: `${tile.x * 100}%`,
                    top: `${tile.y * 100}%`,
                    width: `${tile.w * 100}%`,
                    height: `${tile.h * 100}%`,
                    borderRadius: `${radiusPx}px`,
                    border: borderPx > 0 ? `${borderPx}px solid ${effStyle.borderColor}` : undefined,
                    boxShadow: effStyle.shadow ? '0 10px 24px -6px rgba(15, 23, 42, 0.28)' : undefined,
                    zIndex: isSelected ? 20 : 10,
                  }}
                  className={`group absolute overflow-hidden transition-shadow ${
                    linkTargetMode
                      ? 'cursor-crosshair hover:ring-2 hover:ring-emerald-500'
                      : tile.lockPosition
                        ? 'ring-2 ring-red-500 cursor-not-allowed'
                        : 'cursor-pointer'
                  } ${
                    isSelected && !tile.lockPosition
                      ? 'ring-2 ring-blue-600 ring-offset-1'
                      : ''
                  } ${isSwapHover ? 'ring-2 ring-emerald-500 scale-[1.01]' : ''}`}
                >
                  {asset?.src ? (
                    asset.naturalWidth > 0 && asset.naturalHeight > 0 ? (() => {
                      const tilePxW = tile.w * sheetW;
                      const tilePxH = tile.h * sheetH;
                      const box = computeTileImageDrawBox(
                        0,
                        0,
                        tilePxW,
                        tilePxH,
                        asset.naturalWidth,
                        asset.naturalHeight,
                        tile.transform
                      );
                      return (
                        <img
                          src={asset.src}
                          alt={asset.name}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          style={{
                            position: 'absolute',
                            left: '50%',
                            top: '50%',
                            width: `${box.rawW}px`,
                            height: `${box.rawH}px`,
                            maxWidth: 'none',
                            maxHeight: 'none',
                            transform: `translate(calc(-50% + ${tile.transform.panX * tilePxW * 0.5}px), calc(-50% + ${tile.transform.panY * tilePxH * 0.5}px)) rotate(${tile.transform.rotation}deg) scale(${
                              (tile.transform.flipH ? -1 : 1) * tile.transform.zoom
                            }, ${(tile.transform.flipV ? -1 : 1) * tile.transform.zoom})`,
                          }}
                          className="select-none pointer-events-none"
                        />
                      );
                    })() : (
                      <img
                        src={asset.src}
                        alt={asset.name}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        style={{
                          transform: `translate(${tile.transform.panX * 50}%, ${tile.transform.panY * 50}%) rotate(${tile.transform.rotation}deg) scale(${
                            (tile.transform.flipH ? -1 : 1) * tile.transform.zoom
                          }, ${(tile.transform.flipV ? -1 : 1) * tile.transform.zoom})`,
                        }}
                        className={`w-full h-full ${imgFitClass} select-none pointer-events-none transition-transform duration-75`}
                      />
                    )
                  ) : (
                    <div className="w-full h-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-[11px] text-slate-500">
                      Empty Tile
                    </div>
                  )}

                  {/* Lock Aspect Ratio Badge (top-right) */}
                  {tile.lockAspectRatio && (
                    <div
                      title="Aspect Ratio Locked"
                      className="absolute top-1.5 right-1.5 w-5 h-5 rounded bg-slate-900/80 text-white flex items-center justify-center pointer-events-none"
                    >
                      <Lock className="w-3 h-3" />
                    </div>
                  )}

                  {/* Lock Position Indicator */}
                  {tile.lockPosition && (
                    <div
                      title="Position Locked"
                      className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-semibold pointer-events-none"
                    >
                      Locked
                    </div>
                  )}

                  {/* Low-Res Quality Warning (yellow triangle) */}
                  {lowRes.isLowRes && (
                    <div
                      title={`Low resolution warning: upscaled ${lowRes.scaleFactor.toFixed(1)}x for ${settings.dpi} DPI`}
                      className="absolute bottom-1.5 left-1.5 w-5 h-5 rounded bg-amber-500 text-slate-950 flex items-center justify-center shadow pointer-events-none"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                    </div>
                  )}

                  {/* Move, Delete & Resize Handles on single-selected unlocked tile */}
                  {isSelected && selectedTileIds.length === 1 && !tile.lockPosition && !editTileMode && !linkTargetMode && (
                    <>
                      <div className="absolute top-1.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 z-30">
                        <button
                          type="button"
                          aria-label="Move tile"
                          title="Drag to move tile (or Alt+Drag)"
                          onMouseDown={(e) => handleTileMoveStart(e, tile)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-medium shadow cursor-move hover:bg-blue-700"
                        >
                          <Move className="w-3 h-3" />
                        </button>
                        {onDeleteTile && (
                          <button
                            type="button"
                            aria-label="Delete tile"
                            title="Delete tile (Del)"
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteTile(tile.id);
                            }}
                            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-medium shadow hover:bg-red-700"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as ResizeHandle[]).map((h) => {
                        const posClass =
                          h === 'nw'
                            ? 'top-0 left-0 cursor-nwse-resize'
                            : h === 'n'
                              ? 'top-0 left-1/2 -translate-x-1/2 cursor-ns-resize'
                              : h === 'ne'
                                ? 'top-0 right-0 cursor-nesw-resize'
                                : h === 'e'
                                  ? 'top-1/2 right-0 -translate-y-1/2 cursor-ew-resize'
                                  : h === 'se'
                                    ? 'bottom-0 right-0 cursor-nwse-resize'
                                    : h === 's'
                                      ? 'bottom-0 left-1/2 -translate-x-1/2 cursor-ns-resize'
                                      : h === 'sw'
                                        ? 'bottom-0 left-0 cursor-nesw-resize'
                                        : 'top-1/2 left-0 -translate-y-1/2 cursor-ew-resize';
                        return (
                          <button
                            key={h}
                            type="button"
                            aria-label={`Resize tile ${h}`}
                            onMouseDown={(e) => handleTileResizeStart(e, tile, h)}
                            className={`absolute ${posClass} w-2.5 h-2.5 bg-white border-2 border-blue-600 rounded-xs z-30 shadow-sm`}
                          />
                        );
                      })}
                    </>
                  )}
                </div>
              );
            })}

            {/* Above-Tiles Text Layers */}
            {page.textLayers.filter((l) => l.zOrder === 'above-tiles').map(renderTextLayer)}

            {/* Draggable Watermark / Logo Overlay */}
            {isWatermarkVisibleOnPage(settings.watermark, page.id) && (() => {
              const wmRect = computeWatermarkRect(settings.watermark, sheetW, sheetH);
              return (
                <div
                  data-watermark-item="true"
                  data-testid="sheet-watermark"
                  title="Drag to position watermark freely"
                  onMouseDown={handleWatermarkMouseDown}
                  style={{
                    left: `${wmRect.x}px`,
                    top: `${wmRect.y}px`,
                    width: `${wmRect.w}px`,
                    height: `${wmRect.h}px`,
                    opacity: settings.watermark.opacityPercent / 100,
                    zIndex: 35,
                  }}
                  className="absolute cursor-move select-none hover:ring-1 hover:ring-blue-500/80 rounded-xs"
                >
                  <img
                    src={settings.watermark.imageSrc || undefined}
                    alt="Watermark logo"
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />
                </div>
              );
            })()}

            {/* Smart Guides Overlay (Alignment Rulers & Size-Match Indicators) */}
            {smartGuides.map((g, idx) => {
              if (g.kind === 'size-match' && g.activeRect && g.matchRect) {
                const isWidthMatch = g.axis === 'x';
                return (
                  <React.Fragment key={idx}>
                    {[g.activeRect, g.matchRect].map((rect, rIdx) => (
                      <div
                        key={rIdx}
                        data-testid={rIdx === 0 ? 'size-match-guide' : undefined}
                        aria-hidden="true"
                        style={{
                          left: `${rect.x * 100}%`,
                          top: `${rect.y * 100}%`,
                          width: `${rect.w * 100}%`,
                          height: `${rect.h * 100}%`,
                        }}
                        className="absolute z-40 pointer-events-none ring-2 ring-emerald-500/80"
                      >
                        <div
                          className={`absolute ${
                            isWidthMatch
                              ? '-bottom-3.5 left-1/2 -translate-x-1/2'
                              : 'top-1/2 -right-3.5 -translate-y-1/2'
                          } px-1 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-mono-tabular font-semibold shadow whitespace-nowrap`}
                        >
                          {g.label || (isWidthMatch ? 'W =' : 'H =')}
                        </div>
                      </div>
                    ))}
                  </React.Fragment>
                );
              }
              return g.axis === 'x' ? (
                <div
                  key={idx}
                  data-testid="snap-guide-x"
                  aria-hidden="true"
                  style={{ left: `${g.position * 100}%` }}
                  className="absolute top-0 bottom-0 w-px bg-fuchsia-500 z-40 pointer-events-none"
                />
              ) : (
                <div
                  key={idx}
                  data-testid="snap-guide-y"
                  aria-hidden="true"
                  style={{ top: `${g.position * 100}%` }}
                  className="absolute left-0 right-0 h-px bg-fuchsia-500 z-40 pointer-events-none"
                />
              );
            })}
          </div>

          {/* Edit Tile Ghost Crop Overlay (uncropped photo at 0.35 alpha outside frame, 1.0 alpha inside mask) */}
          {activeEditTile && activeEditAsset?.src && (
            <canvas
              ref={editGhostCanvasRef}
              data-testid="edit-tile-ghost-canvas"
              aria-hidden="true"
              style={{
                left: `${bleedPxDisplay - GHOST_OVERFLOW_PAD}px`,
                top: `${bleedPxDisplay - GHOST_OVERFLOW_PAD}px`,
                width: `${sheetW + GHOST_OVERFLOW_PAD * 2}px`,
                height: `${sheetH + GHOST_OVERFLOW_PAD * 2}px`,
                zIndex: 25,
              }}
              className="absolute pointer-events-none"
            />
          )}
        </div>
      </div>

      {/* Marquee Selection Rectangle */}
      {marqueeRect && (
        <div
          aria-hidden="true"
          data-testid="marquee-selection-box"
          style={{
            left: `${marqueeRect.left}px`,
            top: `${marqueeRect.top}px`,
            width: `${marqueeRect.width}px`,
            height: `${marqueeRect.height}px`,
          }}
          className="absolute z-40 border border-blue-500 bg-blue-500/15 pointer-events-none rounded-xs"
        />
      )}
    </main>
  );
};
