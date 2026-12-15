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

/**
 * Resolves the effective style for a tile by merging global sheet defaults
 * with any individual per-tile style overrides (tile overrides take precedence).
 */
export function resolveTileStyle(tile: Pick<Tile, 'styleOverride'>, defaultStyle: TileStyle): TileStyle {
  if (!tile.styleOverride) return defaultStyle;
  return {
    ...defaultStyle,
    ...tile.styleOverride,
  };
}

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
 * Two Columns Layout:
 * Distributes images across two balanced vertical columns within safe margins,
 * honoring horizontal and vertical tile spacing.
 */
function generateTwoColumnsLayout(
  count: number,
  safe: SafeAreaNormalized
): Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> {
  if (count <= 0) return [];
  if (count === 1) {
    return [{ x: safe.x, y: safe.y, w: safe.w, h: safe.h, shape: 'rect' }];
  }

  const colW = Math.max(0.02, (safe.w - safe.gapX) / 2);
  const leftX = safe.x;
  const rightX = safe.x + colW + safe.gapX;

  const leftCount = Math.ceil(count / 2);
  const rightCount = count - leftCount;

  const leftRowH = Math.max(0.02, (safe.h - safe.gapY * Math.max(0, leftCount - 1)) / leftCount);
  const rightRowH =
    rightCount > 0
      ? Math.max(0.02, (safe.h - safe.gapY * Math.max(0, rightCount - 1)) / rightCount)
      : safe.h;

  const rects: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> = new Array(count);
  let leftIdx = 0;
  let rightIdx = 0;

  for (let i = 0; i < count; i++) {
    if (i % 2 === 0 && leftIdx < leftCount) {
      rects[i] = {
        x: leftX,
        y: safe.y + leftIdx * (leftRowH + safe.gapY),
        w: colW,
        h: leftRowH,
        shape: 'rect',
      };
      leftIdx++;
    } else {
      rects[i] = {
        x: rightX,
        y: safe.y + rightIdx * (rightRowH + safe.gapY),
        w: colW,
        h: rightRowH,
        shape: 'rect',
      };
      rightIdx++;
    }
  }

  return rects;
}

/**
 * Center Frame Layout:
 * Places the first image (index 0) as a centered hero rectangle and arranges all
 * remaining images around it along the rectangular perimeter of the sheet margins.
 */
