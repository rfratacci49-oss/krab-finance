/** Description lisible d'un user-agent (« Firefox sur Windows »), sans dépendance. */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return "Appareil inconnu";
  if (/expo|okhttp|CFNetwork|Darwin/i.test(ua) && !/Mozilla/i.test(ua)) {
    return "Application mobile Krab Finance";
  }
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\/|CriOS\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  if (browser && os) return `${browser} sur ${os}`;
  return browser ?? os ?? "Appareil inconnu";
}
