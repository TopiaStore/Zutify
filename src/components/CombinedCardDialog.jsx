import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Disc3,
  Download,
  Loader2,
  Palette,
  RotateCcw,
  Share2,
  Sliders,
  Sparkles,
  Type
} from 'lucide-react';
import FeatureDialog from './FeatureDialog.jsx';
import { usePlayer, usePlayerPosition } from './PlayerContext.jsx';
import { deliverImage } from '../lib/shareImage.js';
import {
  CARD_FONTS,
  CARD_SIZES,
  DEFAULT_VINYL_CONFIG,
  TONEARM_COLORS,
  VINYL_THEMES,
  getBrandLogoSync,
  getCachedArtworkSync,
  loadBrandLogo,
  loadCachedArtwork,
  paintCombinedCardCanvas,
  renderCombinedCardImage,
  resolvePalette
} from '../lib/combinedCardImage.js';
import { getApi } from '../lib/api.js';
import { friendlyError } from '../lib/friendlyError.js';

const lyricsMemoryCache = new Map();
const SIZE_KEYS = ['story', 'landscape', 'square'];
const TAB_KEYS = ['layout', 'color', 'lyrics', 'controls'];

function isSkippableMarker(text) {
  const clean = String(text || '').trim();
  if (!clean) return true;
  if (/^[♪♫♬♩\s.~•-]+$/.test(clean)) return true;
  if (/^\[(intro|musik|music|instrumental|outro|interlude).*\]$/i.test(clean)) return true;
  return false;
}

function normalizeRawLines(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(item => {
      if (item && typeof item === 'object') {
        const text = String(item.text ?? '').trim();
        const time = Number.isFinite(Number(item.time))
          ? Number(item.time)
          : Number.isFinite(Number(item.startTimeMs))
            ? Number(item.startTimeMs) / 1000
            : null;
        return text ? { text, time } : null;
      }
      const text = String(item ?? '').trim();
      return text ? { text, time: null } : null;
    })
    .filter(Boolean);
}

function pickBestLines(entries, activeIndex, playbackSeconds) {
  if (!entries.length) return [];
  let start = -1;

  if (activeIndex >= 0 && activeIndex < entries.length && !isSkippableMarker(entries[activeIndex].text)) {
    start = activeIndex;
  } else if (Number.isFinite(playbackSeconds) && playbackSeconds > 2) {
    for (let i = entries.length - 1; i >= 0; i--) {
      const t = entries[i].time;
      if (t !== null && t <= playbackSeconds + 0.35 && !isSkippableMarker(entries[i].text)) {
        start = i;
        break;
      }
    }
  }

  if (start < 0) {
    start = entries.findIndex(item => !isSkippableMarker(item.text));
    if (start < 0) start = 0;
  }

  const picked = [];
  for (let i = start; i < entries.length && picked.length < 4; i++) {
    if (!isSkippableMarker(entries[i].text) || entries.length <= 4) {
      picked.push(i);
    }
  }
  return picked.length ? picked : [0];
}

function extractLyricsFromApiPayload(data) {
  const res = data?.result ?? data ?? {};
  const lyr = res?.lyrics ?? res;
  if (Array.isArray(lyr?.lines) && lyr.lines.length) {
    return normalizeRawLines(lyr.lines);
  }
  if (Array.isArray(res?.lines) && res.lines.length) {
    return normalizeRawLines(res.lines);
  }
  const plainText = typeof lyr === 'string'
    ? lyr
    : typeof lyr?.text === 'string'
      ? lyr.text
      : typeof res?.plainLyrics === 'string'
        ? res.plainLyrics
        : '';
  if (plainText.trim()) {
    return normalizeRawLines(plainText.split(/\r?\n/));
  }
  return [];
}

