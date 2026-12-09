import type {
  BleedMm,
  CustomPaperSize,
  CustomUnit,
  DpiOption,
  ImageAsset,
  Orientation,
  PaperFormat,
  Tile,
  TileImageTransform,
  WatermarkConfig,
} from '../types/tessera';

export const ISO_PAPER_MM: Record<Exclude<PaperFormat, 'Custom'>, { w: number; h: number }> = {
  A0: { w: 841, h: 1189 },
  A1: { w: 594, h: 841 },
  A2: { w: 420, h: 594 },
  A3: { w: 297, h: 420 },
  A4: { w: 210, h: 297 },
  A5: { w: 148, h: 210 },
};

const MM_PER_INCH = 25.4;
const PT_PER_INCH = 72;

export function unitToMm(value: number, unit: CustomUnit, dpi: DpiOption): number {
  const safeVal = Math.max(0.001, Number.isFinite(value) ? value : 1);
  switch (unit) {
    case 'mm':
      return safeVal;
    case 'cm':
      return safeVal * 10;
    case 'm':
      return safeVal * 1000;
    case 'in':
      return safeVal * MM_PER_INCH;
    case 'px':
      return (safeVal / dpi) * MM_PER_INCH;
  }
}

export function mmToUnit(mm: number, unit: CustomUnit, dpi: DpiOption): number {
  switch (unit) {
    case 'mm':
      return mm;
    case 'cm':
      return mm / 10;
    case 'm':
      return mm / 1000;
    case 'in':
      return mm / MM_PER_INCH;
    case 'px':
      return (mm / MM_PER_INCH) * dpi;
  }
}

export function convertUnitValue(
  value: number,
  fromUnit: CustomUnit,
  toUnit: CustomUnit,
  dpi: DpiOption
): number {
  if (fromUnit === toUnit) return value;
  const mm = unitToMm(value, fromUnit, dpi);
  const raw = mmToUnit(mm, toUnit, dpi);
  if (toUnit === 'px') return Math.max(1, Math.round(raw));
  if (toUnit === 'm') return Number(raw.toFixed(4));
  if (toUnit === 'in' || toUnit === 'cm') return Number(raw.toFixed(2));
  return Number(raw.toFixed(1));
}

export function getPaperDimensionsMm(
  format: PaperFormat,
  orientation: Orientation,
  customSize?: CustomPaperSize,
  dpi: DpiOption = 300
): { widthMm: number; heightMm: number } {
  if (format === 'Custom') {
    const cs = customSize || { width: 210, height: 297, unit: 'mm' as const };
    const wMm = Math.max(5, unitToMm(cs.width, cs.unit, dpi));
    const hMm = Math.max(5, unitToMm(cs.height, cs.unit, dpi));
    return {
      widthMm: Number(wMm.toFixed(2)),
      heightMm: Number(hMm.toFixed(2)),
    };
  }
  const base = ISO_PAPER_MM[format];
  if (orientation === 'landscape') {
    return { widthMm: base.h, heightMm: base.w };
  }
  return { widthMm: base.w, heightMm: base.h };
}

export function mmToPixels(mm: number, dpi: DpiOption): number {
  return Math.round((mm / MM_PER_INCH) * dpi);
}

export function mmToPdfPoints(mm: number): number {
  return (mm / MM_PER_INCH) * PT_PER_INCH;
}

