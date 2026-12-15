import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPaperDimensionsMm,
  getSheetPixelDimensions,
  mmToPdfPoints,
  checkTileResolution,
  computeTileImageDrawBox,
  isWatermarkVisibleOnPage,
  computeWatermarkRect,
  hexToRgba,
} from './paperMetrics';
import {
  adjustTilesForSpacing,
  generateLayoutTiles,
  randomizeTileAssignments,
  reflowOnTileResize,
  computeResizeSmartGuides,
  computeSmartGuides,
  computeSafeArea,
  resolveTileStyle,
  syncLinkedTextLayers,
  reorderPages,
  removeTilesFromPage,
  removeImagesFromPage,
  WORKSPACE_ZOOM_MIN,
  WORKSPACE_ZOOM_MAX,
  TILE_IMAGE_ZOOM_MIN,
  TILE_IMAGE_ZOOM_MAX,
  clampWorkspaceZoom,
  clampTileImageZoom,
  stepWorkspaceZoom,
  computeZoomPanOffset,
  DEFAULT_TILE_STYLE,
  DEFAULT_TILE_TRANSFORM,
} from './layoutEngine';
import {
  distributePhotosAcrossPages,
  serializeProject,
  deserializeProject,
  createSettingsFromDefaults,
  DEFAULT_APP_DEFAULTS,
} from './projectManager';
import {
  formatTransferBytes,
  isNewerVersion,
  normalizeReleaseNotesText,
  resolveGitHubReleasesUrl,
} from './updaterHelpers';
import type { ImageAsset, LayoutMode, ProjectDocument, TextLayer, Tile } from '../types/tessera';

const SAMPLE_ASSETS: ImageAsset[] = [
  { id: 'img-1', name: 'alpine.jpg', src: 'data:image/jpeg;base64,AAA', naturalWidth: 1200, naturalHeight: 1600 },
  { id: 'img-2', name: 'ceramic.jpg', src: 'data:image/jpeg;base64,BBB', naturalWidth: 1600, naturalHeight: 1200 },
  { id: 'img-3', name: 'brutalist.jpg', src: 'data:image/jpeg;base64,CCC', naturalWidth: 1000, naturalHeight: 1000 },
  { id: 'img-4', name: 'coast.jpg', src: 'data:image/jpeg;base64,DDD', naturalWidth: 1920, naturalHeight: 1080 },
  { id: 'img-5', name: 'botanical.jpg', src: 'data:image/jpeg;base64,EEE', naturalWidth: 900, naturalHeight: 1200 },
];

test('ISO paper dimensions and DPI pixel calculations', () => {
  const a4p = getPaperDimensionsMm('A4', 'portrait');
  assert.equal(a4p.widthMm, 210);
  assert.equal(a4p.heightMm, 297);

  const a4l = getPaperDimensionsMm('A4', 'landscape');
  assert.equal(a4l.widthMm, 297);
  assert.equal(a4l.heightMm, 210);

  const px300 = getSheetPixelDimensions('A4', 'portrait', 300, 3);
  assert.equal(px300.trimWidthPx, 2480);
  assert.equal(px300.trimHeightPx, 3508);
  assert.equal(px300.bleedPx, 35);
  assert.equal(px300.totalWidthPx, 2480 + 70);

  // PDF points for 210mm A4 width (~595.28pt)
  const ptW = mmToPdfPoints(210);
  assert.ok(Math.abs(ptW - 595.27559) < 0.01);
});

test('low resolution warning triggers when tile pixel demand exceeds native resolution', () => {
  const tile: Tile = {
    id: 't1',
    imageId: 'img-low',
    x: 0.05,
    y: 0.05,
    w: 0.9,
    h: 0.9,
    shape: 'rect',
    lockPosition: false,
    lockAspectRatio: false,
    style: DEFAULT_TILE_STYLE,
    transform: { ...DEFAULT_TILE_TRANSFORM, zoom: 1 },
  };
  const lowAsset: ImageAsset = {
    id: 'img-low',
    name: 'small.jpg',
    src: 'data:image/jpeg;base64,X',
    naturalWidth: 600,
    naturalHeight: 800,
  };
  const highAsset: ImageAsset = {
    id: 'img-low',
    name: 'large.jpg',
    src: 'data:image/jpeg;base64,Y',
    naturalWidth: 4000,
    naturalHeight: 5000,
  };

  // At 300 DPI A4, 0.9 * 2480 = 2232px wide -> 600px asset is severely upscaled
  const warnResult = checkTileResolution(tile, lowAsset, 'A4', 'portrait', 300);
  assert.equal(warnResult.isLowRes, true);
  assert.ok(warnResult.scaleFactor > 3);

  const okResult = checkTileResolution(tile, highAsset, 'A4', 'portrait', 300);
  assert.equal(okResult.isLowRes, false);
});

