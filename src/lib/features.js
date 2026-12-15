export const DEFAULT_FEATURES = Object.freeze({ ambient: false, animatedArtwork: false, compactNavigation: true, navigationBar: false, lyricsIsland: true, glassStrength: .72 });
export function normalizeFeatures(value) {
  const source = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(Object.entries(DEFAULT_FEATURES).map(([key, fallback]) => [key, typeof fallback === 'boolean' ? typeof source[key] === 'boolean' ? source[key] : fallback : Number.isFinite(source[key]) ? Math.max(.2, Math.min(1, source[key])) : fallback]));
}
export function platformFeatures({ userAgent = '', platform = '', platformVersion = '', blur = true } = {}) {
  const android = /Android/i.test(userAgent) || /Android/i.test(platform);
  const version = android ? parseInt((/Android/i.test(platform) ? platformVersion : '') || userAgent.match(/Android\s+(\d+)/i)?.[1] || '0', 10) : null;
  return { android, version, modernAndroid: android && version >= 13, richGlass: Boolean(blur && (!android || version >= 13)), compactCapable: android && version >= 13 };
}