export default function CombinedCardDialog({
  track,
  lines: passedLines = [],
  activeIndex = -1,
  initialLiked = false,
  defaultMode,
  onClose,
  onNotify
}) {
  const player = usePlayer();
  const { currentTime } = usePlayerPosition();
  const isPlayingThisTrack = Boolean(
    track &&
    player?.track &&
    (player.track.id === track.id || (track.videoId && player.track.videoId === track.videoId))
  );
  const playbackRef = useRef(isPlayingThisTrack ? currentTime : 0);
  playbackRef.current = isPlayingThisTrack ? currentTime : 0;

  const trackCacheKey = useMemo(
    () => String(track?.videoId || track?.id || `${track?.title || ''}:${track?.artist || ''}`),
    [track?.artist, track?.id, track?.title, track?.videoId]
  );

  const normalizedPassed = useMemo(() => normalizeRawLines(passedLines), [passedLines]);

  const [fetchedEntries, setFetchedEntries] = useState(() => lyricsMemoryCache.get(trackCacheKey) || []);
  const [loadingLyrics, setLoadingLyrics] = useState(
    () => normalizedPassed.length === 0 && !lyricsMemoryCache.has(trackCacheKey)
  );
  const [lyricsError, setLyricsError] = useState('');

  const availableEntries = normalizedPassed.length ? normalizedPassed : fetchedEntries;
  const availableLines = useMemo(() => availableEntries.map(item => item.text), [availableEntries]);

  const [selected, setSelected] = useState(() =>
    pickBestLines(
      normalizedPassed.length ? normalizedPassed : (lyricsMemoryCache.get(trackCacheKey) || []),
      activeIndex,
      isPlayingThisTrack ? currentTime : 0
    )
  );
  const manuallyEditedSelection = useRef(false);

  const [stanzaGap, setStanzaGap] = useState(false);
  const [lyricSource, setLyricSource] = useState('pick'); // 'pick' | 'custom'
  const [customText, setCustomText] = useState('');
  const [activeTab, setActiveTab] = useState('layout');

  const [config, setConfig] = useState(() => ({
    ...DEFAULT_VINYL_CONFIG,
    mode: defaultMode || 'lyrics',
    liked: Boolean(initialLiked),
    customTitle: track?.title || '',
    customArtist: track?.artist || ''
  }));

  const artworkSrc = track?.artwork || track?.thumbnail || '';
  const [coverImage, setCoverImage] = useState(() => getCachedArtworkSync(artworkSrc));
  const [brandLogo, setBrandLogo] = useState(() => getBrandLogoSync());
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const previewCanvasRef = useRef(null);

  const updateConfig = patch => setConfig(prev => ({ ...prev, ...patch }));

  // Preload cover, official brand logo & web fonts once so every edit paints synchronously with zero glitch
  useEffect(() => {
    let alive = true;
    const syncCover = getCachedArtworkSync(artworkSrc);
    if (syncCover !== undefined) {
      setCoverImage(syncCover);
    } else {
      loadCachedArtwork(artworkSrc).then(img => {
        if (alive) setCoverImage(img);
      });
    }
    if (!brandLogo) {
      loadBrandLogo().then(logo => {
        if (alive && logo) setBrandLogo(logo);
      });
    }
    document.fonts?.ready?.then(() => {
      if (alive) setFontsLoaded(true);
    });
    return () => { alive = false; };
  }, [artworkSrc, brandLogo]);

  // Auto-select stanza whenever lyrics arrive (from LyricsScreen async load OR background /api/lyrics fetch)
  useEffect(() => {
    if (!availableEntries.length) return;
    if (!manuallyEditedSelection.current && selected.length === 0) {
      setSelected(pickBestLines(availableEntries, activeIndex, playbackRef.current));
    }
  }, [activeIndex, availableEntries, selected.length]);

  // Fetch song lyrics automatically when opened outside LyricsScreen (or before LyricsScreen finishes)
  useEffect(() => {
    if (normalizedPassed.length > 0 || !track) {
      setLoadingLyrics(false);
      return undefined;
    }
    const cached = lyricsMemoryCache.get(trackCacheKey);
    if (cached && cached.length > 0) {
      setFetchedEntries(cached);
      setLoadingLyrics(false);
      return undefined;
    }

    const ctrl = new AbortController();
    setLoadingLyrics(true);
    setLyricsError('');

    (async () => {
      try {
        let videoId = String(track.videoId || '').trim();
        let matchedSong = null;
        if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) && typeof track.id === 'string' && track.id.startsWith('live:')) {
          const candidateId = track.id.slice(5).trim();
          if (/^[A-Za-z0-9_-]{11}$/.test(candidateId)) videoId = candidateId;
        }

        if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) && track.title) {
          const search = await getApi(
            'search',
            { query: `${track.title || ''} ${track.artist || ''}`.trim(), type: 'songs' },
            { signal: ctrl.signal }
          );
          matchedSong = search?.result?.songs?.[0] || search?.results?.[0] || null;
          videoId = matchedSong?.videoId || '';
        }

        if (!videoId) {
          if (!ctrl.signal.aborted) {
            setLyricsError('Lirik otomatis belum ditemukan. Kamu tetap bisa menulis lirik sendiri.');
            setLoadingLyrics(false);
          }
          return;
        }

        const data = await getApi(
          'lyrics',
          {
            id: videoId,
            title: track.title || matchedSong?.title || '',
            artist: track.artist || matchedSong?.artist || '',
            album: track.album || matchedSong?.album || '',
            duration: track.duration || matchedSong?.duration || ''
          },
          { signal: ctrl.signal }
        );

        if (ctrl.signal.aborted) return;
        const entries = extractLyricsFromApiPayload(data);
        if (entries.length > 0) {
          lyricsMemoryCache.set(trackCacheKey, entries);
          setFetchedEntries(entries);
          if (!manuallyEditedSelection.current) {
            setSelected(pickBestLines(entries, activeIndex, playbackRef.current));
          }
        } else {
          setLyricsError('Penyedia belum memiliki lirik untuk lagu ini. Gunakan tab Tulis Bebas.');
        }
      } catch (err) {
        if (!ctrl.signal.aborted) {
          setLyricsError(friendlyError(err, 'Lirik otomatis belum dapat dimuat sekarang.'));
        }
      } finally {
        if (!ctrl.signal.aborted) setLoadingLyrics(false);
      }
    })();

    return () => ctrl.abort();
  }, [activeIndex, normalizedPassed.length, track, trackCacheKey]);

  const chosenLines = useMemo(() => {
    if (config.mode === 'song') return [];
    if (lyricSource === 'custom') {
      return customText.replace(/\r\n/g, '\n').split('\n').slice(0, 9);
    }
    const ordered = [...selected]
      .sort((a, b) => a - b)
      .map(index => availableLines[index])
      .filter(Boolean);
    if (stanzaGap && ordered.length >= 3) {
      const mid = Math.ceil(ordered.length / 2);
      return [...ordered.slice(0, mid), '', ...ordered.slice(mid)];
    }
    return ordered;
  }, [availableLines, config.mode, customText, lyricSource, selected, stanzaGap]);

  const nonEmptyChosen = useMemo(() => chosenLines.filter(Boolean), [chosenLines]);
  const resolvedPalette = useMemo(() => resolvePalette(config, coverImage || null), [config, coverImage]);

  // Direct synchronous Canvas render BEFORE browser paint — zero toBlob lag, zero image swap, zero glitch
  useLayoutEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    try {
      paintCombinedCardCanvas(canvas, {
        track,
        lines: chosenLines,
        size: config.size,
        config,
        image: coverImage || null,
        brandLogo: brandLogo || null,
        renderScale: 0.75
      });
    } catch (err) {
      setError(friendlyError(err, 'Pratinjau card belum dapat dibuat.'));
    }
  }, [brandLogo, chosenLines, config, coverImage, fontsLoaded, track]);

  const toggleLine = index => {
    manuallyEditedSelection.current = true;
    setSelected(current => {
      if (current.includes(index)) return current.filter(item => item !== index);
      if (current.length >= 6) return [...current.slice(1), index];
      return [...current, index];
    });
  };

  const selectCurrentStanza = () => {
    manuallyEditedSelection.current = true;
    setLyricSource('pick');
    setSelected(pickBestLines(availableEntries, activeIndex, playbackRef.current));
  };

  const switchToCustomEditor = () => {
    if (!customText.trim() && nonEmptyChosen.length) {
      setCustomText(chosenLines.join('\n'));
    }
    setLyricSource('custom');
  };

  const setCustomColor = (key, value) => {
    setConfig(prev => {
      const base = resolvePalette({ ...prev, customColors: null }, coverImage || null);
      return {
        ...prev,
        customColors: {
          bg: prev.customColors?.bg || base.bg,
          vinyl: prev.customColors?.vinyl || base.vinyl,
          accent: prev.customColors?.accent || base.accent,
          lyric: prev.customColors?.lyric || base.lyric,
          [key]: value
        }
      };
    });
  };

  const resetAll = () => {
    manuallyEditedSelection.current = false;
    setConfig({
      ...DEFAULT_VINYL_CONFIG,
      mode: defaultMode || 'lyrics',
      liked: Boolean(initialLiked),
      customTitle: track?.title || '',
      customArtist: track?.artist || ''
    });
    setStanzaGap(false);
    setLyricSource('pick');
    if (availableEntries.length) {
      setSelected(pickBestLines(availableEntries, activeIndex, playbackRef.current));
    }
  };

  const send = async preferShare => {
    if (exporting) return;
    setExporting(true);
    setNotice('');
    setError('');
    try {
      const pngBlob = await renderCombinedCardImage({
        track,
        lines: chosenLines,
        size: config.size,
        config,
        preloadedCover: coverImage ?? undefined
      });
      const safeSlug = String(config.customTitle || track?.title || 'lagu')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'lagu';
      const resultMsg = await deliverImage(
        pngBlob,
        `zutify-vinyl-${config.size}-${safeSlug}.png`,
        preferShare
      );
      setNotice(resultMsg);
      onNotify?.(resultMsg);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(friendlyError(err, 'Card belum dapat dibagikan sekarang.'));
      }
    } finally {
      setExporting(false);
    }
  };

  const activeSizeIdx = Math.max(0, SIZE_KEYS.indexOf(config.size));
  const activeTabIdx = Math.max(0, TAB_KEYS.indexOf(activeTab));

  return (
    <FeatureDialog
      title="Studio Card Lagu & Lirik"
      onClose={onClose}
      className="vinyl-studio-dialog"
    >
      <div className="vinyl-studio">
        {                                                                                  }
        <div className="vinyl-studio__stage">
          <div className="vinyl-studio__viewport">
            <canvas
              ref={previewCanvasRef}
              className="vinyl-studio__canvas"
              role="img"
              aria-label="Pratinjau card vinyl lagu dan lirik"
            />
            {loadingLyrics && (
              <span className="vinyl-studio__badge" role="status">
                <Loader2 className="is-spinning" size={13} />
                Memuat lirik lagu…
              </span>
            )}
          </div>

          {                                             }
          <div
            className="vinyl-studio__quick-sizes"
            role="group"
            aria-label="Pilih ukuran card"
            style={{ '--active-idx': activeSizeIdx }}
          >
            <span className="vinyl-studio__glider" aria-hidden="true" />
            {SIZE_KEYS.map(key => {
              const item = CARD_SIZES[key];
              const active = config.size === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  className={active ? 'is-active' : ''}
                  onClick={() => updateConfig({ size: key })}
                >
                  <strong>{item.label}</strong>
                  <small>{item.sub}</small>
                </button>
              );
            })}
          </div>

          {                                              }
          {config.mode !== 'song' && (
            <button
              type="button"
              className="vinyl-studio__lyric-pill"
              onClick={() => setActiveTab('lyrics')}
            >
              <Sparkles size={14} />
              <span>
                {loadingLyrics
                  ? 'Sedang mengambil lirik lagu otomatis…'
                  : nonEmptyChosen.length > 0
                    ? `${nonEmptyChosen.length} baris lirik tampil di card`
                    : 'Belum ada baris dipilih · Ketuk untuk pilih/tulis lirik'}
              </span>
              <strong>{activeTab === 'lyrics' ? 'Aktif' : 'Atur Lirik →'}</strong>
            </button>
          )}
        </div>

        {                                  }
        <div className="vinyl-studio__controls">
          <div
            className="vinyl-studio__tabs"
            role="tablist"
            aria-label="Kategori kustomisasi card"
            style={{ '--active-idx': activeTabIdx }}
          >
            <span className="vinyl-studio__tab-glider" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'layout'}
              className={activeTab === 'layout' ? 'is-active' : ''}
              onClick={() => setActiveTab('layout')}
            >
              <Disc3 size={15} />
              <span>Vinyl & Layout</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'color'}
              className={activeTab === 'color' ? 'is-active' : ''}
              onClick={() => setActiveTab('color')}
            >
              <Palette size={15} />
              <span>Warna</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'lyrics'}
              className={activeTab === 'lyrics' ? 'is-active' : ''}
              onClick={() => setActiveTab('lyrics')}
            >
              <Type size={15} />
              <span>Lirik & Teks</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'controls'}
              className={activeTab === 'controls' ? 'is-active' : ''}
              onClick={() => setActiveTab('controls')}
            >
              <Sliders size={15} />
              <span>Pemutar</span>
            </button>
          </div>

          <div className="vinyl-studio__panel">
            {activeTab === 'layout' && (
              <div key="layout" className="vinyl-studio__section">
                <div className="vinyl-field">
                  <span className="vinyl-field__label">Mode Tampilan Card</span>
                  <div className="feature-segments">
                    <button
                      type="button"
                      aria-pressed={config.mode === 'lyrics'}
                      className={config.mode === 'lyrics' ? 'is-active' : ''}
                      onClick={() => updateConfig({ mode: 'lyrics' })}
                    >
                      Lagu + Lirik
                    </button>
                    <button
                      type="button"
                      aria-pressed={config.mode === 'song'}
                      className={config.mode === 'song' ? 'is-active' : ''}
                      onClick={() => updateConfig({ mode: 'song' })}
                    >
                      Card Lagu Saja
                    </button>
                  </div>
                </div>

                {config.size === 'landscape' && (
                  <div className="vinyl-field">
                    <span className="vinyl-field__label">Gaya Piringan Landscape</span>
                    <div className="feature-segments">
                      <button
                        type="button"
                        aria-pressed={Boolean(config.landscapeCrop)}
                        className={config.landscapeCrop ? 'is-active' : ''}
                        onClick={() => updateConfig({ landscapeCrop: true })}
                      >
                        Crop Samping (Estetik)
                      </button>
                      <button
                        type="button"
                        aria-pressed={!config.landscapeCrop}
                        className={!config.landscapeCrop ? 'is-active' : ''}
                        onClick={() => updateConfig({ landscapeCrop: false })}
                      >
                        Piringan Utuh
                      </button>
                    </div>
                  </div>
                )}

                <div className="vinyl-field">
                  <span className="vinyl-field__label">Jarum Turntable (Tonearm)</span>
                  <div className="feature-segments">
                    <button
                      type="button"
                      aria-pressed={Boolean(config.showTonearm)}
                      className={config.showTonearm ? 'is-active' : ''}
                      onClick={() => updateConfig({ showTonearm: true })}
                    >
                      Tampilkan Jarum
                    </button>
                    <button
                      type="button"
                      aria-pressed={!config.showTonearm}
                      className={!config.showTonearm ? 'is-active' : ''}
                      onClick={() => updateConfig({ showTonearm: false })}
                    >
                      Tanpa Jarum
                    </button>
                  </div>
                </div>

                {config.showTonearm && (
                  <div className="vinyl-field">
                    <span className="vinyl-field__label">Warna Jarum Turntable</span>
                    <div className="feature-segments">
                      {Object.entries(TONEARM_COLORS).map(([key, item]) => {
                        const active = config.tonearmColor === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={active}
                            className={active ? 'is-active' : ''}
                            onClick={() => updateConfig({ tonearmColor: key })}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="vinyl-field-row">
                  <div className="vinyl-field">
                    <span className="vinyl-field__label">Ukuran Cover di Vinyl</span>
                    <div className="feature-segments">
                      {[
                        [0.44, 'Klasik'],
                        [0.565, 'Standar'],
                        [0.64, 'Lebar']
                      ].map(([val, label]) => {
                        const active = Math.abs(config.coverScale - val) < 0.02;
                        return (
                          <button
                            key={label}
                            type="button"
                            aria-pressed={active}
                            className={active ? 'is-active' : ''}
                            onClick={() => updateConfig({ coverScale: val })}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="vinyl-field">
                    <span className="vinyl-field__label">Lubang Tengah LP</span>
                    <div className="feature-segments">
                      <button
                        type="button"
                        aria-pressed={!config.showSpindle}
                        className={!config.showSpindle ? 'is-active' : ''}
                        onClick={() => updateConfig({ showSpindle: false })}
                      >
                        Polos
                      </button>
                      <button
                        type="button"
                        aria-pressed={Boolean(config.showSpindle)}
                        className={config.showSpindle ? 'is-active' : ''}
                        onClick={() => updateConfig({ showSpindle: true })}
                      >
                        Lubang
                      </button>
                    </div>
                  </div>
                </div>

                <div className="vinyl-field">
                  <div className="vinyl-field__head">
                    <label htmlFor="vinyl-cover-rotation" className="vinyl-field__label">
                      Putar Posisi Cover ({config.coverRotation}°)
                    </label>
                    {config.coverRotation !== 0 && (
                      <button
                        type="button"
                        className="vinyl-link-btn"
                        onClick={() => updateConfig({ coverRotation: 0 })}
                      >
                        Tegakkan 0°
                      </button>
                    )}
                  </div>
                  <input
                    id="vinyl-cover-rotation"
                    type="range"
                    min="0"
                    max="360"
                    step="5"
                    value={config.coverRotation}
                    onChange={e => updateConfig({ coverRotation: Number(e.target.value) })}
                    className="vinyl-range"
                  />
                </div>
              </div>
            )}

            {activeTab === 'color' && (
              <div key="color" className="vinyl-studio__section">
                <div className="vinyl-field">
                  <span className="vinyl-field__label">Tema Warna Vinyl & Studio</span>
                  <div className="vinyl-swatches">
                    {Object.values(VINYL_THEMES).map(theme => {
                      const active = !config.customColors && config.theme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          aria-pressed={active}
                          className={`vinyl-swatch ${active ? 'is-active' : ''}`}
                          onClick={() => updateConfig({ theme: theme.id, customColors: null })}
                        >
                          <span
                            className="vinyl-swatch__dot"
                            style={{ background: theme.swatch }}
                          />
                          <span className="vinyl-swatch__name">{theme.label}</span>
                          {active && <Check size={14} />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="vinyl-field">
                  <span className="vinyl-field__label">Gaya Latar Belakang</span>
                  <div className="feature-segments">
                    {[
                      ['matte', 'Matte Studio'],
                      ['glow', 'Glow Halus'],
                      ['blur', 'Blur Cover']
                    ].map(([val, label]) => {
                      const active = config.bgStyle === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          aria-pressed={active}
                          className={active ? 'is-active' : ''}
                          onClick={() => updateConfig({ bgStyle: val })}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="vinyl-field">
                  <div className="vinyl-field__head">
                    <span className="vinyl-field__label">Kustomisasi Warna Sendiri</span>
                    {config.customColors && (
                      <button
                        type="button"
                        className="vinyl-link-btn"
                        onClick={() => updateConfig({ customColors: null })}
                      >
                        Ikuti Tema
                      </button>
                    )}
                  </div>
                  <div className="vinyl-color-grid">
                    <label className="vinyl-color-pick">
                      <input
                        type="color"
                        value={resolvedPalette.bg}
                        onChange={e => setCustomColor('bg', e.target.value)}
                      />
                      <span>Latar</span>
                    </label>
                    <label className="vinyl-color-pick">
                      <input
                        type="color"
                        value={resolvedPalette.vinyl}
                        onChange={e => setCustomColor('vinyl', e.target.value)}
                      />
                      <span>Piringan</span>
                    </label>
                    <label className="vinyl-color-pick">
                      <input
                        type="color"
                        value={resolvedPalette.accent}
                        onChange={e => setCustomColor('accent', e.target.value)}
                      />
                      <span>Judul & Ikon</span>
                    </label>
                    <label className="vinyl-color-pick">
                      <input
                        type="color"
                        value={resolvedPalette.lyric}
                        onChange={e => setCustomColor('lyric', e.target.value)}
                      />
                      <span>Teks Lirik</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'lyrics' && (
              <div key="lyrics" className="vinyl-studio__section">
                {config.mode === 'song' && (
                  <div className="vinyl-notice">
                    <span>Mode <strong>Card Lagu Saja</strong> sedang aktif.</span>
                    <button
                      type="button"
                      className="vinyl-link-btn"
                      onClick={() => updateConfig({ mode: 'lyrics' })}
                    >
                      Tampilkan Lirik
                    </button>
                  </div>
                )}

                {config.mode !== 'song' && (
                  <>
                    <div className="vinyl-field">
                      <span className="vinyl-field__label">Sumber Teks Lirik</span>
                      <div className="feature-segments">
                        <button
                          type="button"
                          aria-pressed={lyricSource === 'pick'}
                          className={lyricSource === 'pick' ? 'is-active' : ''}
                          onClick={() => setLyricSource('pick')}
                        >
                          Pilih Baris Lagu
                        </button>
                        <button
                          type="button"
                          aria-pressed={lyricSource === 'custom'}
                          className={lyricSource === 'custom' ? 'is-active' : ''}
                          onClick={switchToCustomEditor}
                        >
                          Tulis / Edit Bebas
                        </button>
                      </div>
                    </div>

                    {lyricSource === 'pick' ? (
                      <div className="vinyl-field">
                        <div className="vinyl-field__head">
                          <span className="vinyl-field__label">
                            Pilih hingga 6 baris ({selected.length}/6 dipilih)
                          </span>
                          <div className="vinyl-quick-actions">
                            {availableLines.length > 0 && (
                              <button
                                type="button"
                                className="vinyl-chip"
                                onClick={selectCurrentStanza}
                              >
                                Bait Otomatis
                              </button>
                            )}
                            {availableLines.length >= 3 && (
                              <button
                                type="button"
                                aria-pressed={stanzaGap}
                                className={`vinyl-chip ${stanzaGap ? 'is-active' : ''}`}
                                onClick={() => setStanzaGap(v => !v)}
                              >
                                {stanzaGap ? '✓ Jeda Bait' : '+ Jeda Bait'}
                              </button>
                            )}
                            {selected.length > 0 && (
                              <button
                                type="button"
                                className="vinyl-chip"
                                onClick={() => {
                                  manuallyEditedSelection.current = true;
                                  setSelected([]);
                                }}
                              >
                                Kosongkan
                              </button>
                            )}
                          </div>
                        </div>

                        {loadingLyrics ? (
                          <div className="vinyl-lyrics-empty">
                            <Loader2 className="is-spinning" size={18} />
                            <span>Mengambil lirik lagu secara otomatis…</span>
                          </div>
                        ) : availableLines.length > 0 ? (
                          <div className="lyric-share__lines vinyl-lyrics-list">
                            {availableLines.slice(0, 120).map((line, index) => {
                              const checked = selected.includes(index);
                              return (
                                <label
                                  key={index}
                                  className={checked ? 'is-selected' : ''}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleLine(index)}
                                  />
                                  <span>{line}</span>
                                </label>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="vinyl-lyrics-empty">
                            <span>{lyricsError || 'Lirik otomatis belum tersedia untuk lagu ini.'}</span>
                            <button
                              type="button"
                              className="vinyl-link-btn"
                              onClick={() => setLyricSource('custom')}
                            >
                              Tulis lirik sendiri →
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="vinyl-field">
                        <div className="vinyl-field__head">
                          <label htmlFor="vinyl-custom-lyrics" className="vinyl-field__label">
                            Tulis atau Sunting Lirik (Enter 2× untuk jeda bait)
                          </label>
                          {availableLines.length > 0 && (
                            <button
                              type="button"
                              className="vinyl-link-btn"
                              onClick={() => {
                                const picked = [...selected].sort((a, b) => a - b).map(i => availableLines[i]).filter(Boolean);
                                setCustomText((picked.length ? picked : availableLines.slice(0, 4)).join('\n'));
                              }}
                            >
                              Isi dari Lirik Lagu
                            </button>
                          )}
                        </div>
                        <textarea
                          id="vinyl-custom-lyrics"
                          className="vinyl-textarea"
                          rows={4}
                          maxLength={600}
                          placeholder={"Tulis potongan lirik favoritmu di sini...\n\nBaris kosong otomatis menjadi jeda bait."}
                          value={customText}
                          onChange={e => setCustomText(e.target.value)}
                        />
                      </div>
                    )}

                    {nonEmptyChosen.length > 1 && (
                      <div className="vinyl-field">
                        <span className="vinyl-field__label">Sorot Baris (Highlight)</span>
                        <div className="feature-segments">
                          <button
                            type="button"
                            aria-pressed={config.highlightIndex === -1}
                            className={config.highlightIndex === -1 ? 'is-active' : ''}
                            onClick={() => updateConfig({ highlightIndex: -1 })}
                          >
                            Seragam
                          </button>
                          {nonEmptyChosen.slice(0, 6).map((_, idx) => {
                            const active = config.highlightIndex === idx;
                            return (
                              <button
                                key={idx}
                                type="button"
                                aria-pressed={active}
                                className={active ? 'is-active' : ''}
                                onClick={() => updateConfig({ highlightIndex: idx })}
                              >
                                Baris {idx + 1}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div className="vinyl-field-row">
                  <div className="vinyl-field">
                    <span className="vinyl-field__label">Gaya Huruf</span>
                    <div className="feature-segments">
                      {Object.keys(CARD_FONTS).map(f => {
                        const active = config.font === f;
                        return (
                          <button
                            key={f}
                            type="button"
                            aria-pressed={active}
                            className={active ? 'is-active' : ''}
                            onClick={() => updateConfig({ font: f })}
                          >
                            {f}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {config.mode !== 'song' && (
                    <div className="vinyl-field">
                      <span className="vinyl-field__label">Perataan Lirik</span>
                      <div className="feature-segments">
                        <button
                          type="button"
                          aria-pressed={config.lyricAlign === 'left'}
                          className={config.lyricAlign === 'left' ? 'is-active' : ''}
                          onClick={() => updateConfig({ lyricAlign: 'left' })}
                        >
                          Rata Kiri
                        </button>
                        <button
                          type="button"
                          aria-pressed={config.lyricAlign === 'center'}
                          className={config.lyricAlign === 'center' ? 'is-active' : ''}
                          onClick={() => updateConfig({ lyricAlign: 'center' })}
                        >
                          Tengah
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {config.mode !== 'song' && (
                  <div className="vinyl-field">
                    <label htmlFor="vinyl-lyric-scale" className="vinyl-field__label">
                      Ukuran Teks Lirik ({Math.round(config.lyricScale * 100)}%)
                    </label>
                    <input
                      id="vinyl-lyric-scale"
                      type="range"
                      min="0.82"
                      max="1.22"
                      step="0.04"
                      value={config.lyricScale}
                      onChange={e => updateConfig({ lyricScale: Number(e.target.value) })}
                      className="vinyl-range"
                    />
                  </div>
                )}

                <div className="vinyl-field-row">
                  <div className="vinyl-field">
                    <label htmlFor="vinyl-custom-title" className="vinyl-field__label">
                      Judul di Card
                    </label>
                    <input
                      id="vinyl-custom-title"
                      type="text"
                      className="vinyl-input"
                      maxLength={90}
                      value={config.customTitle ?? ''}
                      onChange={e => updateConfig({ customTitle: e.target.value })}
                      placeholder={track?.title || 'Judul lagu'}
                    />
                  </div>
                  <div className="vinyl-field">
                    <label htmlFor="vinyl-custom-artist" className="vinyl-field__label">
                      Nama Artis di Card
                    </label>
                    <input
                      id="vinyl-custom-artist"
                      type="text"
                      className="vinyl-input"
                      maxLength={70}
                      value={config.customArtist ?? ''}
                      onChange={e => updateConfig({ customArtist: e.target.value })}
                      placeholder={track?.artist || 'Nama artis'}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'controls' && (
              <div key="controls" className="vinyl-studio__section">
                <div className="vinyl-field">
                  <span className="vinyl-field__label">Kontrol Pemutar Musik</span>
                  <div className="feature-segments">
                    <button
                      type="button"
                      aria-pressed={Boolean(config.showControls)}
                      className={config.showControls ? 'is-active' : ''}
                      onClick={() => updateConfig({ showControls: true })}
                    >
                      Tampilkan Kontrol
                    </button>
                    <button
                      type="button"
                      aria-pressed={!config.showControls}
                      className={!config.showControls ? 'is-active' : ''}
                      onClick={() => updateConfig({ showControls: false })}
                    >
                      Sembunyikan
                    </button>
                  </div>
                </div>

                {config.showControls && (
                  <>
                    <div className="vinyl-field-row">
                      <div className="vinyl-field">
                        <span className="vinyl-field__label">Ikon Hati (Suka)</span>
                        <div className="feature-segments">
                          <button
                            type="button"
                            aria-pressed={!config.liked}
                            className={!config.liked ? 'is-active' : ''}
                            onClick={() => updateConfig({ liked: false })}
                          >
                            Outline ♡
                          </button>
                          <button
                            type="button"
                            aria-pressed={Boolean(config.liked)}
                            className={config.liked ? 'is-active' : ''}
                            onClick={() => updateConfig({ liked: true })}
                          >
                            Disukai ♥
                          </button>
                        </div>
                      </div>

                      <div className="vinyl-field">
                        <span className="vinyl-field__label">Tombol Tengah</span>
                        <div className="feature-segments">
                          <button
                            type="button"
                            aria-pressed={Boolean(config.playing)}
                            className={config.playing ? 'is-active' : ''}
                            onClick={() => updateConfig({ playing: true })}
                          >
                            Jeda ( || )
                          </button>
                          <button
                            type="button"
                            aria-pressed={!config.playing}
                            className={!config.playing ? 'is-active' : ''}
                            onClick={() => updateConfig({ playing: false })}
                          >
                            Putar ( ▶ )
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="vinyl-field">
                      <span className="vinyl-field__label">Garis Durasi Lagu (Progress Bar)</span>
                      <div className="feature-segments">
                        <button
                          type="button"
                          aria-pressed={!config.showProgress}
                          className={!config.showProgress ? 'is-active' : ''}
                          onClick={() => updateConfig({ showProgress: false })}
                        >
                          Tanpa Garis (Minimalis)
                        </button>
                        <button
                          type="button"
                          aria-pressed={Boolean(config.showProgress)}
                          className={config.showProgress ? 'is-active' : ''}
                          onClick={() => updateConfig({ showProgress: true })}
                        >
                          Tampilkan Durasi
                        </button>
                      </div>
                    </div>

                    {config.showProgress && (
                      <div className="vinyl-field">
                        <label htmlFor="vinyl-progress-pos" className="vinyl-field__label">
                          Posisi Waktu Lagu ({Math.round(config.progressRatio * 100)}%)
                        </label>
                        <input
                          id="vinyl-progress-pos"
                          type="range"
                          min="0.08"
                          max="0.92"
                          step="0.02"
                          value={config.progressRatio}
                          onChange={e => updateConfig({ progressRatio: Number(e.target.value) })}
                          className="vinyl-range"
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {error && <p role="alert" className="feature-error">{error}</p>}
        {notice && <p role="status" className="feature-notice">{notice}</p>}

        {                              }
        <div className="vinyl-studio__actions">
          <button
            type="button"
            className="feature-secondary vinyl-reset-btn"
            onClick={resetAll}
            title="Kembalikan ke pengaturan awal"
            aria-label="Reset desain card"
          >
            <RotateCcw size={17} />
          </button>
          <button
            type="button"
            className="feature-secondary"
            disabled={exporting}
            onClick={() => send(false)}
          >
            {exporting ? <Loader2 className="is-spinning" size={18} /> : <Download size={18} />}
            <span>Unduh PNG</span>
          </button>
          <button
            type="button"
            className="feature-primary"
            disabled={exporting}
            onClick={() => send(true)}
          >
            {exporting ? <Loader2 className="is-spinning" size={18} /> : <Share2 size={18} />}
            <span>Bagikan Card</span>
          </button>
        </div>
      </div>
    </FeatureDialog>
  );
}
