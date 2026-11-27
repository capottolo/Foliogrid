import type { ImageAsset } from '../types/tessera';
import { createUuid } from '../engine/layoutEngine';

export const SEED_IMAGE_SOURCES: Array<{ name: string; src: string; width: number; height: number }> = [
  {
    name: 'alpine-morning.jpg',
    src: './src/assets/images/sample_alpine_morning_1795776728018.jpg',
    width: 896,
    height: 1152,
  },
  {
    name: 'ceramic-atelier.jpg',
    src: './src/assets/images/sample_ceramic_atelier_1795776727709.jpg',
    width: 1152,
    height: 896,
  },
  {
    name: 'brutalist-courtyard.jpg',
    src: './src/assets/images/sample_brutalist_arch_1795776728205.jpg',
    width: 1024,
    height: 1024,
  },
  {
    name: 'coastal-horizon.jpg',
    src: './src/assets/images/sample_coastal_horizon_1795776728166.jpg',
    width: 1344,
    height: 768,
  },
  {
    name: 'botanical-study.jpg',
    src: './src/assets/images/sample_botanical_study_1795776727931.jpg',
    width: 896,
    height: 1152,
  },
];

export function createSeedAssets(): ImageAsset[] {
  return SEED_IMAGE_SOURCES.map((item) => ({
    id: createUuid(),
    name: item.name,
    src: item.src,
    naturalWidth: item.width,
    naturalHeight: item.height,
  }));
}

export async function loadImageFilesAsAssets(files: FileList | File[]): Promise<ImageAsset[]> {
  const fileArray = Array.from(files).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name));

  const results = await Promise.all(
    fileArray.map(
      (file) =>
        new Promise<ImageAsset>((resolve) => {
          const id = createUuid(); // Always assign a unique UUID, even if filename is duplicated
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            const img = new Image();
            img.onload = () => {
              resolve({
                id,
                name: file.name,
                src: dataUrl,
                linkedPath: (file as File & { path?: string }).path,
                naturalWidth: img.naturalWidth || 1000,
                naturalHeight: img.naturalHeight || 1000,
              });
            };
            img.onerror = () => {
              resolve({
                id,
                name: file.name,
                src: dataUrl,
                linkedPath: (file as File & { path?: string }).path,
                naturalWidth: 1000,
                naturalHeight: 1000,
              });
            };
            img.src = dataUrl;
          };
          reader.readAsDataURL(file);
        })
    )
  );

  return results;
}