test('all 8 layout engines produce exact tile count within printable safe area', () => {
  const modes: LayoutMode[] = [
    'all-square',
    'all-circle',
    'vertical-rect',
    'horizontal-rect',
    'two-columns',
    'center-frame',
    'adaptive-ratio',
    'hierarchical-mosaic',
  ];
  const margins = { vertical: 20, horizontal: 20, tileSpacing: 16, locked: true };
  const photoIds = SAMPLE_ASSETS.map((a) => a.id);

  for (const mode of modes) {
    const tiles = generateLayoutTiles({
      photoIds,
      assets: SAMPLE_ASSETS,
      layoutMode: mode,
      paperFormat: 'A4',
      orientation: 'portrait',
      margins,
      defaultStyle: DEFAULT_TILE_STYLE,
    });

    assert.equal(tiles.length, photoIds.length, `Mode ${mode} must produce ${photoIds.length} tiles`);
    for (const t of tiles) {
      assert.ok(t.w > 0.02 && t.h > 0.02, `Tile size positive in ${mode}`);
      assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.w <= 1.001 && t.y + t.h <= 1.001, `Tile inside sheet in ${mode}`);
      if (mode === 'all-circle') assert.equal(t.shape, 'circle');
      if (mode === 'all-square') {
        const physW = t.w * 210;
        const physH = t.h * 297;
        assert.ok(Math.abs(physW - physH) < 0.5, 'All Square cells must be 1:1 physically');
      }
      if (mode === 'adaptive-ratio') {
        const asset = SAMPLE_ASSETS.find((a) => a.id === t.imageId)!;
        const assetAr = asset.naturalWidth / asset.naturalHeight;
        const tilePhysAr = (t.w * 210) / (t.h * 297);
        assert.ok(Math.abs(assetAr - tilePhysAr) < 0.05, `Adaptive Ratio preserves aspect ratio for ${asset.name}`);
      }
    }
  }
});

test('randomizeTileAssignments preserves locked tiles and shuffles unlocked tiles', () => {
  const tiles = generateLayoutTiles({
    photoIds: SAMPLE_ASSETS.map((a) => a.id),
    assets: SAMPLE_ASSETS,
    layoutMode: 'all-square',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins: { vertical: 20, horizontal: 20, tileSpacing: 16, locked: true },
    defaultStyle: DEFAULT_TILE_STYLE,
  });

  tiles[0].lockPosition = true;
  const lockedImage = tiles[0].imageId;
  const randomized = randomizeTileAssignments(tiles, () => 0.25);

  assert.equal(randomized[0].imageId, lockedImage, 'Locked tile must retain its image');
  assert.equal(randomized[0].x, tiles[0].x, 'Locked tile must retain its position');
  const randomizedIds = new Set(randomized.map((t) => t.imageId));
  assert.equal(randomizedIds.size, tiles.length, 'All unique photos remain assigned');
});

test('reflowOnTileResize adjusts colliding unlocked neighbors without overlapping', () => {
  const tiles: Tile[] = [
    {
      id: 'a',
      imageId: 'img-1',
      x: 0.05,
      y: 0.05,
      w: 0.4,
      h: 0.4,
      shape: 'rect',
      lockPosition: false,
      lockAspectRatio: false,
      style: DEFAULT_TILE_STYLE,
      transform: DEFAULT_TILE_TRANSFORM,
    },
    {
      id: 'b',
      imageId: 'img-2',
      x: 0.47,
      y: 0.05,
      w: 0.45,
      h: 0.4,
      shape: 'rect',
      lockPosition: false,
      lockAspectRatio: false,
      style: DEFAULT_TILE_STYLE,
      transform: DEFAULT_TILE_TRANSFORM,
    },
  ];

  // Expand tile 'a' to width 0.60 -> should trim/push tile 'b' rightwards
  const reflowed = reflowOnTileResize(tiles, 'a', { x: 0.05, y: 0.05, w: 0.6, h: 0.4 }, 0.02, 0.02);
  const a = reflowed.find((t) => t.id === 'a')!;
  const b = reflowed.find((t) => t.id === 'b')!;
  assert.ok(b.x >= a.x + a.w + 0.019, 'Neighbor tile b must reflow past tile a right edge + gap');
});

test('computeSmartGuides snaps near sheet center', () => {
  const safe = computeSafeArea('A4', 'portrait', { vertical: 20, horizontal: 20, tileSpacing: 16, locked: true });
  const { snapped, guides } = computeSmartGuides({
    activeId: 't1',
    bounds: { x: 0.395, y: 0.2, w: 0.2, h: 0.2 }, // center x = 0.495 (within 0.012 of 0.5)
    tiles: [],
    textLayers: [],
    safeArea: safe,
  });

  assert.ok(Math.abs(snapped.x + 0.1 - 0.5) < 0.0001, 'Snaps tile center to sheet center 0.5');
  assert.ok(guides.some((g) => g.axis === 'x' && g.kind === 'center'));
});

