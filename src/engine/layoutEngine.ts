import type {
  CustomPaperSize,
  DpiOption,
  ImageAsset,
  LayoutMode,
  MarginsConfig,
  Orientation,
  PaperFormat,
  SnapGuide,
  TextLayer,
  Tile,
  TileImageTransform,
  TileStyle,
} from '../types/tessera';
import { getPaperDimensionsMm } from './paperMetrics';

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const DEFAULT_TILE_TRANSFORM: TileImageTransform = {
  panX: 0,
  panY: 0,
  zoom: 1,
  rotation: 0,
  flipH: false,
  flipV: false,
  fitMode: 'fill',
};

export const DEFAULT_TILE_STYLE: TileStyle = {
  cornerRadius: 0,
  borderWidth: 0,
  borderColor: '#ffffff',
  shadow: false,
};

export interface SafeAreaNormalized {
  x: number;
  y: number;
  w: number;
  h: number;
  gapX: number;
  gapY: number;
  sheetRatio: number; // width / height
}

/**
 * Computes the normalized printable safe area and spacing gaps for a sheet.
 * Uses a 72 DPI baseline against A4 physical scale so logical 0-100px sliders feel consistent.
 */
export function computeSafeArea(
  paperFormat: PaperFormat,
  orientation: Orientation,
  margins: MarginsConfig,
  customSize?: CustomPaperSize,
  dpi: DpiOption = 300
): SafeAreaNormalized {
  const { widthMm, heightMm } = getPaperDimensionsMm(paperFormat, orientation, customSize, dpi);
  const refWidthPx = (widthMm / 25.4) * 72;
  const refHeightPx = (heightMm / 25.4) * 72;
  const sheetRatio = widthMm / heightMm;

  const mx = Math.min(0.32, Math.max(0, margins.horizontal / refWidthPx));
  const my = Math.min(0.32, Math.max(0, margins.vertical / refHeightPx));
  const gapX = Math.min(0.12, Math.max(0, margins.tileSpacing / refWidthPx));
  const gapY = Math.min(0.12, Math.max(0, margins.tileSpacing / refHeightPx));

  return {
    x: mx,
    y: my,
    w: Math.max(0.1, 1 - mx * 2),
    h: Math.max(0.1, 1 - my * 2),
    gapX,
    gapY,
    sheetRatio,
  };
}

function chooseBestGrid(
  count: number,
  areaW: number,
  areaH: number,
  sheetRatio: number,
  targetCellAspect: number
): { cols: number; rows: number } {
  if (count <= 0) return { cols: 1, rows: 1 };
  const areaPhysAspect = (areaW * sheetRatio) / Math.max(0.0001, areaH);
  let bestCols = 1;
  let bestRows = count;
  let bestScore = -Infinity;

  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cellPhysW = areaPhysAspect / cols;
    const cellPhysH = 1 / rows;
    const fitScale = Math.min(cellPhysW / targetCellAspect, cellPhysH);
    const cellArea = fitScale * fitScale * targetCellAspect;
    const emptySlots = cols * rows - count;
    // Prefer larger filled area and minimal unused grid slots
    const score = cellArea * count - emptySlots * 0.015;
    if (score > bestScore) {
      bestScore = score;
      bestCols = cols;
      bestRows = rows;
    }
  }

  return { cols: bestCols, rows: bestRows };
}