export function getSheetPixelDimensions(
  format: PaperFormat,
  orientation: Orientation,
  dpi: DpiOption,
  bleedMm: BleedMm = 0,
  customSize?: CustomPaperSize
): {
  trimWidthPx: number;
  trimHeightPx: number;
  totalWidthPx: number;
  totalHeightPx: number;
  bleedPx: number;
} {
  let trimWidthPx: number;
  let trimHeightPx: number;

  if (format === 'Custom' && customSize?.unit === 'px') {
    trimWidthPx = Math.max(10, Math.round(customSize.width));
    trimHeightPx = Math.max(10, Math.round(customSize.height));
  } else {
    const { widthMm, heightMm } = getPaperDimensionsMm(format, orientation, customSize, dpi);
    trimWidthPx = mmToPixels(widthMm, dpi);
    trimHeightPx = mmToPixels(heightMm, dpi);
  }

  const bleedPx = mmToPixels(bleedMm, dpi);
  return {
    trimWidthPx,
    trimHeightPx,
    totalWidthPx: trimWidthPx + bleedPx * 2,
    totalHeightPx: trimHeightPx + bleedPx * 2,
    bleedPx,
  };
}

/**
 * Converts logical 0-100px margin/spacing sliders into normalized 0..1 sheet ratios
 * using a consistent 72-DPI reference baseline.
 */
export function logicalPxToNormalized(
  logicalPx: number,
  sheetWidthPxAt72: number,
  sheetHeightPxAt72: number
): { normX: number; normY: number } {
  const refScale = Math.max(595, Math.min(sheetWidthPxAt72, sheetHeightPxAt72));
  return {
    normX: logicalPx / sheetWidthPxAt72,
    normY: logicalPx / sheetHeightPxAt72,
    ...(refScale ? {} : {}),
  };
}

export interface LowResCheckResult {
  isLowRes: boolean;
  requiredWidthPx: number;
  requiredHeightPx: number;
  scaleFactor: number; // > 1 means enlarged beyond native resolution
}

export function checkTileResolution(
  tile: Tile,
  asset: ImageAsset | undefined,
  format: PaperFormat,
  orientation: Orientation,
  dpi: DpiOption,
  customSize?: CustomPaperSize
): LowResCheckResult {
  if (!asset || !asset.naturalWidth || !asset.naturalHeight) {
    return { isLowRes: false, requiredWidthPx: 0, requiredHeightPx: 0, scaleFactor: 1 };
  }

  const { trimWidthPx, trimHeightPx } = getSheetPixelDimensions(
    format,
    orientation,
    dpi,
    0,
    customSize
  );
  const tileW = Math.max(1, tile.w * trimWidthPx);
  const tileH = Math.max(1, tile.h * trimHeightPx);

  const isRotated90 = tile.transform.rotation === 90 || tile.transform.rotation === 270;
  const imgW = isRotated90 ? asset.naturalHeight : asset.naturalWidth;
  const imgH = isRotated90 ? asset.naturalWidth : asset.naturalHeight;

  const imgRatio = imgW / imgH;
  const tileRatio = tileW / tileH;

  let baseDrawW: number;
  let baseDrawH: number;
  if (tile.transform.fitMode === 'fill') {
    if (imgRatio > tileRatio) {
      baseDrawH = tileH;
      baseDrawW = tileH * imgRatio;
    } else {
      baseDrawW = tileW;
      baseDrawH = tileW / imgRatio;
    }
  } else {
    if (imgRatio > tileRatio) {
      baseDrawW = tileW;
      baseDrawH = tileW / imgRatio;
    } else {
      baseDrawH = tileH;
      baseDrawW = tileH * imgRatio;
    }
  }

  const zoom = Math.max(0.1, tile.transform.zoom || 1);
  const requiredWidthPx = Math.round(baseDrawW * zoom);
  const requiredHeightPx = Math.round(baseDrawH * zoom);

  const scaleX = requiredWidthPx / imgW;
  const scaleY = requiredHeightPx / imgH;
  const scaleFactor = Math.max(scaleX, scaleY);

  return {
    isLowRes: scaleFactor > 1.05, // > 5% upscaling triggers low-resolution warning
    requiredWidthPx,
    requiredHeightPx,
    scaleFactor,
  };
}

export interface TileImageDrawBox {
  rawW: number;
  rawH: number;
  drawW: number;
  drawH: number;
  cx: number;
  cy: number;
  isRot90: boolean;
}