function generateCenterFrameLayout(
  count: number,
  safe: SafeAreaNormalized
): Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> {
  if (count <= 0) return [];
  if (count === 1) {
    return [{ x: safe.x, y: safe.y, w: safe.w, h: safe.h, shape: 'rect' }];
  }

  const perimCount = count - 1;
  const safePhysW = safe.w * safe.sheetRatio;
  const safePhysH = safe.h;

  // Compact edge cases with fewer than 4 perimeter images so no empty gaps occur
  if (perimCount === 1) {
    const bandH = Math.max(0.12, Math.min(0.32, safe.h * 0.3));
    const heroH = Math.max(0.1, safe.h - bandH - safe.gapY);
    return [
      { x: safe.x, y: safe.y, w: safe.w, h: heroH, shape: 'rect' },
      { x: safe.x, y: safe.y + heroH + safe.gapY, w: safe.w, h: bandH, shape: 'rect' },
    ];
  }

  if (perimCount === 2) {
    const bandH = Math.max(0.1, Math.min(0.24, safe.h * 0.22));
    const centerH = Math.max(0.1, safe.h - 2 * bandH - 2 * safe.gapY);
    return [
      { x: safe.x, y: safe.y + bandH + safe.gapY, w: safe.w, h: centerH, shape: 'rect' },
      { x: safe.x, y: safe.y, w: safe.w, h: bandH, shape: 'rect' },
      { x: safe.x, y: safe.y + safe.h - bandH, w: safe.w, h: bandH, shape: 'rect' },
    ];
  }

  if (perimCount === 3) {
    const bandH = Math.max(0.1, Math.min(0.24, safe.h * 0.22));
    const centerH = Math.max(0.1, safe.h - 2 * bandH - 2 * safe.gapY);
    const botW = Math.max(0.05, (safe.w - safe.gapX) / 2);
    return [
      { x: safe.x, y: safe.y + bandH + safe.gapY, w: safe.w, h: centerH, shape: 'rect' },
      { x: safe.x, y: safe.y, w: safe.w, h: bandH, shape: 'rect' },
      { x: safe.x, y: safe.y + safe.h - bandH, w: botW, h: bandH, shape: 'rect' },
      { x: safe.x + botW + safe.gapX, y: safe.y + safe.h - bandH, w: botW, h: bandH, shape: 'rect' },
    ];
  }

  // Full 4-sided rectangular perimeter ring for perimCount >= 4
  // Compute uniform physical frame thickness around the centered hero frame
  const maxBandW = Math.max(0.06, (safe.w - 2 * safe.gapX) * 0.28);
  const maxBandH = Math.max(0.06, (safe.h - 2 * safe.gapY) * 0.28);
  const targetBandPhys = Math.min(safePhysW, safePhysH) * 0.22;
  const bandW = Math.min(maxBandW, Math.max(0.08, targetBandPhys / safe.sheetRatio));
  const bandH = Math.min(maxBandH, Math.max(0.08, targetBandPhys));

  const centerW = Math.max(0.12, safe.w - 2 * bandW - 2 * safe.gapX);
  const midH = Math.max(0.12, safe.h - 2 * bandH - 2 * safe.gapY);
  const centerX = safe.x + bandW + safe.gapX;
  const centerY = safe.y + bandH + safe.gapY;

  // Distribute remaining (perimCount - 4) items proportionally across Top, Right, Bottom, Left
  let topCount = 1;
  let rightCount = 1;
  let bottomCount = 1;
  let leftCount = 1;
  let remaining = perimCount - 4;

  const sideSpanPhys = {
    top: safePhysW,
    bottom: safePhysW,
    left: midH,
    right: midH,
  };

  while (remaining > 0) {
    // Prefer balanced Top/Bottom or Left/Right additions based on average tile span
    const avgTop = sideSpanPhys.top / topCount;
    const avgBot = sideSpanPhys.bottom / bottomCount;
    const avgRight = sideSpanPhys.right / rightCount;
    const avgLeft = sideSpanPhys.left / leftCount;
    const maxAvg = Math.max(avgTop, avgBot, avgRight, avgLeft);

    if (avgTop === maxAvg) {
      topCount++;
    } else if (avgBot === maxAvg) {
      bottomCount++;
    } else if (avgRight === maxAvg) {
      rightCount++;
    } else {
      leftCount++;
    }
    remaining--;
  }

  const rects: Array<{ x: number; y: number; w: number; h: number; shape: 'rect' }> = [
    { x: centerX, y: centerY, w: centerW, h: midH, shape: 'rect' },
  ];

  // Top row (left to right across full safe.w)
  const topTileW = Math.max(0.02, (safe.w - safe.gapX * (topCount - 1)) / topCount);
  for (let i = 0; i < topCount; i++) {
    rects.push({
      x: safe.x + i * (topTileW + safe.gapX),
      y: safe.y,
      w: topTileW,
      h: bandH,
      shape: 'rect',
    });
  }

  // Right column (top to bottom along middle band)
  const rightTileH = Math.max(0.02, (midH - safe.gapY * (rightCount - 1)) / rightCount);
  for (let i = 0; i < rightCount; i++) {
    rects.push({
      x: safe.x + safe.w - bandW,
      y: centerY + i * (rightTileH + safe.gapY),
      w: bandW,
      h: rightTileH,
      shape: 'rect',
    });
  }

  // Bottom row (left to right across full safe.w)
  const botTileW = Math.max(0.02, (safe.w - safe.gapX * (bottomCount - 1)) / bottomCount);
  for (let i = 0; i < bottomCount; i++) {
    rects.push({
      x: safe.x + i * (botTileW + safe.gapX),
      y: safe.y + safe.h - bandH,
      w: botTileW,
      h: bandH,
      shape: 'rect',
    });
  }

  // Left column (top to bottom along middle band)
  const leftTileH = Math.max(0.02, (midH - safe.gapY * (leftCount - 1)) / leftCount);
  for (let i = 0; i < leftCount; i++) {
    rects.push({
      x: safe.x,
      y: centerY + i * (leftTileH + safe.gapY),
      w: bandW,
      h: leftTileH,
      shape: 'rect',
    });
  }

  return rects;
}