function generateUniformAspectGrid(
  count: number,
  safe: SafeAreaNormalized,
  targetCellAspect: number,
  shape: 'rect' | 'circle'
): Array<{ x: number; y: number; w: number; h: number; shape: 'rect' | 'circle' }> {
  if (count === 0) return [];
  const { cols, rows } = chooseBestGrid(count, safe.w, safe.h, safe.sheetRatio, targetCellAspect);

  const totalGapX = safe.gapX * Math.max(0, cols - 1);
  const totalGapY = safe.gapY * Math.max(0, rows - 1);
  const availW = Math.max(0.05, safe.w - totalGapX);
  const availH = Math.max(0.05, safe.h - totalGapY);

  // Convert normalized printable dims to sheet-relative physical units (height = 1, width = sheetRatio)
  const availPhysW = availW * safe.sheetRatio;
  const availPhysH = availH;

  const maxCellPhysW = availPhysW / cols;
  const maxCellPhysH = availPhysH / rows;

  let cellPhysW: number;
  let cellPhysH: number;
  if (maxCellPhysW / maxCellPhysH > targetCellAspect) {
    cellPhysH = maxCellPhysH;
    cellPhysW = cellPhysH * targetCellAspect;
  } else {
    cellPhysW = maxCellPhysW;
    cellPhysH = cellPhysW / targetCellAspect;
  }

  const cellNormW = cellPhysW / safe.sheetRatio;
  const cellNormH = cellPhysH;

  const gridTotalW = cols * cellNormW + totalGapX;
  const gridTotalH = rows * cellNormH + totalGapY;
  const startX = safe.x + (safe.w - gridTotalW) / 2;
  const startY = safe.y + (safe.h - gridTotalH) / 2;

  const rects: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' | 'circle' }> = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    // Center incomplete last row nicely
    const itemsInThisRow = r === rows - 1 ? count - r * cols : cols;
    const rowWidth = itemsInThisRow * cellNormW + Math.max(0, itemsInThisRow - 1) * safe.gapX;
    const rowOffsetX = (gridTotalW - rowWidth) / 2;
    rects.push({
      x: startX + rowOffsetX + c * (cellNormW + safe.gapX),
      y: startY + r * (cellNormH + safe.gapY),
      w: cellNormW,
      h: cellNormH,
      shape,
    });
  }
  return rects;
}

/**
 * Vertical Rect (Full-Height Columns):
 * Divides the printable safe area into N equal-width vertical strips spanning full safe height.
 */
function generateVerticalStrips(
  count: number,
  safe: SafeAreaNormalized
): Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> {
  if (count <= 0) return [];
  const totalGapX = safe.gapX * Math.max(0, count - 1);
  const colW = Math.max(0.01, (safe.w - totalGapX) / count);
  const rects: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> = [];
  for (let i = 0; i < count; i++) {
    rects.push({
      x: safe.x + i * (colW + safe.gapX),
      y: safe.y,
      w: colW,
      h: safe.h,
      shape: 'rect',
    });
  }
  return rects;
}

/**
 * Horizontal Rect (Full-Width Rows):
 * Divides the printable safe area into N equal-height horizontal strips spanning full safe width.
 */
function generateHorizontalStrips(
  count: number,
  safe: SafeAreaNormalized
): Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> {
  if (count <= 0) return [];
  const totalGapY = safe.gapY * Math.max(0, count - 1);
  const rowH = Math.max(0.01, (safe.h - totalGapY) / count);
  const rects: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> = [];
  for (let i = 0; i < count; i++) {
    rects.push({
      x: safe.x,
      y: safe.y + i * (rowH + safe.gapY),
      w: safe.w,
      h: rowH,
      shape: 'rect',
    });
  }
  return rects;
}

/**
 * Adaptive Ratio Layout:
 * Justified multi-row mosaic preserving each image's exact natural aspect ratio without cropping.
 */