test('distributePhotosAcrossPages and .foliogrid embedded/linked serialization', async () => {
  const settings = createSettingsFromDefaults(DEFAULT_APP_DEFAULTS);
  const pages = distributePhotosAcrossPages({
    photoIds: SAMPLE_ASSETS.map((a) => a.id),
    maxPerPage: 2,
    layoutMode: 'all-square',
    assets: SAMPLE_ASSETS,
    settings,
  });

  assert.equal(pages.length, 3);
  assert.equal(pages[0].tiles.length, 2);
  assert.equal(pages[1].tiles.length, 2);
  assert.equal(pages[2].tiles.length, 1);

  const doc: ProjectDocument = {
    version: 1,
    name: 'Portfolio Proof',
    settings,
    assets: SAMPLE_ASSETS,
    pages,
    activePageId: pages[0].id,
  };

  const embeddedJson = await serializeProject(doc, 'embedded');
  const restoredEmbedded = await deserializeProject(embeddedJson);
  assert.equal(restoredEmbedded.saveMode, 'embedded');
  assert.equal(restoredEmbedded.document.pages.length, 3);
  assert.equal(restoredEmbedded.document.assets[0].src, 'data:image/jpeg;base64,AAA');

  const linkedDoc: ProjectDocument = {
    ...doc,
    assets: doc.assets.map((a) => ({ ...a, linkedPath: `/Users/demo/Pictures/${a.name}` })),
  };
  const linkedJson = await serializeProject(linkedDoc, 'linked');
  const parsedLinked = JSON.parse(linkedJson);
  assert.equal(parsedLinked.saveMode, 'linked');
  assert.equal(parsedLinked.document.assets[0].src, '', 'Linked mode strips heavy inline base64 data');
  assert.equal(parsedLinked.document.assets[0].linkedPath, '/Users/demo/Pictures/alpine.jpg');
});

test('vertical-rect and horizontal-rect produce full-height columns and full-width rows', () => {
  const margins = { vertical: 20, horizontal: 20, tileSpacing: 16, locked: true };
  const photoIds = SAMPLE_ASSETS.map((a) => a.id);
  const safe = computeSafeArea('A4', 'portrait', margins);

  const verticalTiles = generateLayoutTiles({
    photoIds,
    assets: SAMPLE_ASSETS,
    layoutMode: 'vertical-rect',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins,
    defaultStyle: DEFAULT_TILE_STYLE,
  });
  assert.equal(verticalTiles.length, photoIds.length);
  const firstV = verticalTiles[0];
  for (let i = 0; i < verticalTiles.length; i++) {
    const t = verticalTiles[i];
    assert.ok(Math.abs(t.y - safe.y) < 1e-6, 'Vertical strip must start at safe top');
    assert.ok(Math.abs(t.h - safe.h) < 1e-6, 'Vertical strip must span full safe height');
    assert.ok(Math.abs(t.w - firstV.w) < 1e-6, 'All vertical strips must have equal width');
    if (i > 0) {
      assert.ok(t.x > verticalTiles[i - 1].x + verticalTiles[i - 1].w, 'Columns do not overlap');
    }
  }

  const horizontalTiles = generateLayoutTiles({
    photoIds,
    assets: SAMPLE_ASSETS,
    layoutMode: 'horizontal-rect',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins,
    defaultStyle: DEFAULT_TILE_STYLE,
  });
  assert.equal(horizontalTiles.length, photoIds.length);
  const firstH = horizontalTiles[0];
  for (let i = 0; i < horizontalTiles.length; i++) {
    const t = horizontalTiles[i];
    assert.ok(Math.abs(t.x - safe.x) < 1e-6, 'Horizontal strip must start at safe left');
    assert.ok(Math.abs(t.w - safe.w) < 1e-6, 'Horizontal strip must span full safe width');
    assert.ok(Math.abs(t.h - firstH.h) < 1e-6, 'All horizontal strips must have equal height');
    if (i > 0) {
      assert.ok(t.y > horizontalTiles[i - 1].y + horizontalTiles[i - 1].h, 'Rows do not overlap');
    }
  }
});

test('custom page dimensions and unit conversions across px, mm, cm, m, in', async () => {
  const { convertUnitValue } = await import('./paperMetrics');

  // 10 inches at 300 DPI = 3000px and 254mm
  assert.equal(convertUnitValue(10, 'in', 'px', 300), 3000);
  assert.equal(convertUnitValue(10, 'in', 'mm', 300), 254);
  assert.equal(convertUnitValue(10, 'in', 'cm', 300), 25.4);
  assert.equal(convertUnitValue(2, 'm', 'cm', 120), 200);

  // Exact pixel custom size stays exact across DPI
  const customPx = getSheetPixelDimensions('Custom', 'portrait', 300, 0, {
    width: 1920,
    height: 1080,
    unit: 'px',
  });
  assert.equal(customPx.trimWidthPx, 1920);
  assert.equal(customPx.trimHeightPx, 1080);

  // Physical custom size scales with DPI
  const customCm300 = getSheetPixelDimensions('Custom', 'portrait', 300, 0, {
    width: 25.4,
    height: 12.7,
    unit: 'cm',
  });
  assert.equal(customCm300.trimWidthPx, 3000);
  assert.equal(customCm300.trimHeightPx, 1500);

  const customCm120 = getSheetPixelDimensions('Custom', 'portrait', 120, 0, {
    width: 25.4,
    height: 12.7,
    unit: 'cm',
  });
  assert.equal(customCm120.trimWidthPx, 1200);
  assert.equal(customCm120.trimHeightPx, 600);
});

