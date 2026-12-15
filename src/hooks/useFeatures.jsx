import { appStorage } from '../lib/accountStorage.js';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_FEATURES, normalizeFeatures, platformFeatures } from '../lib/features.js';
const Context = createContext(null);
const read = () => { try { return normalizeFeatures(JSON.parse(appStorage.getItem('rikimusicfy-features'))); } catch { return { ...DEFAULT_FEATURES }; } };
export function FeaturesProvider({ children }) {
  const [preferences, setPreferences] = useState(read), [notice, setNotice] = useState('');
  const blur = Boolean(window.CSS?.supports?.('backdrop-filter', 'blur(8px)') || window.CSS?.supports?.('-webkit-backdrop-filter', 'blur(8px)'));
  const [platform, setPlatform] = useState(() => platformFeatures({ userAgent: navigator.userAgent, blur }));
  useEffect(() => {
    let alive = true;
    navigator.userAgentData?.getHighEntropyValues?.(['platformVersion']).then(data => { if (alive) setPlatform(platformFeatures({ userAgent: navigator.userAgent, platform: navigator.userAgentData.platform, platformVersion: data.platformVersion, blur })); }).catch(() => {});
    return () => { alive = false; };
  }, [blur]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.glass = platform.richGlass ? 'rich' : 'light';
    root.dataset.ambient = String(preferences.ambient);
    root.dataset.artworkMotion = String(preferences.animatedArtwork);
    root.style.setProperty('--glass-strength', String(preferences.glassStrength));
    return () => { delete root.dataset.glass; delete root.dataset.ambient; delete root.dataset.artworkMotion; root.style.removeProperty('--glass-strength'); };
  }, [platform, preferences]);
  const value = useMemo(() => ({ preferences, platform, notice, update: (key, value) => {
    if (!(key in DEFAULT_FEATURES)) return;
    const next = normalizeFeatures({ ...preferences, [key]: value });
    try { appStorage.setItem('rikimusicfy-features', JSON.stringify(next)); setNotice(''); } catch { setNotice('Pengaturan aktif untuk sesi ini saja; penyimpanan perangkat tidak tersedia.'); }
    setPreferences(next);
  } }), [preferences, platform, notice]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useFeatures = () => useContext(Context);
