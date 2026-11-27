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
} from './paperMetrics';
import {
  generateLayoutTiles,
  randomizeTileAssignments,
  reflowOnTileResize,
  computeSmartGuides,
  computeSafeArea,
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
import type { ImageAsset, LayoutMode, ProjectDocument, Tile } from '../types/tessera';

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

test('all 6 layout engines produce exact tile count within printable safe area', () => {
  const modes: LayoutMode[] = [
    'all-square',
    'all-circle',
    'vertical-rect',
    'horizontal-rect',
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
