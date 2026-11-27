import { useCallback, useEffect, useState } from 'react';

export const CURATED_FONTS = [
  'Plus Jakarta Sans',
  'DM Sans',
  'Outfit',
  'Bricolage Grotesque',
  'Manrope',
  'Playfair Display',
  'Cormorant Garamond',
  'Lora',
  'JetBrains Mono',
  'Georgia',
  'Helvetica Neue',
  'Times New Roman',
];

export function useAvailableFonts() {
  const [fonts, setFonts] = useState<string[]>(CURATED_FONTS);
  const [hasLocalFonts, setHasLocalFonts] = useState(false);

  const loadLocalFonts = useCallback(async () => {
    if (typeof window === 'undefined' || typeof window.queryLocalFonts !== 'function') {
      return false;
    }
    try {
      const localData = await window.queryLocalFonts();
      const familySet = new Set<string>(CURATED_FONTS);
      for (const item of localData) {
        if (item.family) familySet.add(item.family);
      }
      setFonts(Array.from(familySet).sort((a, b) => a.localeCompare(b)));
      setHasLocalFonts(true);
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    // Check permission silently if Permissions API supports local-fonts
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'local-fonts' as PermissionName })
        .then((status) => {
          if (status.state === 'granted') {
            loadLocalFonts();
          }
        })
        .catch(() => {
          // Ignore unsupported permission descriptor
        });
    }
  }, [loadLocalFonts]);

  return {
    fonts,
    hasLocalFonts,
    canQueryLocalFonts: typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function',
    loadLocalFonts,
  };
}