/**
 * Adjusts existing tile geometries when tileSpacing changes WITHOUT resetting
 * custom manual positions or proportions. Outer margin-aligned edges stay anchored
 * to the safe area, while interior edges shift symmetrically by half the gap delta.
 */
export function adjustTilesForSpacing(
  tiles: Tile[],
  prevSafe: SafeAreaNormalized,
  nextSafe: SafeAreaNormalized
): Tile[] {
  const dGapX = nextSafe.gapX - prevSafe.gapX;
  const dGapY = nextSafe.gapY - prevSafe.gapY;
  if (Math.abs(dGapX) < 1e-7 && Math.abs(dGapY) < 1e-7) return tiles;

  const edgeTol = 0.004;
  const minSize = 0.02;
  const safeRight = prevSafe.x + prevSafe.w;
  const safeBottom = prevSafe.y + prevSafe.h;
  const nextRightMax = nextSafe.x + nextSafe.w;
  const nextBottomMax = nextSafe.y + nextSafe.h;

  return tiles.map((tile) => {
    if (tile.lockPosition) return tile;

    const left = tile.x;
    const right = tile.x + tile.w;
    const top = tile.y;
    const bottom = tile.y + tile.h;

    const touchesLeft = Math.abs(left - prevSafe.x) <= edgeTol;
    const touchesRight = Math.abs(right - safeRight) <= edgeTol;
    const touchesTop = Math.abs(top - prevSafe.y) <= edgeTol;
    const touchesBottom = Math.abs(bottom - safeBottom) <= edgeTol;

    let newLeft = touchesLeft ? nextSafe.x : left + dGapX / 2;
    let newRight = touchesRight ? nextRightMax : right - dGapX / 2;
    let newTop = touchesTop ? nextSafe.y : top + dGapY / 2;
    let newBottom = touchesBottom ? nextBottomMax : bottom - dGapY / 2;

    if (newRight - newLeft < minSize) {
      const cx = (newLeft + newRight) / 2;
      newLeft = cx - minSize / 2;
      newRight = cx + minSize / 2;
    }
    if (newBottom - newTop < minSize) {
      const cy = (newTop + newBottom) / 2;
      newTop = cy - minSize / 2;
      newBottom = cy + minSize / 2;
    }

    newLeft = Math.max(nextSafe.x, Math.min(nextRightMax - minSize, newLeft));
    newRight = Math.min(nextRightMax, Math.max(newLeft + minSize, newRight));
    newTop = Math.max(nextSafe.y, Math.min(nextBottomMax - minSize, newTop));
    newBottom = Math.min(nextBottomMax, Math.max(newTop + minSize, newBottom));

    return {
      ...tile,
      x: newLeft,
      y: newTop,
      w: newRight - newLeft,
      h: newBottom - newTop,
    };
  });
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
    case 'two-columns':
      geometries = generateTwoColumnsLayout(targetPhotos.length, safe);
      break;
    case 'center-frame':
      geometries = generateCenterFrameLayout(targetPhotos.length, safe);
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
    const styleOverride = prev?.styleOverride ? { ...prev.styleOverride } : undefined;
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
      style: { ...defaultStyle, ...(styleOverride ?? {}) },
      styleOverride,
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

/**
 * Computes Smart Guides & Snap during tile resizing:
 * snaps actively dragged edges to alignment targets AND snaps width/height
 * when matching another tile's dimensions on the sheet.
 */
export function computeResizeSmartGuides(params: {
  activeId: string;
  handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
  bounds: { x: number; y: number; w: number; h: number };
  origBounds: { x: number; y: number; w: number; h: number };
  tiles: Tile[];
  textLayers: TextLayer[];
  safeArea: SafeAreaNormalized;
  lockAspectRatio?: boolean;
  origPhysRatio?: number;
  sheetW?: number;
  sheetH?: number;
  threshold?: number;
}): { snapped: { x: number; y: number; w: number; h: number }; guides: SnapGuide[] } {
  const {
    activeId,
    handle,
    bounds,
    origBounds,
    tiles,
    textLayers,
    safeArea,
    lockAspectRatio = false,
    origPhysRatio = 1,
    sheetW = 1,
    sheetH = 1,
    threshold = 0.012,
  } = params;

  const MIN_SIZE = 0.06;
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

  const peerTiles = tiles.filter((t) => t.id !== activeId);
  for (const t of peerTiles) {
    xTargets.push({ pos: t.x, kind: 'edge' }, { pos: t.x + t.w / 2, kind: 'center' }, { pos: t.x + t.w, kind: 'edge' });
    yTargets.push({ pos: t.y, kind: 'edge' }, { pos: t.y + t.h / 2, kind: 'center' }, { pos: t.y + t.h, kind: 'edge' });
  }
  for (const txt of textLayers) {
    if (txt.id === activeId) continue;
    xTargets.push({ pos: txt.x, kind: 'edge' }, { pos: txt.x + txt.w / 2, kind: 'center' }, { pos: txt.x + txt.w, kind: 'edge' });
    yTargets.push({ pos: txt.y, kind: 'edge' }, { pos: txt.y + txt.h / 2, kind: 'center' }, { pos: txt.y + txt.h, kind: 'edge' });
  }

  let nx = bounds.x;
  let ny = bounds.y;
  let nw = bounds.w;
  let nh = bounds.h;
  const guides: SnapGuide[] = [];

  const anchorRight = origBounds.x + origBounds.w;
  const anchorBottom = origBounds.y + origBounds.h;

  // Horizontal edge or width match snap
  if (handle.includes('w') || handle.includes('e')) {
    let bestXDist = threshold;
    let snappedEdgeX: number | null = null;
    let edgeGuide: SnapGuide | null = null;
    const movingEdge = handle.includes('w') ? nx : nx + nw;

    for (const target of xTargets) {
      const dist = Math.abs(target.pos - movingEdge);
      if (dist < bestXDist) {
        bestXDist = dist;
        snappedEdgeX = target.pos;
        edgeGuide = { axis: 'x', position: target.pos, kind: target.kind };
      }
    }

    // Check equal width match against peer tiles
    let bestWDist = threshold;
    let matchedPeerW: Tile | null = null;
    for (const peer of peerTiles) {
      const dist = Math.abs(peer.w - nw);
      if (dist < bestWDist) {
        bestWDist = dist;
        matchedPeerW = peer;
      }
    }

    // Prefer equal-width snap if closer or if no edge snap occurred
    if (matchedPeerW && (bestWDist <= bestXDist || snappedEdgeX === null)) {
      nw = Math.max(MIN_SIZE, matchedPeerW.w);
      if (handle.includes('w')) {
        nx = Math.max(0, anchorRight - nw);
      }
      guides.push({
        axis: 'x',
        position: nx,
        kind: 'size-match',
        activeRect: { x: nx, y: ny, w: nw, h: nh },
        matchRect: { x: matchedPeerW.x, y: matchedPeerW.y, w: matchedPeerW.w, h: matchedPeerW.h },
        label: 'W =',
      });
    } else if (snappedEdgeX !== null && edgeGuide) {
      if (handle.includes('w')) {
        const clampedX = Math.max(0, Math.min(anchorRight - MIN_SIZE, snappedEdgeX));
        nw = anchorRight - clampedX;
        nx = clampedX;
      } else {
        nw = Math.max(MIN_SIZE, Math.min(1 - nx, snappedEdgeX - nx));
      }
      guides.push(edgeGuide);
    }
  }

  // Vertical edge or height match snap
  if (handle.includes('n') || handle.includes('s')) {
    let bestYDist = threshold;
    let snappedEdgeY: number | null = null;
    let edgeGuide: SnapGuide | null = null;
    const movingEdge = handle.includes('n') ? ny : ny + nh;

    for (const target of yTargets) {
      const dist = Math.abs(target.pos - movingEdge);
      if (dist < bestYDist) {
        bestYDist = dist;
        snappedEdgeY = target.pos;
        edgeGuide = { axis: 'y', position: target.pos, kind: target.kind };
      }
    }

    let bestHDist = threshold;
    let matchedPeerH: Tile | null = null;
    for (const peer of peerTiles) {
      const dist = Math.abs(peer.h - nh);
      if (dist < bestHDist) {
        bestHDist = dist;
        matchedPeerH = peer;
      }
    }

    if (matchedPeerH && (bestHDist <= bestYDist || snappedEdgeY === null)) {
      nh = Math.max(MIN_SIZE, matchedPeerH.h);
      if (handle.includes('n')) {
        ny = Math.max(0, anchorBottom - nh);
      }
      guides.push({
        axis: 'y',
        position: ny,
        kind: 'size-match',
        activeRect: { x: nx, y: ny, w: nw, h: nh },
        matchRect: { x: matchedPeerH.x, y: matchedPeerH.y, w: matchedPeerH.w, h: matchedPeerH.h },
        label: 'H =',
      });
    } else if (snappedEdgeY !== null && edgeGuide) {
      if (handle.includes('n')) {
        const clampedY = Math.max(0, Math.min(anchorBottom - MIN_SIZE, snappedEdgeY));
        nh = anchorBottom - clampedY;
        ny = clampedY;
      } else {
        nh = Math.max(MIN_SIZE, Math.min(1 - ny, snappedEdgeY - ny));
      }
      guides.push(edgeGuide);
    }
  }

  if (lockAspectRatio && sheetW > 0 && sheetH > 0 && origPhysRatio > 0) {
    if (handle === 'n' || handle === 's') {
      nw = ((nh * sheetH) * origPhysRatio) / sheetW;
    } else {
      nh = ((nw * sheetW) / origPhysRatio) / sheetH;
    }
  }

  // Refresh activeRect on any size-match guides after final bounds settle
  for (const g of guides) {
    if (g.kind === 'size-match') {
      g.activeRect = { x: nx, y: ny, w: nw, h: nh };
    }
  }

  return {
    snapped: { x: nx, y: ny, w: nw, h: nh },
    guides,
  };
}

/**
 * Updates linked text layers so each keeps its relative (dx, dy) offset
 * whenever its target tile moves on the sheet. Unlinks cleanly if tile is deleted.
 */
export function syncLinkedTextLayers(
  prevTiles: Tile[],
  nextTiles: Tile[],
  textLayers: TextLayer[]
): TextLayer[] {
  if (textLayers.length === 0) return textLayers;
  const prevMap = new Map(prevTiles.map((t) => [t.id, t]));
  const nextMap = new Map(nextTiles.map((t) => [t.id, t]));

  return textLayers.map((layer) => {
    if (!layer.linkedTileId) return layer;
    const prevTile = prevMap.get(layer.linkedTileId);
    const nextTile = nextMap.get(layer.linkedTileId);
    if (!nextTile) {
      return { ...layer, linkedTileId: null };
    }
    if (!prevTile) return layer;
    const dx = nextTile.x - prevTile.x;
    const dy = nextTile.y - prevTile.y;
    if (Math.abs(dx) < 1e-7 && Math.abs(dy) < 1e-7) return layer;
    return {
      ...layer,
      x: Math.max(0, Math.min(1 - layer.w, layer.x + dx)),
      y: Math.max(0, Math.min(1 - layer.h, layer.y + dy)),
    };
  });
}

/**
 * Reorders pages array immutably from `fromIndex` to `toIndex`.
 */
export function reorderPages<T>(pages: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= pages.length ||
    toIndex >= pages.length ||
    fromIndex === toIndex
  ) {
    return pages;
  }
  const next = [...pages];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Removes unlocked tiles matching `tileIdsToRemove` WITHOUT recalculating or shifting
 * any remaining tiles, leaving an empty space where deleted tiles stood.
 */
export function removeTilesFromPage<
  T extends {
    photoIds: string[];
    tiles: Tile[];
    textLayers: TextLayer[];
  }
>(page: T, tileIdsToRemove: Set<string>): T {
  const removed = page.tiles.filter(
    (t) => tileIdsToRemove.has(t.id) && !t.lockPosition
  );
  if (removed.length === 0) return page;

  const actualRemovedIds = new Set(removed.map((t) => t.id));
  const nextTiles = page.tiles.filter((t) => !actualRemovedIds.has(t.id));
  const stillUsedImageIds = new Set(
    nextTiles.map((t) => t.imageId).filter((id): id is string => Boolean(id))
  );
  const removedImageIds = new Set(
    removed.map((t) => t.imageId).filter((id): id is string => Boolean(id))
  );
  const nextPhotoIds = page.photoIds.filter(
    (id) => !removedImageIds.has(id) || stillUsedImageIds.has(id)
  );

  return {
    ...page,
    photoIds: nextPhotoIds,
    tiles: nextTiles,
    textLayers: syncLinkedTextLayers(page.tiles, nextTiles, page.textLayers),
  };
}

/**
 * Removes tiles referencing any of `imageIdsToRemove` WITHOUT recalculating or shifting
 * any remaining tiles on the page.
 */
export function removeImagesFromPage<
  T extends {
    photoIds: string[];
    tiles: Tile[];
    textLayers: TextLayer[];
  }
>(page: T, imageIdsToRemove: Set<string>): T {
  const hasPhoto = page.photoIds.some((id) => imageIdsToRemove.has(id));
  const hasTile = page.tiles.some((t) => Boolean(t.imageId && imageIdsToRemove.has(t.imageId)));
  if (!hasPhoto && !hasTile) return page;

  const nextPhotoIds = page.photoIds.filter((id) => !imageIdsToRemove.has(id));
  const nextTiles = page.tiles.filter(
    (t) => !t.imageId || !imageIdsToRemove.has(t.imageId)
  );

  return {
    ...page,
    photoIds: nextPhotoIds,
    tiles: nextTiles,
    textLayers: syncLinkedTextLayers(page.tiles, nextTiles, page.textLayers),
  };
}

export const WORKSPACE_ZOOM_MIN = 0.25;
export const WORKSPACE_ZOOM_MAX = 4.0;
export const TILE_IMAGE_ZOOM_MIN = 0.1;
export const TILE_IMAGE_ZOOM_MAX = 4.0;

export function clampWorkspaceZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(WORKSPACE_ZOOM_MIN, Math.min(WORKSPACE_ZOOM_MAX, Math.round(zoom * 1000) / 1000));
}

export function clampTileImageZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(TILE_IMAGE_ZOOM_MIN, Math.min(TILE_IMAGE_ZOOM_MAX, Math.round(zoom * 1000) / 1000));
}

export function stepWorkspaceZoom(currentZoom: number, delta: number): number {
  const stepped = Math.round((currentZoom + delta) * 20) / 20;
  return clampWorkspaceZoom(stepped);
}

/**
 * Computes the new sheet panOffset so that the point at `(relX, relY)` from the
 * workspace center stays stationary under the pointer when zooming from `prevZoom` to `nextZoom`.
 */
export function computeZoomPanOffset(params: {
  panOffset: { x: number; y: number };
  prevZoom: number;
  nextZoom: number;
  relX: number;
  relY: number;
}): { x: number; y: number } {
  const { panOffset, prevZoom, nextZoom, relX, relY } = params;
  if (prevZoom <= 0 || nextZoom <= 0) return panOffset;
  const ratio = nextZoom / prevZoom;
  return {
    x: relX - (relX - panOffset.x) * ratio,
    y: relY - (relY - panOffset.y) * ratio,
  };
}