test('sharp 0px default corner radius and watermark visibility and rect calculation', () => {
  assert.equal(DEFAULT_TILE_STYLE.cornerRadius, 0);
  const settings = createSettingsFromDefaults(DEFAULT_APP_DEFAULTS);
  assert.equal(settings.defaultTileStyle.cornerRadius, 0);
  assert.equal(settings.watermark.enabled, false);
  assert.equal(settings.watermark.applyToAllPages, true);

  const wmAll = {
    ...settings.watermark,
    enabled: true,
    imageSrc: 'data:image/png;base64,AAA',
    naturalWidth: 400,
    naturalHeight: 200,
    scalePercent: 20,
    opacityPercent: 75,
    applyToAllPages: true,
  };
  assert.equal(isWatermarkVisibleOnPage(wmAll, 'page-1'), true);
  assert.equal(isWatermarkVisibleOnPage(wmAll, 'page-2'), true);

  const wmSingle = { ...wmAll, applyToAllPages: false, pageId: 'page-1' };
  assert.equal(isWatermarkVisibleOnPage(wmSingle, 'page-1'), true);
  assert.equal(isWatermarkVisibleOnPage(wmSingle, 'page-2'), false);
  assert.equal(isWatermarkVisibleOnPage({ ...wmAll, enabled: false }, 'page-1'), false);

  const br = computeWatermarkRect({ ...wmAll, position: 'bottom-right' }, 1000, 1000);
  assert.equal(br.w, 200);
  assert.equal(br.h, 100);
  assert.equal(br.x, 760); // 1000 - 40 pad - 200
  assert.equal(br.y, 860); // 1000 - 40 pad - 100

  const center = computeWatermarkRect({ ...wmAll, position: 'center' }, 1000, 1000);
  assert.equal(center.x, 400);
  assert.equal(center.y, 450);

  const custom = computeWatermarkRect({ ...wmAll, position: 'custom', x: 0.5, y: 0.25 }, 1000, 1000);
  assert.equal(custom.x, 400);
  assert.equal(custom.y, 200);
});

test('computeTileImageDrawBox computes uncropped overflow dimensions for fill, fit, rotation, and pan', () => {
  // 1600x800 (2:1) image inside 200x200 tile in 'fill' mode overflows horizontally (400x200)
  const fillBox = computeTileImageDrawBox(100, 50, 200, 200, 1600, 800, {
    ...DEFAULT_TILE_TRANSFORM,
    fitMode: 'fill',
    panX: 0.25,
    panY: -0.5,
  });
  assert.equal(fillBox.rawW, 400);
  assert.equal(fillBox.rawH, 200);
  assert.equal(fillBox.cx, 100 + 100 + 0.25 * 200 * 0.5);
  assert.equal(fillBox.cy, 50 + 100 - 0.5 * 200 * 0.5);

  // Same image in 'fit' mode fits within 200x100
  const fitBox = computeTileImageDrawBox(0, 0, 200, 200, 1600, 800, {
    ...DEFAULT_TILE_TRANSFORM,
    fitMode: 'fit',
  });
  assert.equal(fitBox.rawW, 200);
  assert.equal(fitBox.rawH, 100);

  // 90deg rotation swaps visual ratio so fill scales height to 400
  const rotBox = computeTileImageDrawBox(0, 0, 200, 200, 1600, 800, {
    ...DEFAULT_TILE_TRANSFORM,
    fitMode: 'fill',
    rotation: 90,
  });
  assert.equal(rotBox.isRot90, true);
  assert.equal(rotBox.drawW, 200);
  assert.equal(rotBox.drawH, 400);
  assert.equal(rotBox.rawW, 400);
  assert.equal(rotBox.rawH, 200);
});

