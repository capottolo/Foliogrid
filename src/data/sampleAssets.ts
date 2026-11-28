import type { ImageAsset } from '../types/tessera';
import { createUuid } from '../engine/layoutEngine';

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
