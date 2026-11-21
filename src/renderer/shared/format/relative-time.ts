export function formatRelativeTime(utc: string | null, nowMs = Date.now()): string {
  if (!utc) {
    return 'nunca';
  }
  const parsed = Date.parse(utc);
  if (!Number.isFinite(parsed)) {
    return 'nunca';
  }

  const diffMs = Math.max(0, nowMs - parsed);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) {
    return 'agora';
  }
  if (minutes < 60) {
    return `há ${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `há ${hours} h`;
  }
  return `há ${Math.floor(hours / 24)} d`;
}

export function platformLabel(platform: string): string {
  if (platform === 'win32') {
    return 'Windows';
  }
  if (platform === 'darwin') {
    return 'macOS';
  }
  return platform;
}