function generateAdaptiveRatioLayout(
  photoIds: string[],
  assetsMap: Map<string, ImageAsset>,
  safe: SafeAreaNormalized
): Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> {
  const n = photoIds.length;
  if (n === 0) return [];

  const ratios = photoIds.map((id) => {
    const a = assetsMap.get(id);
    if (!a || !a.naturalWidth || !a.naturalHeight) return 4 / 3;
    return Math.max(0.25, Math.min(4, a.naturalWidth / a.naturalHeight));
  });

  const availPhysW = safe.w * safe.sheetRatio;
  const availPhysH = safe.h;

  // Partition into rows so total height fits inside availPhysH while keeping cells balanced
  let bestRows: number[][] = [photoIds.map((_, i) => i)];
  let bestFillScore = -Infinity;

  const approxRowCount = Math.max(1, Math.round(Math.sqrt(n * (availPhysH / availPhysW))));
  const minR = Math.max(1, approxRowCount - 2);
  const maxR = Math.min(n, approxRowCount + 3);

  for (let numRows = minR; numRows <= maxR; numRows++) {
    // Greedy balanced partition of indices into `numRows` rows by cumulative aspect ratio
    const totalAspect = ratios.reduce((acc, r) => acc + r, 0);
    const targetPerRow = totalAspect / numRows;
    const candidateRows: number[][] = [];
    let currentRow: number[] = [];
    let currentSum = 0;

    for (let i = 0; i < n; i++) {
      currentRow.push(i);
      currentSum += ratios[i];
      const remainingRows = numRows - candidateRows.length - 1;
      const remainingItems = n - i - 1;
      if (
        remainingRows > 0 &&
        (currentSum >= targetPerRow * 0.9 || remainingItems <= remainingRows)
      ) {
        candidateRows.push(currentRow);
        currentRow = [];
        currentSum = 0;
      }
    }
    if (currentRow.length > 0) {
      candidateRows.push(currentRow);
    }

    // Compute exact height of candidateRows at full availPhysW
    const gapPhysX = safe.gapX * safe.sheetRatio;
    const gapPhysY = safe.gapY;
    let totalPhysH = gapPhysY * Math.max(0, candidateRows.length - 1);
    const rowHeights: number[] = [];
    for (const row of candidateRows) {
      const rowGap = gapPhysX * Math.max(0, row.length - 1);
      const rowAvailW = Math.max(0.05, availPhysW - rowGap);
      const sumR = row.reduce((acc, idx) => acc + ratios[idx], 0);
      const rh = rowAvailW / sumR;
      rowHeights.push(rh);
      totalPhysH += rh;
    }

    const scale = totalPhysH > availPhysH ? availPhysH / totalPhysH : 1;
    const occupiedArea = candidateRows.reduce((sum, row, rIdx) => {
      const rh = rowHeights[rIdx] * scale;
      return sum + row.reduce((s, idx) => s + rh * rh * ratios[idx], 0);
    }, 0);

    if (occupiedArea > bestFillScore) {
      bestFillScore = occupiedArea;
      bestRows = candidateRows;
    }
  }

  // Finalize geometry with exact centering
  const gapPhysX = safe.gapX * safe.sheetRatio;
  const gapPhysY = safe.gapY;
  const rawHeights = bestRows.map((row) => {
    const rowAvailW = Math.max(0.05, availPhysW - gapPhysX * Math.max(0, row.length - 1));
    const sumR = row.reduce((acc, idx) => acc + ratios[idx], 0);
    return rowAvailW / sumR;
  });
  const totalRawH = rawHeights.reduce((a, b) => a + b, 0) + gapPhysY * Math.max(0, bestRows.length - 1);
  const scale = totalRawH > availPhysH ? availPhysH / totalRawH : 1;
  const finalTotalH = rawHeights.reduce((a, b) => a + b * scale, 0) + gapPhysY * Math.max(0, bestRows.length - 1);

  const rects: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> = new Array(n);
  let cursorY = safe.y + (availPhysH - finalTotalH) / 2;

  bestRows.forEach((row, rIdx) => {
    const rh = rawHeights[rIdx] * scale;
    const rowWidthNorm =
      row.reduce((acc, idx) => acc + (rh * ratios[idx]) / safe.sheetRatio, 0) +
      safe.gapX * Math.max(0, row.length - 1);
    let cursorX = safe.x + (safe.w - rowWidthNorm) / 2;

    row.forEach((idx) => {
      const rwNorm = (rh * ratios[idx]) / safe.sheetRatio;
      rects[idx] = {
        x: cursorX,
        y: cursorY,
        w: rwNorm,
        h: rh,
        shape: 'rect',
      };
      cursorX += rwNorm + safe.gapX;
    });

    cursorY += rh + safe.gapY;
  });

  return rects;
}

