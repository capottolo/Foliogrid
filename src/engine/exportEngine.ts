import { PDFDocument, rgb } from 'pdf-lib';
import * as UTIF from 'utif';
import type {
  BackgroundConfig,
  ExportFormat,
  ImageAsset,
  Page,
  ProjectDocument,
  ProjectSettings,
  TextLayer,
  Tile,
  TileStyle,
} from '../types/tessera';
import { resolveTileStyle } from './layoutEngine';
import {
  computeTileImageDrawBox,
  computeWatermarkRect,
  getPaperDimensionsMm,
  getSheetPixelDimensions,
  hexToRgba,
  isWatermarkVisibleOnPage,
  mmToPdfPoints,
} from './paperMetrics';

async function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src.slice(0, 64)}`));
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius <= 0) {
    ctx.rect(x, y, w, h);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function paintBackground(
  ctx: CanvasRenderingContext2D,
  bg: BackgroundConfig,
  width: number,
  height: number,
  forceOpaqueForJpg = false
) {
  if (bg.type === 'transparent') {
    if (forceOpaqueForJpg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.clearRect(0, 0, width, height);
    }
    return;
  }

  if (bg.type === 'solid') {
    ctx.fillStyle = bg.solidColor || '#ffffff';
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const stops = bg.gradientStops.length >= 2 ? bg.gradientStops : ['#f8fafc', '#cbd5e1'];
  if (bg.gradientKind === 'radial') {
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.hypot(width, height) / 2;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    stops.forEach((col, i) => grad.addColorStop(i / (stops.length - 1), col));
    ctx.fillStyle = grad;
  } else {
    const rad = ((bg.gradientAngle - 90) * Math.PI) / 180;
    const dx = Math.cos(rad) * width * 0.5;
    const dy = Math.sin(rad) * height * 0.5;
    const cx = width / 2;
    const cy = height / 2;
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    stops.forEach((col, i) => grad.addColorStop(i / (stops.length - 1), col));
    ctx.fillStyle = grad;
  }
  ctx.fillRect(0, 0, width, height);
}

function paintTile(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  img: HTMLImageElement | undefined,
  trimW: number,
  trimH: number,
  offsetX: number,
  offsetY: number,
  dpiScale: number,
  defaultStyle?: TileStyle
) {
  const effStyle = defaultStyle ? resolveTileStyle(tile, defaultStyle) : tile.style;
  const x = offsetX + tile.x * trimW;
  const y = offsetY + tile.y * trimH;
  const w = tile.w * trimW;
  const h = tile.h * trimH;

  ctx.save();

  const buildClip = () => {
    if (tile.shape === 'circle') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.closePath();
    } else {
      drawRoundedRectPath(ctx, x, y, w, h, effStyle.cornerRadius * dpiScale);
    }
  };

  if (effStyle.shadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 16 * dpiScale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 6 * dpiScale;
    buildClip();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.06)';
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  buildClip();
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const box = computeTileImageDrawBox(
      x,
      y,
      w,
      h,
      img.naturalWidth,
      img.naturalHeight,
      tile.transform
    );
    ctx.translate(box.cx, box.cy);
    ctx.rotate((tile.transform.rotation * Math.PI) / 180);
    ctx.scale(
      (tile.transform.flipH ? -1 : 1) * tile.transform.zoom,
      (tile.transform.flipV ? -1 : 1) * tile.transform.zoom
    );
    ctx.drawImage(img, -box.rawW / 2, -box.rawH / 2, box.rawW, box.rawH);
  } else {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();

  if (effStyle.borderWidth > 0) {
    buildClip();
    ctx.strokeStyle = effStyle.borderColor || '#ffffff';
    ctx.lineWidth = effStyle.borderWidth * dpiScale;
    ctx.stroke();
  }

  ctx.restore();
}

function paintTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  trimW: number,
  trimH: number,
  offsetX: number,
  offsetY: number,
  dpiScale: number
) {
  const x = offsetX + layer.x * trimW;
  const y = offsetY + layer.y * trimH;
  const w = layer.w * trimW;
  const h = layer.h * trimH;

  ctx.save();
  if (layer.hasBackground) {
    const bgRadius = Math.max(0, (layer.borderRadius ?? 0) * dpiScale);
    drawRoundedRectPath(ctx, x, y, w, h, bgRadius);
    ctx.fillStyle = hexToRgba(layer.backgroundColor || '#ffffff', layer.backgroundOpacity ?? 100);
    ctx.fill();
  }

  const scaledFontSize = Math.max(8, layer.fontSize * dpiScale);
  const weight = layer.bold ? '700' : '400';
  const style = layer.italic ? 'italic' : 'normal';
  ctx.font = `${style} ${weight} ${scaledFontSize}px "${layer.fontFamily}", sans-serif`;
  ctx.fillStyle = layer.color || '#0f172a';
  ctx.textBaseline = 'middle';
  ctx.textAlign = layer.align;

  const pad = 10 * dpiScale;
  const lines = layer.text.split('\n');
  const lineHeight = scaledFontSize * 1.25;
  const totalTextH = lines.length * lineHeight;

  if (layer.vertical) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(Math.PI / 2);
    const startY = -totalTextH / 2 + lineHeight / 2;
    const anchorX =
      layer.align === 'left' ? -h / 2 + pad : layer.align === 'right' ? h / 2 - pad : 0;
    lines.forEach((line, idx) => {
      ctx.fillText(line, anchorX, startY + idx * lineHeight, Math.max(10, h - pad * 2));
    });
  } else {
    const startY = y + h / 2 - totalTextH / 2 + lineHeight / 2;
    const anchorX =
      layer.align === 'left' ? x + pad : layer.align === 'right' ? x + w - pad : x + w / 2;

    lines.forEach((line, idx) => {
      ctx.fillText(line, anchorX, startY + idx * lineHeight, Math.max(10, w - pad * 2));
    });
  }
  ctx.restore();
}

function paintCropMarks(
  ctx: CanvasRenderingContext2D,
  bleedPx: number,
  trimW: number,
  trimH: number,
  dpiScale: number
) {
  if (bleedPx <= 0) return;
  const markLen = Math.max(10 * dpiScale, bleedPx * 0.75);
  const offset = 2 * dpiScale;
  ctx.save();
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(1, 0.8 * dpiScale);

  const corners = [
    { cx: bleedPx, cy: bleedPx, sx: -1, sy: -1 },
    { cx: bleedPx + trimW, cy: bleedPx, sx: 1, sy: -1 },
    { cx: bleedPx, cy: bleedPx + trimH, sx: -1, sy: 1 },
    { cx: bleedPx + trimW, cy: bleedPx + trimH, sx: 1, sy: 1 },
  ];

  for (const c of corners) {
    ctx.beginPath();
    ctx.moveTo(c.cx + c.sx * offset, c.cy);
    ctx.lineTo(c.cx + c.sx * (offset + markLen), c.cy);
    ctx.moveTo(c.cx, c.cy + c.sy * offset);
    ctx.lineTo(c.cx, c.cy + c.sy * (offset + markLen));
    ctx.stroke();
  }
  ctx.restore();
}

async function paintWatermark(
  ctx: CanvasRenderingContext2D,
  settings: ProjectSettings,
  pageId: string,
  trimW: number,
  trimH: number,
  offsetX: number,
  offsetY: number
) {
  const wm = settings.watermark;
  if (!isWatermarkVisibleOnPage(wm, pageId) || !wm.imageSrc) return;
  try {
    const img = await loadHtmlImage(wm.imageSrc);
    const rect = computeWatermarkRect(wm, trimW, trimH);
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, wm.opacityPercent / 100));
    ctx.drawImage(img, offsetX + rect.x, offsetY + rect.y, rect.w, rect.h);
    ctx.restore();
  } catch {
    // skip broken watermark image gracefully
  }
}

export async function renderPageToCanvas(
  page: Page,
  settings: ProjectSettings,
  assets: ImageAsset[],
  options?: { forceOpaque?: boolean; includeCropMarks?: boolean }
): Promise<HTMLCanvasElement> {
  const { trimWidthPx, trimHeightPx, totalWidthPx, totalHeightPx, bleedPx } =
    getSheetPixelDimensions(
      settings.paperFormat,
      settings.orientation,
      settings.dpi,
      settings.bleedMm,
      settings.customSize
    );

  const canvas = document.createElement('canvas');
  canvas.width = totalWidthPx;
  canvas.height = totalHeightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D Canvas context unavailable');

  const dpiScale = settings.dpi / 72;

  // Preload all referenced images
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const loadedImages = new Map<string, HTMLImageElement>();
  await Promise.all(
    page.tiles.map(async (tile) => {
      if (!tile.imageId || loadedImages.has(tile.imageId)) return;
      const asset = assetMap.get(tile.imageId);
      if (asset?.src) {
        try {
          loadedImages.set(tile.imageId, await loadHtmlImage(asset.src));
        } catch {
          // fallback solid tile
        }
      }
    })
  );

  paintBackground(ctx, settings.background, totalWidthPx, totalHeightPx, options?.forceOpaque);

  // Behind-tiles text layers
  for (const layer of page.textLayers.filter((l) => l.zOrder === 'behind-tiles')) {
    paintTextLayer(ctx, layer, trimWidthPx, trimHeightPx, bleedPx, bleedPx, dpiScale);
  }

  // Tiles
  for (const tile of page.tiles) {
    const img = tile.imageId ? loadedImages.get(tile.imageId) : undefined;
    paintTile(
      ctx,
      tile,
      img,
      trimWidthPx,
      trimHeightPx,
      bleedPx,
      bleedPx,
      dpiScale,
      settings.defaultTileStyle
    );
  }

  // Above-tiles text layers
  for (const layer of page.textLayers.filter((l) => l.zOrder === 'above-tiles')) {
    paintTextLayer(ctx, layer, trimWidthPx, trimHeightPx, bleedPx, bleedPx, dpiScale);
  }

  // Watermark / Logo overlay
  await paintWatermark(ctx, settings, page.id, trimWidthPx, trimHeightPx, bleedPx, bleedPx);

  if ((options?.includeCropMarks ?? true) && settings.cropMarks) {
    paintCropMarks(ctx, bleedPx, trimWidthPx, trimHeightPx, dpiScale);
  }

  return canvas;
}

async function triggerBlobDownload(blob: Blob, filename: string, extension: string) {
  if (typeof window !== 'undefined' && window.electronAPI?.saveExport) {
    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64Data = btoa(binary);
    await window.electronAPI.saveExport({
      suggestedName: filename,
      base64Data,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportProject(
  doc: ProjectDocument,
  format: ExportFormat,
  onProgress?: (percent: number, label: string) => void
): Promise<void> {
  const safeBaseName = (doc.name || 'foliogrid-collage').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
  const totalPages = doc.pages.length;

  if (format === 'jpg' || format === 'png') {
    const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
    for (let i = 0; i < totalPages; i++) {
      const page = doc.pages[i];
      onProgress?.(Math.round(((i + 0.3) / totalPages) * 100), `Rendering page ${i + 1} of ${totalPages}...`);
      const canvas = await renderPageToCanvas(page, doc.settings, doc.assets, {
        forceOpaque: format === 'jpg',
        includeCropMarks: true,
      });
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))),
          mime,
          format === 'jpg' ? 0.95 : undefined
        );
      });
      const suffix = totalPages > 1 ? `-page-${i + 1}` : '';
      await triggerBlobDownload(blob, `${safeBaseName}${suffix}.${format}`, format);
    }
    onProgress?.(100, 'Export complete');
    return;
  }

  if (format === 'pdf') {
    const pdfDoc = await PDFDocument.create();
    const { widthMm, heightMm } = getPaperDimensionsMm(
      doc.settings.paperFormat,
      doc.settings.orientation,
      doc.settings.customSize,
      doc.settings.dpi
    );
    const bleedMm = doc.settings.bleedMm;
    const totalWpt = mmToPdfPoints(widthMm + bleedMm * 2);
    const totalHpt = mmToPdfPoints(heightMm + bleedMm * 2);
    const bleedPt = mmToPdfPoints(bleedMm);
    const trimWpt = mmToPdfPoints(widthMm);
    const trimHpt = mmToPdfPoints(heightMm);

    for (let i = 0; i < totalPages; i++) {
      const page = doc.pages[i];
      onProgress?.(Math.round(((i + 0.4) / totalPages) * 100), `Building PDF page ${i + 1} of ${totalPages}...`);
      const canvas = await renderPageToCanvas(page, doc.settings, doc.assets, {
        forceOpaque: doc.settings.background.type !== 'transparent',
        includeCropMarks: false, // We draw crisp vector crop marks in PDF coordinates below
      });
      const pngBytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        canvas.toBlob(async (b) => {
          if (!b) return reject(new Error('PNG buffer failed'));
          resolve(await b.arrayBuffer());
        }, 'image/png');
      });
      const embeddedPng = await pdfDoc.embedPng(pngBytes);
      const pdfPage = pdfDoc.addPage([totalWpt, totalHpt]);
      pdfPage.drawImage(embeddedPng, {
        x: 0,
        y: 0,
        width: totalWpt,
        height: totalHpt,
      });

      // Vector crop marks if enabled
      if (doc.settings.cropMarks) {
        const markLen = Math.max(8, bleedPt > 0 ? bleedPt * 0.75 : 10);
        const offset = 2;
        const corners = [
          { cx: bleedPt, cy: bleedPt, sx: -1, sy: -1 },
          { cx: bleedPt + trimWpt, cy: bleedPt, sx: 1, sy: -1 },
          { cx: bleedPt, cy: bleedPt + trimHpt, sx: -1, sy: 1 },
          { cx: bleedPt + trimWpt, cy: bleedPt + trimHpt, sx: 1, sy: 1 },
        ];
        for (const c of corners) {
          pdfPage.drawLine({
            start: { x: c.cx + c.sx * offset, y: c.cy },
            end: { x: c.cx + c.sx * (offset + markLen), y: c.cy },
            thickness: 0.75,
            color: rgb(0, 0, 0),
          });
          pdfPage.drawLine({
            start: { x: c.cx, y: c.cy + c.sy * offset },
            end: { x: c.cx, y: c.cy + c.sy * (offset + markLen) },
            thickness: 0.75,
            color: rgb(0, 0, 0),
          });
        }
      }
    }

    const pdfBytes = await pdfDoc.save();
    await triggerBlobDownload(
      new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
      `${safeBaseName}.pdf`,
      'pdf'
    );
    onProgress?.(100, 'PDF export complete');
    return;
  }

  // Multi-layer / multi-page TIFF using UTIF.js
  if (format === 'tif') {
    const { trimWidthPx, trimHeightPx, totalWidthPx, totalHeightPx, bleedPx } =
      getSheetPixelDimensions(
        doc.settings.paperFormat,
        doc.settings.orientation,
        doc.settings.dpi,
        doc.settings.bleedMm,
        doc.settings.customSize
      );
    const dpiScale = doc.settings.dpi / 72;
    const assetMap = new Map(doc.assets.map((a) => [a.id, a]));
    const allIfds: Array<Record<string, unknown>> = [];

    const makeIfdFromCanvas = (c: HTMLCanvasElement, pageDesc: string) => {
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Canvas context missing');
      const imgData = ctx.getImageData(0, 0, c.width, c.height);
      const buf = UTIF.encodeImage(imgData.data, c.width, c.height, {
        t270: [pageDesc],
        t282: [[doc.settings.dpi, 1]],
        t283: [[doc.settings.dpi, 1]],
        t296: [2], // inch
      });
      const decoded = UTIF.decode(buf);
      return decoded[0];
    };

    for (let pIdx = 0; pIdx < totalPages; pIdx++) {
      const page = doc.pages[pIdx];
      onProgress?.(Math.round(((pIdx + 0.2) / totalPages) * 100), `Encoding TIFF layers for page ${pIdx + 1}...`);

      // 1. Full composite IFD for standard preview compatibility
      const compCanvas = await renderPageToCanvas(page, doc.settings, doc.assets);
      allIfds.push(makeIfdFromCanvas(compCanvas, `Page ${pIdx + 1} - Composite`));

      // 2. Separate Background IFD
      const bgCanvas = document.createElement('canvas');
      bgCanvas.width = totalWidthPx;
      bgCanvas.height = totalHeightPx;
      const bgCtx = bgCanvas.getContext('2d');
      if (bgCtx) {
        paintBackground(bgCtx, doc.settings.background, totalWidthPx, totalHeightPx, false);
        allIfds.push(makeIfdFromCanvas(bgCanvas, `Page ${pIdx + 1} - Background`));
      }

      // 3. Individual Tile Layer IFDs
      for (let tIdx = 0; tIdx < page.tiles.length; tIdx++) {
        const tile = page.tiles[tIdx];
        const tileCanvas = document.createElement('canvas');
        tileCanvas.width = totalWidthPx;
        tileCanvas.height = totalHeightPx;
        const tileCtx = tileCanvas.getContext('2d');
        if (!tileCtx) continue;
        const asset = tile.imageId ? assetMap.get(tile.imageId) : undefined;
        let img: HTMLImageElement | undefined;
        if (asset?.src) {
          try {
            img = await loadHtmlImage(asset.src);
          } catch {
            img = undefined;
          }
        }
        paintTile(
          tileCtx,
          tile,
          img,
          trimWidthPx,
          trimHeightPx,
          bleedPx,
          bleedPx,
          dpiScale,
          doc.settings.defaultTileStyle
        );
        allIfds.push(makeIfdFromCanvas(tileCanvas, `Page ${pIdx + 1} - Tile ${tIdx + 1}`));
      }

      // 4. Separate Text Overlay IFD (if any text exists)
      if (page.textLayers.length > 0) {
        const txtCanvas = document.createElement('canvas');
        txtCanvas.width = totalWidthPx;
        txtCanvas.height = totalHeightPx;
        const txtCtx = txtCanvas.getContext('2d');
        if (txtCtx) {
          for (const layer of page.textLayers) {
            paintTextLayer(txtCtx, layer, trimWidthPx, trimHeightPx, bleedPx, bleedPx, dpiScale);
          }
          allIfds.push(makeIfdFromCanvas(txtCanvas, `Page ${pIdx + 1} - Text Layers`));
        }
      }

      // 5. Dedicated Watermark / Logo IFD (if enabled & visible on this page)
      if (isWatermarkVisibleOnPage(doc.settings.watermark, page.id)) {
        const wmCanvas = document.createElement('canvas');
        wmCanvas.width = totalWidthPx;
        wmCanvas.height = totalHeightPx;
        const wmCtx = wmCanvas.getContext('2d');
        if (wmCtx) {
          await paintWatermark(wmCtx, doc.settings, page.id, trimWidthPx, trimHeightPx, bleedPx, bleedPx);
          allIfds.push(makeIfdFromCanvas(wmCanvas, `Page ${pIdx + 1} - Watermark`));
        }
      }
    }

    const combinedBuffer = UTIF.encode(allIfds);
    await triggerBlobDownload(
      new Blob([combinedBuffer], { type: 'image/tiff' }),
      `${safeBaseName}.tif`,
      'tif'
    );
    onProgress?.(100, 'Multi-layer TIFF export complete');
  }
}