export function computeTileImageDrawBox(
  tileX: number,
  tileY: number,
  tileW: number,
  tileH: number,
  naturalWidth: number,
  naturalHeight: number,
  transform: TileImageTransform
): TileImageDrawBox {
  const isRot90 = transform.rotation === 90 || transform.rotation === 270;
  const imgW = isRot90 ? naturalHeight : naturalWidth;
  const imgH = isRot90 ? naturalWidth : naturalHeight;
  const imgRatio = Math.max(1, imgW) / Math.max(1, imgH);
  const tileRatio = Math.max(1, tileW) / Math.max(1, tileH);

  let drawW: number;
  let drawH: number;
  if (transform.fitMode === 'fill') {
    if (imgRatio > tileRatio) {
      drawH = tileH;
      drawW = tileH * imgRatio;
    } else {
      drawW = tileW;
      drawH = tileW / imgRatio;
    }
  } else {
    if (imgRatio > tileRatio) {
      drawW = tileW;
      drawH = tileW / imgRatio;
    } else {
      drawH = tileH;
      drawW = tileH * imgRatio;
    }
  }

  const cx = tileX + tileW / 2 + transform.panX * tileW * 0.5;
  const cy = tileY + tileH / 2 + transform.panY * tileH * 0.5;
  const rawW = isRot90 ? drawH : drawW;
  const rawH = isRot90 ? drawW : drawH;

  return { rawW, rawH, drawW, drawH, cx, cy, isRot90 };
}

export function isWatermarkVisibleOnPage(
  wm: WatermarkConfig | undefined,
  pageId: string
): boolean {
  if (!wm || !wm.enabled || !wm.imageSrc) return false;
  if (wm.applyToAllPages) return true;
  return !wm.pageId || wm.pageId === pageId;
}

export function computeWatermarkRect(
  wm: WatermarkConfig,
  sheetW: number,
  sheetH: number
): { x: number; y: number; w: number; h: number } {
  const natW = Math.max(1, wm.naturalWidth || 200);
  const natH = Math.max(1, wm.naturalHeight || 200);
  const ar = natW / natH;
  const scale = Math.max(3, Math.min(80, wm.scalePercent || 18)) / 100;
  let w = Math.max(12, sheetW * scale);
  let h = w / ar;
  if (h > sheetH * 0.85) {
    h = sheetH * 0.85;
    w = h * ar;
  }

  const pad = Math.min(sheetW, sheetH) * 0.04;
  let x = 0;
  let y = 0;

  switch (wm.position) {
    case 'top-left':
      x = pad;
      y = pad;
      break;
    case 'top-right':
      x = sheetW - pad - w;
      y = pad;
      break;
    case 'bottom-left':
      x = pad;
      y = sheetH - pad - h;
      break;
    case 'center':
      x = (sheetW - w) / 2;
      y = (sheetH - h) / 2;
      break;
    case 'custom':
      x = Math.max(0, Math.min(sheetW - w, wm.x * sheetW - w / 2));
      y = Math.max(0, Math.min(sheetH - h, wm.y * sheetH - h / 2));
      break;
    case 'bottom-right':
    default:
      x = sheetW - pad - w;
      y = sheetH - pad - h;
      break;
  }

  return { x, y, w, h };
}

export function hexToRgba(hex: string, opacityPercent: number = 100): string {
  const alpha = Math.max(0, Math.min(1, opacityPercent / 100));
  const raw = (hex || '#ffffff').trim();
  if (!raw.startsWith('#')) {
    return raw;
  }
  const clean = raw.slice(1);
  let r = 255;
  let g = 255;
  let b = 255;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 0;
    g = parseInt(clean[1] + clean[1], 16) || 0;
    b = parseInt(clean[2] + clean[2], 16) || 0;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) || 0;
    g = parseInt(clean.slice(2, 4), 16) || 0;
    b = parseInt(clean.slice(4, 6), 16) || 0;
  }
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`;
}