/**
 * Hierarchical Mosaic (Orthogonal Binary Space Partitioning / Treemap):
 * Produces asymmetric rectangular & square cells (zero oblique/irregular shapes)
 * sized hierarchically while honoring spacing gaps.
 */
function generateHierarchicalMosaicLayout(
  photoIds: string[],
  assetsMap: Map<string, ImageAsset>,
  safe: SafeAreaNormalized
): Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> {
  const n = photoIds.length;
  if (n === 0) return [];
  if (n === 1) {
    return [{ x: safe.x, y: safe.y, w: safe.w, h: safe.h, shape: 'rect' }];
  }

  // Assign deterministic hierarchy weights: lead item gets hero weight, others vary organically by aspect ratio
  const items = photoIds.map((id, index) => {
    const asset = assetsMap.get(id);
    const ar = asset && asset.naturalWidth && asset.naturalHeight
      ? asset.naturalWidth / asset.naturalHeight
      : 1;
    const weight =
      index === 0
        ? 1.75
        : index === 1 && n >= 4
          ? 1.35
          : 0.85 + ((index * 37) % 5) * 0.12 + (ar > 1.3 || ar < 0.75 ? 0.15 : 0);
    return { index, weight, ar };
  });

  const rects: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> = new Array(n);

  function partition(
    slice: typeof items,
    bx: number,
    by: number,
    bw: number,
    bh: number,
    depth: number
  ) {
    if (slice.length === 1) {
      rects[slice[0].index] = {
        x: bx,
        y: by,
        w: Math.max(0.02, bw),
        h: Math.max(0.02, bh),
        shape: 'rect',
      };
      return;
    }

    const totalWeight = slice.reduce((acc, s) => acc + s.weight, 0);
    // Choose split point closest to half weight (slightly asymmetric when >2 items for editorial mosaic look)
    const targetFrac = slice.length >= 3 && depth % 2 === 0 ? 0.56 : 0.5;
    let running = 0;
    let splitIdx = 1;
    let bestDiff = Infinity;
    for (let i = 0; i < slice.length - 1; i++) {
      running += slice[i].weight;
      const frac = running / totalWeight;
      const diff = Math.abs(frac - targetFrac);
      if (diff < bestDiff) {
        bestDiff = diff;
        splitIdx = i + 1;
      }
    }

    const leftGroup = slice.slice(0, splitIdx);
    const rightGroup = slice.slice(splitIdx);
    const leftRatio = leftGroup.reduce((a, s) => a + s.weight, 0) / totalWeight;

    const physW = bw * safe.sheetRatio;
    const physH = bh;
    const splitHorizontal = physW >= physH;

    if (splitHorizontal) {
      const availW = Math.max(0.04, bw - safe.gapX);
      const w1 = availW * leftRatio;
      const w2 = availW - w1;
      partition(leftGroup, bx, by, w1, bh, depth + 1);
      partition(rightGroup, bx + w1 + safe.gapX, by, w2, bh, depth + 1);
    } else {
      const availH = Math.max(0.04, bh - safe.gapY);
      const h1 = availH * leftRatio;
      const h2 = availH - h1;
      partition(leftGroup, bx, by, bw, h1, depth + 1);
      partition(rightGroup, bx, by + h1 + safe.gapY, bw, h2, depth + 1);
    }
  }

  partition(items, safe.x, safe.y, safe.w, safe.h, 0);
  return rects;
}