test('resolveTileStyle prioritizes per-tile styleOverride over global defaultStyle and preserves across layouts', () => {
  const globalStyle = {
    cornerRadius: 4,
    borderWidth: 2,
    borderColor: '#ffffff',
    shadow: false,
  };

  // Un-overridden tile inherits all global defaults
  const plainTile: Tile = {
    id: 'tile-1',
    imageId: 'a1',
    x: 0,
    y: 0,
    w: 0.5,
    h: 0.5,
    shape: 'rect',
    lockPosition: false,
    lockAspectRatio: false,
    style: { ...globalStyle },
    transform: { ...DEFAULT_TILE_TRANSFORM },
  };
  assert.deepEqual(resolveTileStyle(plainTile, globalStyle), globalStyle);

  // Tile with selective override keeps overridden fields while non-overridden fields track globalStyle
  const customTile: Tile = {
    ...plainTile,
    id: 'tile-2',
    imageId: 'a2',
    styleOverride: { cornerRadius: 36, borderColor: '#ef4444', shadow: true },
  };
  assert.deepEqual(resolveTileStyle(customTile, globalStyle), {
    cornerRadius: 36,
    borderWidth: 2,
    borderColor: '#ef4444',
    shadow: true,
  });

  // Changing global defaults updates non-overridden borderWidth while preserving tile-2 overrides
  const nextGlobalStyle = { ...globalStyle, borderWidth: 8, cornerRadius: 12 };
  assert.deepEqual(resolveTileStyle(plainTile, nextGlobalStyle), nextGlobalStyle);
  assert.deepEqual(resolveTileStyle(customTile, nextGlobalStyle), {
    cornerRadius: 36,
    borderWidth: 8,
    borderColor: '#ef4444',
    shadow: true,
  });

  // Switching layouts preserves customTile.styleOverride and re-resolves style
  const regenerated = generateLayoutTiles({
    photoIds: ['a1', 'a2'],
    assets: SAMPLE_ASSETS,
    layoutMode: 'vertical-rect',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins: { vertical: 20, horizontal: 20, tileSpacing: 10, locked: true },
    defaultStyle: nextGlobalStyle,
    existingTiles: [plainTile, customTile],
  });
  const t1 = regenerated.find((t) => t.imageId === 'a1')!;
  const t2 = regenerated.find((t) => t.imageId === 'a2')!;
  assert.equal(t1.styleOverride, undefined);
  assert.deepEqual(t1.style, nextGlobalStyle);
  assert.deepEqual(t2.styleOverride, { cornerRadius: 36, borderColor: '#ef4444', shadow: true });
  assert.equal(t2.style.cornerRadius, 36);
  assert.equal(t2.style.borderWidth, 8);
  assert.equal(t2.style.borderColor, '#ef4444');
  assert.equal(t2.style.shadow, true);
});

test('two-columns balances tiles across two vertical columns honoring tileSpacing', () => {
  const margins = { vertical: 20, horizontal: 20, tileSpacing: 18, locked: true };
  const safe = computeSafeArea('A4', 'portrait', margins);
  const photoIds = SAMPLE_ASSETS.map((a) => a.id); // 5 items -> 3 left, 2 right

  const tiles = generateLayoutTiles({
    photoIds,
    assets: SAMPLE_ASSETS,
    layoutMode: 'two-columns',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins,
    defaultStyle: DEFAULT_TILE_STYLE,
  });

  assert.equal(tiles.length, 5);
  const leftCol = tiles.filter((t) => Math.abs(t.x - safe.x) < 1e-6);
  const rightCol = tiles.filter((t) => Math.abs(t.x - (safe.x + t.w + safe.gapX)) < 1e-6);
  assert.equal(leftCol.length, 3);
  assert.equal(rightCol.length, 2);
  // Both columns span exact safe height edge-to-edge
  assert.ok(Math.abs(leftCol[0].y - safe.y) < 1e-6);
  assert.ok(Math.abs(leftCol[2].y + leftCol[2].h - (safe.y + safe.h)) < 1e-6);
  assert.ok(Math.abs(rightCol[0].y - safe.y) < 1e-6);
  assert.ok(Math.abs(rightCol[1].y + rightCol[1].h - (safe.y + safe.h)) < 1e-6);
  // Exact horizontal gapX between columns
  assert.ok(Math.abs(rightCol[0].x - (leftCol[0].x + leftCol[0].w) - safe.gapX) < 1e-6);
});

test('center-frame places first image at sheet center and arranges others around rectangular perimeter', () => {
  const margins = { vertical: 20, horizontal: 20, tileSpacing: 16, locked: true };
  const safe = computeSafeArea('A4', 'portrait', margins);
  const nineAssets: ImageAsset[] = Array.from({ length: 9 }, (_, i) => ({
    id: `cf-${i}`,
    name: `p-${i}.jpg`,
    src: 'data:image/jpeg;base64,AAA',
    naturalWidth: 1200,
    naturalHeight: 1200,
  }));

  const tiles = generateLayoutTiles({
    photoIds: nineAssets.map((a) => a.id),
    assets: nineAssets,
    layoutMode: 'center-frame',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins,
    defaultStyle: DEFAULT_TILE_STYLE,
  });

  assert.equal(tiles.length, 9);
  const hero = tiles[0];
  assert.equal(hero.imageId, 'cf-0');
  // Hero center matches sheet center (0.5, 0.5)
  assert.ok(Math.abs(hero.x + hero.w / 2 - 0.5) < 1e-6);
  assert.ok(Math.abs(hero.y + hero.h / 2 - 0.5) < 1e-6);

  // None of the perimeter tiles overlap the center hero tile
  for (let i = 1; i < tiles.length; i++) {
    const p = tiles[i];
    const noOverlapX = p.x + p.w <= hero.x - safe.gapX + 1e-5 || p.x >= hero.x + hero.w + safe.gapX - 1e-5;
    const noOverlapY = p.y + p.h <= hero.y - safe.gapY + 1e-5 || p.y >= hero.y + hero.h + safe.gapY - 1e-5;
    assert.ok(noOverlapX || noOverlapY, `Perimeter tile ${i} must not overlap center frame`);
    assert.ok(p.x >= safe.x - 1e-6 && p.x + p.w <= safe.x + safe.w + 1e-6);
    assert.ok(p.y >= safe.y - 1e-6 && p.y + p.h <= safe.y + safe.h + 1e-6);
  }
});

