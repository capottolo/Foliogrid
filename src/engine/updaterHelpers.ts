export function parseSemverTuple(raw: string): [number, number, number] {
  const clean = String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0];
  const parts = clean.split('.').map((p) => Number.parseInt(p, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseSemverTuple(candidate);
  const b = parseSemverTuple(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export function normalizeReleaseNotesText(notes: unknown): string {
  if (!notes) return '';
  if (typeof notes === 'string') {
    return notes
      .replace(/<[^>]+>/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  if (Array.isArray(notes)) {
    return notes
      .map((entry) => {
        if (entry && typeof entry === 'object') {
          const rec = entry as { version?: string; note?: unknown };
          const head = rec.version ? `v${rec.version}` : '';
          const body = rec.note ? normalizeReleaseNotesText(rec.note) : '';
          return [head, body].filter(Boolean).join('\n');
        }
        return normalizeReleaseNotesText(String(entry));
      })
      .filter(Boolean)
      .join('\n\n');
  }
  return String(notes).trim();
}

export function resolveGitHubReleasesUrl(repoOrUrl?: string | null): string {
  const raw = String(repoOrUrl || '').trim();
  if (!raw) return 'https://github.com';
  if (/^https?:\/\//i.test(raw)) {
    const cleaned = raw.replace(/\.git$/i, '').replace(/\/+$/, '');
    return cleaned.endsWith('/releases') ? cleaned : `${cleaned}/releases`;
  }
  const slug = raw
    .replace(/^.*github\.com[:/]/i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  return slug.includes('/') ? `https://github.com/${slug}/releases` : 'https://github.com';
}

export function formatTransferBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}