export function generateLayoutTiles(params: {
  photoIds: string[];
  assets: ImageAsset[];
  layoutMode: LayoutMode;
  paperFormat: PaperFormat;
  orientation: Orientation;
  margins: MarginsConfig;
  defaultStyle: TileStyle;
  existingTiles?: Tile[];
  customSize?: CustomPaperSize;
  dpi?: DpiOption;
}): Tile[] {
  const {
    photoIds,
    assets,
    layoutMode,
    paperFormat,
    orientation,
    margins,
    defaultStyle,
    existingTiles = [],
    customSize,
    dpi = 300,
  } = params;

  if (photoIds.length === 0) return [];

  const assetsMap = new Map(assets.map((a) => [a.id, a]));
  const safe = computeSafeArea(paperFormat, orientation, margins, customSize, dpi);

  // Preserve locked tiles whose imageId is still in photoIds
  const lockedTiles = existingTiles.filter(
    (t) => t.lockPosition && t.imageId && photoIds.includes(t.imageId)
  );
  const lockedImageIds = new Set(lockedTiles.map((t) => t.imageId as string));
  const unlockedPhotoIds = photoIds.filter((id) => !lockedImageIds.has(id));

  // Existing transform/style lookup by imageId to preserve user edits where possible
  const prevByImageId = new Map<string, Tile>();
  for (const t of existingTiles) {
    if (t.imageId) prevByImageId.set(t.imageId, t);
  }

  let geometries: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' | 'circle' }> = [];
  const targetPhotos = unlockedPhotoIds;

  switch (layoutMode) {
    case 'all-square':
      geometries = generateUniformAspectGrid(targetPhotos.length, safe, 1, 'rect');
      break;
    case 'all-circle':
      geometries = generateUniformAspectGrid(targetPhotos.length, safe, 1, 'circle');
      break;
    case 'vertical-rect':
      geometries = generateVerticalStrips(targetPhotos.length, safe);
      break;
    case 'horizontal-rect':
      geometries = generateHorizontalStrips(targetPhotos.length, safe);
      break;
    case 'adaptive-ratio':
      geometries = generateAdaptiveRatioLayout(targetPhotos, assetsMap, safe);
      break;
    case 'hierarchical-mosaic':
      geometries = generateHierarchicalMosaicLayout(targetPhotos, assetsMap, safe);
      break;
  }

  const generatedUnlocked: Tile[] = targetPhotos.map((imgId, idx) => {
    const geom = geometries[idx] || { x: safe.x, y: safe.y, w: 0.25, h: 0.25, shape: 'rect' };
    const prev = prevByImageId.get(imgId);
    const fitMode = layoutMode === 'adaptive-ratio' ? 'fit' : prev?.transform.fitMode ?? 'fill';
    return {
      id: prev?.id ?? createUuid(),
      imageId: imgId,
      x: geom.x,
      y: geom.y,
      w: geom.w,
      h: geom.h,
      shape: geom.shape,
      lockPosition: false,
      lockAspectRatio: prev?.lockAspectRatio ?? false,
      style: prev ? { ...prev.style } : { ...defaultStyle },
      transform: prev ? { ...prev.transform, fitMode } : { ...DEFAULT_TILE_TRANSFORM, fitMode },
    };
  });

  // Return in consistent photo order with locked tiles kept intact at their exact coordinates
  const unlockedMap = new Map(generatedUnlocked.map((t) => [t.imageId, t]));
  const lockedMap = new Map(lockedTiles.map((t) => [t.imageId, t]));
  return photoIds
    .map((id) => lockedMap.get(id) || unlockedMap.get(id))
    .filter((t): t is Tile => Boolean(t));
}

/**
 * Randomizes photo assignments across unlocked tiles while keeping locked tiles untouched.
 */