test('adjustTilesForSpacing updates gaps without resetting manually moved or resized tiles', () => {
  const margins16 = { vertical: 20, horizontal: 20, tileSpacing: 16, locked: true };
  const margins40 = { vertical: 20, horizontal: 20, tileSpacing: 40, locked: true };
  const safe16 = computeSafeArea('A4', 'portrait', margins16);
  const safe40 = computeSafeArea('A4', 'portrait', margins40);

  // Start with 2 columns, then manually move/resize tile 0 into a custom position & aspect
  const baseTiles = generateLayoutTiles({
    photoIds: ['img-1', 'img-2'],
    assets: SAMPLE_ASSETS,
    layoutMode: 'two-columns',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins: margins16,
    defaultStyle: DEFAULT_TILE_STYLE,
  });

  const customMoved: Tile[] = [
    { ...baseTiles[0], x: 0.14, y: 0.22, w: 0.36, h: 0.28 },
    { ...baseTiles[1], x: 0.14 + 0.36 + safe16.gapX, y: 0.22, w: 0.3, h: 0.45 },
  ];
  const origCenter0X = customMoved[0].x + customMoved[0].w / 2;
  const origCenter0Y = customMoved[0].y + customMoved[0].h / 2;

  const adjusted = adjustTilesForSpacing(customMoved, safe16, safe40);
  // Tile 0 keeps its custom manual center instead of snapping back to safe.x / full height
  assert.ok(Math.abs(adjusted[0].x + adjusted[0].w / 2 - origCenter0X) < 1e-6);
  assert.ok(Math.abs(adjusted[0].y + adjusted[0].h / 2 - origCenter0Y) < 1e-6);
  assert.ok(adjusted[0].h < 0.3, 'Custom manual height must NOT reset to full column height');

  // Gap between tile 0 and adjacent tile 1 updates to exact safe40.gapX
  const actualGap = adjusted[1].x - (adjusted[0].x + adjusted[0].w);
  assert.ok(Math.abs(actualGap - safe40.gapX) < 1e-6);

  // Adjusting spacing back to 16px restores exact original custom geometry
  const restored = adjustTilesForSpacing(adjusted, safe40, safe16);
  assert.ok(Math.abs(restored[0].x - customMoved[0].x) < 1e-6);
  assert.ok(Math.abs(restored[0].w - customMoved[0].w) < 1e-6);
});

test('syncLinkedTextLayers shifts linked text by exact tile delta and unlinks if tile removed', () => {
  const prevTiles: Tile[] = [
    {
      id: 't1',
      imageId: 'img-1',
      x: 0.1,
      y: 0.15,
      w: 0.3,
      h: 0.3,
      shape: 'rect',
      lockPosition: false,
      lockAspectRatio: false,
      style: DEFAULT_TILE_STYLE,
      transform: DEFAULT_TILE_TRANSFORM,
    },
    {
      id: 't2',
      imageId: 'img-2',
      x: 0.5,
      y: 0.15,
      w: 0.3,
      h: 0.3,
      shape: 'rect',
      lockPosition: false,
      lockAspectRatio: false,
      style: DEFAULT_TILE_STYLE,
      transform: DEFAULT_TILE_TRANSFORM,
    },
  ];
  const nextTiles: Tile[] = [
    { ...prevTiles[0], x: 0.25, y: 0.3 }, // moved +0.15, +0.15
  ]; // t2 removed

  const textLayers: TextLayer[] = [
    {
      id: 'txt-linked',
      text: 'Caption',
      x: 0.12,
      y: 0.46,
      w: 0.25,
      h: 0.08,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 24,
      color: '#0f172a',
      bold: true,
      italic: false,
      align: 'center',
      hasBackground: true,
      backgroundColor: '#ffffff',
      backgroundOpacity: 40,
      vertical: false,
      linkedTileId: 't1',
      zOrder: 'above-tiles',
    },
    {
      id: 'txt-orphan',
      text: 'Removed Target',
      x: 0.52,
      y: 0.46,
      w: 0.25,
      h: 0.08,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 24,
      color: '#0f172a',
      bold: false,
      italic: false,
      align: 'center',
      hasBackground: false,
      backgroundColor: '#ffffff',
      linkedTileId: 't2',
      zOrder: 'above-tiles',
    },
  ];

  const synced = syncLinkedTextLayers(prevTiles, nextTiles, textLayers);
  assert.ok(Math.abs(synced[0].x - (0.12 + 0.15)) < 1e-6);
  assert.ok(Math.abs(synced[0].y - (0.46 + 0.15)) < 1e-6);
  assert.equal(synced[0].linkedTileId, 't1');
  assert.equal(synced[1].linkedTileId, null, 'Text linked to deleted tile must unlink cleanly');
});

test('hexToRgba computes background-only alpha from opacity percentage', () => {
  assert.equal(hexToRgba('#ffffff', 100), 'rgba(255, 255, 255, 1)');
  assert.equal(hexToRgba('#0f172a', 40), 'rgba(15, 23, 42, 0.4)');
  assert.equal(hexToRgba('#ff0000', 0), 'rgba(255, 0, 0, 0)');
  assert.equal(hexToRgba('#0f0', 50), 'rgba(0, 255, 0, 0.5)');
});

