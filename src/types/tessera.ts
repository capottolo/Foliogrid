export type PaperFormat = 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'Custom';
export type CustomUnit = 'px' | 'mm' | 'cm' | 'm' | 'in';

export interface CustomPaperSize {
  width: number;
  height: number;
  unit: CustomUnit;
}
export type Orientation = 'portrait' | 'landscape';
export type DpiOption = 72 | 120 | 300;
export type BleedMm = 0 | 3 | 5;
export type ThemeMode = 'light' | 'dark';

export type LayoutMode =
  | 'all-square'
  | 'all-circle'
  | 'vertical-rect'
  | 'horizontal-rect'
  | 'two-columns'
  | 'center-frame'
  | 'adaptive-ratio'
  | 'hierarchical-mosaic';

export type BackgroundType = 'solid' | 'gradient' | 'transparent';
export type GradientKind = 'linear' | 'radial';

export interface BackgroundConfig {
  type: BackgroundType;
  solidColor: string;
  gradientKind: GradientKind;
  gradientAngle: number;
  gradientStops: string[];
}

export interface MarginsConfig {
  vertical: number; // 0 - 100 px (at 72 DPI logical reference units)
  horizontal: number; // 0 - 100 px
  tileSpacing: number; // 0 - 100 px
  locked: boolean;
}

export interface TileStyle {
  cornerRadius: number;
  borderWidth: number;
  borderColor: string;
  shadow: boolean;
}

export interface TileImageTransform {
  panX: number; // normalized -1 to 1 offset relative to tile size
  panY: number; // normalized -1 to 1 offset relative to tile size
  zoom: number; // 0.1 to 2.0 (1.0 = 100% default fit/fill base)
  rotation: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  fitMode: 'fill' | 'fit';
}

export interface Tile {
  id: string;
  imageId: string | null;
  // Normalized coordinates (0..1 relative to sheet width/height)
  x: number;
  y: number;
  w: number;
  h: number;
  shape: 'rect' | 'circle';
  lockPosition: boolean;
  lockAspectRatio: boolean;
  style: TileStyle;
  styleOverride?: Partial<TileStyle>;
  transform: TileImageTransform;
}

export interface ImageAsset {
  id: string; // UUID
  name: string;
  src: string; // objectURL, dataURL, or resolved asset path
  linkedPath?: string; // original file path for Linked .tessera mode
  naturalWidth: number;
  naturalHeight: number;
}

export type TextAlign = 'left' | 'center' | 'right';
export type TextZOrder = 'above-tiles' | 'behind-tiles';

export interface TextLayer {
  id: string;
  text: string;
  // Normalized coordinates (0..1 relative to sheet)
  x: number;
  y: number;
  w: number;
  h: number;
  fontFamily: string;
  fontSize: number; // logical pt/px at reference sheet scale
  color: string;
  bold: boolean;
  italic: boolean;
  align: TextAlign;
  hasBackground: boolean;
  backgroundColor: string;
  backgroundOpacity?: number; // 0..100 % (alpha applied only to fill)
  borderRadius?: number; // 0..50 px corner radius (default 0)
  vertical?: boolean;
  linkedTileId?: string | null;
  zOrder: TextZOrder;
}

export interface Page {
  id: string;
  name: string;
  layoutMode: LayoutMode;
  photoIds: string[];
  tiles: Tile[];
  textLayers: TextLayer[];
}

export interface WatermarkConfig {
  enabled: boolean;
  imageSrc: string | null;
  imageName?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  position: WatermarkPositionPreset;
  x: number; // normalized center X (0..1) used for custom drag
  y: number; // normalized center Y (0..1) used for custom drag
  scalePercent: number; // 5..60 % of sheet width
  opacityPercent: number; // 5..100 %
  applyToAllPages: boolean;
  pageId?: string;
}

export type WatermarkPositionPreset =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center'
  | 'custom';

export interface ProjectSettings {
  paperFormat: PaperFormat;
  customSize: CustomPaperSize;
  orientation: Orientation;
  dpi: DpiOption;
  bleedMm: BleedMm;
  cropMarks: boolean;
  background: BackgroundConfig;
  margins: MarginsConfig;
  defaultTileStyle: TileStyle;
  watermark: WatermarkConfig;
  snapEnabled?: boolean;
}

export interface ProjectDocument {
  version: 1;
  name: string;
  settings: ProjectSettings;
  assets: ImageAsset[];
  pages: Page[];
  activePageId: string;
}

export interface AppDefaults {
  paperFormat: PaperFormat;
  customSize: CustomPaperSize;
  orientation: Orientation;
  dpi: DpiOption;
  tileSpacing: number;
  marginVertical: number;
  marginHorizontal: number;
  marginLocked: boolean;
  backgroundType: BackgroundType;
  theme: ThemeMode;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  position: number; // normalized 0..1 on sheet
  kind: 'center' | 'margin' | 'edge' | 'size-match';
  activeRect?: { x: number; y: number; w: number; h: number };
  matchRect?: { x: number; y: number; w: number; h: number };
  label?: string;
}

export type ExportFormat = 'jpg' | 'png' | 'pdf' | 'tif';
export type ProjectSaveMode = 'embedded' | 'linked';

export type AppUpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AppUpdateStatusEvent {
  status: AppUpdatePhase;
  currentVersion?: string;
  version?: string;
  releaseName?: string;
  releaseDate?: string;
  releaseNotes?: string;
  percent?: number;
  transferred?: number;
  total?: number;
  bytesPerSecond?: number;
  message?: string;
  devMode?: boolean;
  releasesUrl?: string;
}