export function randomizeTileAssignments(tiles: Tile[], rng: () => number = Math.random): Tile[] {
  const unlockedIndices: number[] = [];
  const unlockedPayloads: Array<{ imageId: string | null; transform: TileImageTransform }> = [];

  tiles.forEach((tile, idx) => {
    if (!tile.lockPosition) {
      unlockedIndices.push(idx);
      unlockedPayloads.push({
        imageId: tile.imageId,
        transform: { ...tile.transform },
      });
    }
  });

  if (unlockedPayloads.length <= 1) return tiles;

  // Fisher-Yates shuffle ensuring a permutation when possible
  for (let i = unlockedPayloads.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [unlockedPayloads[i], unlockedPayloads[j]] = [unlockedPayloads[j], unlockedPayloads[i]];
  }

  const next = tiles.map((t) => ({ ...t }));
  unlockedIndices.forEach((tileIdx, i) => {
    next[tileIdx] = {
      ...next[tileIdx],
      imageId: unlockedPayloads[i].imageId,
      transform: { ...unlockedPayloads[i].transform, panX: 0, panY: 0 },
    };
  });
  return next;
}

/**
 * Swaps contents (imageId + transform) between two tiles unless either is position-locked.
 */
export function swapTileContents(tiles: Tile[], sourceId: string, targetId: string): Tile[] {
  if (sourceId === targetId) return tiles;
  const src = tiles.find((t) => t.id === sourceId);
  const dst = tiles.find((t) => t.id === targetId);
  if (!src || !dst || src.lockPosition || dst.lockPosition) return tiles;

  return tiles.map((t) => {
    if (t.id === sourceId) {
      return { ...t, imageId: dst.imageId, transform: { ...dst.transform } };
    }
    if (t.id === targetId) {
      return { ...t, imageId: src.imageId, transform: { ...src.transform } };
    }
    return t;
  });
}

/**
 * Dynamically adjusts adjacent unlocked tiles when a tile is resized so neighbors reflow
 * smoothly into remaining space without overlapping the resized tile or moving locked tiles.
 */
export function reflowOnTileResize(
  tiles: Tile[],
  resizedTileId: string,
  nextBounds: { x: number; y: number; w: number; h: number },
  gapX = 0.015,
  gapY = 0.015
): Tile[] {
  const MIN_SIZE = 0.06;
  const clamped = {
    x: Math.max(0, Math.min(1 - MIN_SIZE, nextBounds.x)),
    y: Math.max(0, Math.min(1 - MIN_SIZE, nextBounds.y)),
    w: Math.max(MIN_SIZE, Math.min(1 - nextBounds.x, nextBounds.w)),
    h: Math.max(MIN_SIZE, Math.min(1 - nextBounds.y, nextBounds.h)),
  };

  return tiles.map((tile) => {
    if (tile.id === resizedTileId) {
      return { ...tile, ...clamped };
    }
    if (tile.lockPosition) {
      return tile;
    }

    // Check overlap with padded resized bounds
    const rx1 = clamped.x - gapX;
    const ry1 = clamped.y - gapY;
    const rx2 = clamped.x + clamped.w + gapX;
    const ry2 = clamped.y + clamped.h + gapY;

    const tx1 = tile.x;
    const ty1 = tile.y;
    const tx2 = tile.x + tile.w;
    const ty2 = tile.y + tile.h;

    const overlapX = Math.min(rx2, tx2) - Math.max(rx1, tx1);
    const overlapY = Math.min(ry2, ty2) - Math.max(ry1, ty1);

    if (overlapX <= 0.001 || overlapY <= 0.001) {
      return tile;
    }

    // Push or trim the neighbor along the axis of smallest penetration
    const centerTx = tx1 + tile.w / 2;
    const centerRx = clamped.x + clamped.w / 2;
    const centerTy = ty1 + tile.h / 2;
    const centerRy = clamped.y + clamped.h / 2;

    if (overlapX < overlapY) {
      if (centerTx >= centerRx) {
        // Neighbor is to the right: trim left edge or shift right
        const newX = Math.min(1 - MIN_SIZE, rx2);
        const newW = Math.max(MIN_SIZE, tx2 - newX);
        return { ...tile, x: newX, w: newW };
      } else {
        // Neighbor is to the left: trim right edge
        const newW = Math.max(MIN_SIZE, rx1 - tx1);
        return { ...tile, w: newW };
      }
    } else {
      if (centerTy >= centerRy) {
        // Neighbor is below: trim top edge
        const newY = Math.min(1 - MIN_SIZE, ry2);
        const newH = Math.max(MIN_SIZE, ty2 - newY);
        return { ...tile, y: newY, h: newH };
      } else {
        // Neighbor is above: trim bottom edge
        const newH = Math.max(MIN_SIZE, ry1 - ty1);
        return { ...tile, h: newH };
      }
    }
  });
}