test('computeResizeSmartGuides snaps actively dragged edge and detects equal width/height matches', () => {
  const safe = computeSafeArea('A4', 'portrait', { vertical: 20, horizontal: 20, tileSpacing: 16, locked: true });
  const peer: Tile = {
    id: 'peer',
    imageId: 'img-2',
    x: 0.55,
    y: 0.1,
    w: 0.32,
    h: 0.28,
    shape: 'rect',
    lockPosition: false,
    lockAspectRatio: false,
    style: DEFAULT_TILE_STYLE,
    transform: DEFAULT_TILE_TRANSFORM,
  };
  const active: Tile = {
    id: 'active',
    imageId: 'img-1',
    x: 0.1,
    y: 0.1,
    w: 0.2,
    h: 0.2,
    shape: 'rect',
    lockPosition: false,
    lockAspectRatio: false,
    style: DEFAULT_TILE_STYLE,
    transform: DEFAULT_TILE_TRANSFORM,
  };

  // Dragging 'se' corner so w = 0.315 (near peer.w = 0.32) and h = 0.276 (near peer.h = 0.28)
  const { snapped, guides } = computeResizeSmartGuides({
    activeId: 'active',
    handle: 'se',
    bounds: { x: 0.1, y: 0.1, w: 0.315, h: 0.276 },
    origBounds: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
    tiles: [active, peer],
    textLayers: [],
    safeArea: safe,
  });

  assert.ok(Math.abs(snapped.w - 0.32) < 1e-6, 'Width snaps to peer width 0.32');
  assert.ok(Math.abs(snapped.h - 0.28) < 1e-6, 'Height snaps to peer height 0.28');
  assert.ok(guides.some((g) => g.kind === 'size-match' && g.axis === 'x' && g.label === 'W ='));
  assert.ok(guides.some((g) => g.kind === 'size-match' && g.axis === 'y' && g.label === 'H ='));
});