/**
 * Computes Smart Guides for dragging/resizing tiles or text layers against sheet center,
 * margins, and other element edges/centers.
 */
export function computeSmartGuides(params: {
  activeId: string;
  bounds: { x: number; y: number; w: number; h: number };
  tiles: Tile[];
  textLayers: TextLayer[];
  safeArea: SafeAreaNormalized;
  threshold?: number;
}): { snapped: { x: number; y: number }; guides: SnapGuide[] } {
  const { activeId, bounds, tiles, textLayers, safeArea, threshold = 0.012 } = params;
  const xTargets: Array<{ pos: number; kind: SnapGuide['kind'] }> = [
    { pos: 0.5, kind: 'center' },
    { pos: safeArea.x, kind: 'margin' },
    { pos: safeArea.x + safeArea.w, kind: 'margin' },
  ];
  const yTargets: Array<{ pos: number; kind: SnapGuide['kind'] }> = [
    { pos: 0.5, kind: 'center' },
    { pos: safeArea.y, kind: 'margin' },
    { pos: safeArea.y + safeArea.h, kind: 'margin' },
  ];

  for (const t of tiles) {
    if (t.id === activeId) continue;
    xTargets.push({ pos: t.x, kind: 'edge' }, { pos: t.x + t.w / 2, kind: 'center' }, { pos: t.x + t.w, kind: 'edge' });
    yTargets.push({ pos: t.y, kind: 'edge' }, { pos: t.y + t.h / 2, kind: 'center' }, { pos: t.y + t.h, kind: 'edge' });
  }
  for (const txt of textLayers) {
    if (txt.id === activeId) continue;
    xTargets.push({ pos: txt.x, kind: 'edge' }, { pos: txt.x + txt.w / 2, kind: 'center' }, { pos: txt.x + txt.w, kind: 'edge' });
    yTargets.push({ pos: txt.y, kind: 'edge' }, { pos: txt.y + txt.h / 2, kind: 'center' }, { pos: txt.y + txt.h, kind: 'edge' });
  }

  let bestDx = 0;
  let bestXDist = threshold;
  let matchedX: SnapGuide | null = null;

  const boxXAnchors = [bounds.x, bounds.x + bounds.w / 2, bounds.x + bounds.w];
  for (const anchor of boxXAnchors) {
    for (const target of xTargets) {
      const dist = Math.abs(target.pos - anchor);
      if (dist < bestXDist) {
        bestXDist = dist;
        bestDx = target.pos - anchor;
        matchedX = { axis: 'x', position: target.pos, kind: target.kind };
      }
    }
  }

  let bestDy = 0;
  let bestYDist = threshold;
  let matchedY: SnapGuide | null = null;

  const boxYAnchors = [bounds.y, bounds.y + bounds.h / 2, bounds.y + bounds.h];
  for (const anchor of boxYAnchors) {
    for (const target of yTargets) {
      const dist = Math.abs(target.pos - anchor);
      if (dist < bestYDist) {
        bestYDist = dist;
        bestDy = target.pos - anchor;
        matchedY = { axis: 'y', position: target.pos, kind: target.kind };
      }
    }
  }

  const guides: SnapGuide[] = [];
  if (matchedX) guides.push(matchedX);
  if (matchedY) guides.push(matchedY);

  return {
    snapped: {
      x: bounds.x + bestDx,
      y: bounds.y + bestDy,
    },
    guides,
  };
}