test('updaterHelpers compares semver, normalizes release notes, resolves GitHub URLs, and formats bytes', () => {
  assert.equal(isNewerVersion('v1.0.1', '1.0.0'), true);
  assert.equal(isNewerVersion('1.1.0', '1.0.9'), true);
  assert.equal(isNewerVersion('2.0.0', '1.9.9'), true);
  assert.equal(isNewerVersion('v1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('1.0.0', '1.0.1'), false);

  assert.equal(normalizeReleaseNotesText('<p>Added <strong>macOS</strong> support</p>'), 'Added macOS support');
  assert.equal(
    normalizeReleaseNotesText([{ version: '1.0.1', note: '<p>Bug fixes</p>' }]),
    'v1.0.1\nBug fixes'
  );

  assert.equal(resolveGitHubReleasesUrl('owner/foliogrid'), 'https://github.com/owner/foliogrid/releases');
  assert.equal(
    resolveGitHubReleasesUrl('https://github.com/owner/foliogrid.git'),
    'https://github.com/owner/foliogrid/releases'
  );
  assert.equal(resolveGitHubReleasesUrl(''), 'https://github.com');

  assert.equal(formatTransferBytes(0), '0 MB');
  assert.equal(formatTransferBytes(512 * 1024), '512 KB');
  assert.equal(formatTransferBytes(15.5 * 1024 * 1024), '15.5 MB');
});

test('reorderPages moves pages forward/backward immutably and handles invalid indices cleanly', () => {
  const pages = [
    { id: 'p1', name: 'Page 1' },
    { id: 'p2', name: 'Page 2' },
    { id: 'p3', name: 'Page 3' },
  ];

  const movedRight = reorderPages(pages, 0, 2);
  assert.deepEqual(movedRight.map((p) => p.id), ['p2', 'p3', 'p1']);
  assert.deepEqual(pages.map((p) => p.id), ['p1', 'p2', 'p3'], 'Original array remains untouched');

  const movedLeft = reorderPages(movedRight, 2, 0);
  assert.deepEqual(movedLeft.map((p) => p.id), ['p1', 'p2', 'p3']);

  assert.equal(reorderPages(pages, 1, 1), pages);
  assert.equal(reorderPages(pages, -1, 1), pages);
  assert.equal(reorderPages(pages, 0, 99), pages);
});

test('removeTilesFromPage removes target tile without shifting or resizing surviving tiles and unlinks attached text', () => {
  const margins = { vertical: 15, horizontal: 15, tileSpacing: 12, locked: true };
  const initialTiles = generateLayoutTiles({
    photoIds: ['img-1', 'img-2', 'img-3'],
    assets: SAMPLE_ASSETS,
    layoutMode: 'horizontal-rect',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins,
    defaultStyle: DEFAULT_TILE_STYLE,
  });
  assert.equal(initialTiles.length, 3);

  const lockedTile: Tile = {
    ...initialTiles[2],
    lockPosition: true,
  };
  const page = {
    photoIds: ['img-1', 'img-2', 'img-3'],
    tiles: [initialTiles[0], initialTiles[1], lockedTile],
    textLayers: [
      {
        id: 'txt-linked',
        text: 'Linked label',
        x: 0.2,
        y: 0.4,
        w: 0.25,
        h: 0.08,
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 24,
        color: '#0f172a',
        bold: false,
        italic: false,
        align: 'center' as const,
        hasBackground: true,
        backgroundColor: '#ffffff',
        backgroundOpacity: 100,
        borderRadius: 0,
        vertical: false,
        linkedTileId: initialTiles[1].id,
        zOrder: 'above-tiles' as const,
      },
    ],
  };

  // Attempt to delete middle tile + locked third tile
  const nextPage = removeTilesFromPage(page, new Set([initialTiles[1].id, lockedTile.id]));
  assert.equal(nextPage.tiles.length, 2, 'Middle tile removed, locked third tile preserved');
  assert.deepEqual(nextPage.photoIds, ['img-1', 'img-3']);

  // Exact coordinates of surviving tiles must remain identical (no reflow!)
  assert.equal(nextPage.tiles[0].x, initialTiles[0].x);
  assert.equal(nextPage.tiles[0].y, initialTiles[0].y);
  assert.equal(nextPage.tiles[0].w, initialTiles[0].w);
  assert.equal(nextPage.tiles[0].h, initialTiles[0].h);
  assert.equal(nextPage.tiles[1].x, lockedTile.x);
  assert.equal(nextPage.tiles[1].y, lockedTile.y);
  assert.equal(nextPage.tiles[1].w, lockedTile.w);
  assert.equal(nextPage.tiles[1].h, lockedTile.h);

  // Linked text cleanly unlinks instead of disappearing
  assert.equal(nextPage.textLayers.length, 1);
  assert.equal(nextPage.textLayers[0].linkedTileId, null);
});

test('removeImagesFromPage removes matching image tiles cleanly without layout recalculation', () => {
  const margins = { vertical: 15, horizontal: 15, tileSpacing: 12, locked: true };
  const initialTiles = generateLayoutTiles({
    photoIds: ['img-1', 'img-2', 'img-3'],
    assets: SAMPLE_ASSETS,
    layoutMode: 'all-square',
    paperFormat: 'A4',
    orientation: 'portrait',
    margins,
    defaultStyle: DEFAULT_TILE_STYLE,
  });

  const page = {
    photoIds: ['img-1', 'img-2', 'img-3'],
    tiles: initialTiles,
    textLayers: [],
  };

  const nextPage = removeImagesFromPage(page, new Set(['img-1']));
  assert.equal(nextPage.tiles.length, 2);
  assert.deepEqual(nextPage.photoIds, ['img-2', 'img-3']);
  assert.equal(nextPage.tiles[0].x, initialTiles[1].x);
  assert.equal(nextPage.tiles[0].y, initialTiles[1].y);
  assert.equal(nextPage.tiles[0].w, initialTiles[1].w);
  assert.equal(nextPage.tiles[0].h, initialTiles[1].h);
  assert.equal(nextPage.tiles[1].x, initialTiles[2].x);
  assert.equal(nextPage.tiles[1].y, initialTiles[2].y);
});

test('400% workspace & tile zoom clamping, stepping, and cursor-anchored zoom offset', () => {
  assert.equal(WORKSPACE_ZOOM_MAX, 4.0);
  assert.equal(TILE_IMAGE_ZOOM_MAX, 4.0);
  assert.equal(clampWorkspaceZoom(4.5), 4.0);
  assert.equal(clampWorkspaceZoom(0.1), WORKSPACE_ZOOM_MIN);
  assert.equal(clampWorkspaceZoom(3.75), 3.75);
  assert.equal(clampTileImageZoom(4.2), 4.0);
  assert.equal(clampTileImageZoom(0.05), TILE_IMAGE_ZOOM_MIN);

  assert.equal(stepWorkspaceZoom(3.8, 0.25), 4.0);
  assert.equal(stepWorkspaceZoom(4.0, 0.25), 4.0);
  assert.equal(stepWorkspaceZoom(0.3, -0.1), WORKSPACE_ZOOM_MIN);

  // Verify cursor point (relX, relY) maps to identical sheet coordinate before & after zoom
  const pan0 = { x: 20, y: -15 };
  const relX = 140;
  const relY = -80;
  const prevZoom = 1.5;
  const nextZoom = 4.0;
  const pan1 = computeZoomPanOffset({ panOffset: pan0, prevZoom, nextZoom, relX, relY });

  const sheetCoordBeforeX = (relX - pan0.x) / prevZoom;
  const sheetCoordAfterX = (relX - pan1.x) / nextZoom;
  const sheetCoordBeforeY = (relY - pan0.y) / prevZoom;
  const sheetCoordAfterY = (relY - pan1.y) / nextZoom;

  assert.ok(Math.abs(sheetCoordBeforeX - sheetCoordAfterX) < 1e-6);
  assert.ok(Math.abs(sheetCoordBeforeY - sheetCoordAfterY) < 1e-6);
});





