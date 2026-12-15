import { Suspense, lazy, memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Disc3, Guitar, ImagePlus, Languages, Loader2, LocateFixed, Maximize2, Minimize2, MoreHorizontal, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from 'lucide-react';
import { formatTime, usePlayer, usePlayerPosition } from './PlayerContext.jsx';
import { applyTint, tintFromImage, tintFromString } from '../lib/palette.js';
import { lyricCues, lyricCueFill, lyricDuration } from '../lib/lyricTiming.js';
import { artworkUrl } from '../lib/cover.js';
import { appStorage } from '../lib/accountStorage.js';
import { transposeChordMap } from '../lib/chords.js';
import { detectChordsFromUrl } from '../lib/chordDetect.js';
import { loadChordSheet } from '../lib/chordScrape.js';
import { parseChordSheet } from '../lib/chordSheet.js';
import { resolveAudioApi } from '../lib/audioSourceResolver.js';
const LyricShareDialog = lazy(() => import('./LyricShareDialog.jsx'));
const CombinedCardDialog = lazy(() => import('./CombinedCardDialog.jsx'));

// All timed lines use identical word boxes, whether active or not. This
// prevents line wrapping and scroll position from jumping at line changes.
function wordSpans(line, timing, ref) {
  if (!timing?.cues?.length) return line.text;
  return <span className="yt-lyrics__words" ref={ref} aria-label={line.text}>
    {timing.cues.map((cue, index) => <span className="yt-lyrics__word" data-word={index} key={index} aria-hidden="true">{cue.text}</span>)}
  </span>;
}

// Only the active line paints word progress. Read the one real audio clock so
// pause, seek and buffering never leave a CSS animation running ahead of audio.
function KaraokeText({ line, timing, syncOffset }) {
  const ref = useRef(null);
  const { currentTime } = usePlayerPosition();
  const { isPlaying } = usePlayer();
  const clockRef = useRef(currentTime);
  clockRef.current = currentTime;
  const paint = useCallback(() => {
    const audio = document.querySelector('audio[data-rikimusicfy-player="audio"]');
    const time = (audio && Number.isFinite(audio.currentTime) ? audio.currentTime : clockRef.current) + syncOffset;
    ref.current?.querySelectorAll('[data-word]').forEach((node, index) => {
      const fill = lyricCueFill(timing.cues[index], time);
      node.style.setProperty('--word-fill', `${fill.toFixed(2)}%`);
      // Move the soft gradient entirely off each end at 0% and 100%.
      node.style.setProperty('--word-edge', `${(fill * 1.28 - 14).toFixed(2)}%`);
      // Keep text geometry and its compositing layer unchanged at word
      // boundaries: mobile GPUs can flash when transforms/filters toggle here.
      const live = fill > 0 && fill < 100;
      node.classList.toggle('is-live', live);
      node.classList.toggle('is-sung', fill >= 100);
    });
  }, [timing, syncOffset]);
  useLayoutEffect(paint, [paint, currentTime]);
  useEffect(() => {
    let raf = 0;
    if (isPlaying) {
      const step = () => { paint(); raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    }
    return () => cancelAnimationFrame(raf);
  }, [paint, isPlaying]);
  return wordSpans(line, timing, ref);
}

function splitBracketText(text) {
  const s = String(text || '').trim();
  const m = s.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (!m) return null;
  const main = m[1].trim();
  const bracket = m[2].trim();
  if (!main || !bracket || main.length < 3) return null;
  return { main, bracket };
}

// Cocokkan chord sheet hasil scrape ke baris lirik yang sedang tampil:
// pertama lewat teks lirik yang persis, sisanya berurutan ke baris yang kosong.
function mapSheetToLines(parsed, lines) {
  const lyricIndexes = (lines || []).map((line, index) => ({ text: String(line?.text || '').trim(), index })).filter((entry) => entry.text);
  const next = {};
  if (!parsed?.lines?.length || !lyricIndexes.length) return next;
  const byText = new Map();
  for (const entry of parsed.lines) {
    if (!entry.chords) continue;
    const key = String(entry.expect || entry.text || '').trim().toLowerCase();
    if (key && !byText.has(key)) byText.set(key, entry.chords);
  }
  let cursor = 0;
  for (const line of lyricIndexes) {
    const chords = byText.get(line.text.toLowerCase());
    if (!chords) continue;
    next[line.index] = chords;
  }
  for (const entry of parsed.lines) {
    if (!entry.chords) continue;
    const key = String(entry.expect || entry.text || '').trim().toLowerCase();
    if (key && byText.get(key) === entry.chords) { byText.delete(key); continue; }
    while (cursor < lyricIndexes.length && next[lyricIndexes[cursor].index]) cursor += 1;
    if (cursor >= lyricIndexes.length) break;
    next[lyricIndexes[cursor].index] = entry.chords;
    cursor += 1;
  }
  return next;
}

// Cadangan saat ChordTela tidak punya lagunya: analisis audio lagu di perangkat.
async function detectFromAudioUrl({ track, lines, duration, audioElement, getAudioTrack, signal, onProgress }) {
  const usable = (value) => typeof value === 'string' && (value.startsWith('/api/audio?') || value.startsWith('blob:'));
  const liveSrc = audioElement ? audioElement.getAttribute('src') : '';
  const fromPlayer = (() => { try { return getAudioTrack?.(); } catch { return null; } })();
  let url = [liveSrc, fromPlayer?.id === track?.id ? fromPlayer?.audio : '', track?.audio].find(usable) || '';
  if (!url && track?.videoId) {
    try {
      const data = await resolveAudioApi({ v: track.videoId, title: track.title || '', artist: track.artist || '' }, { signal });
      const stream = data?.result?.stream?.proxy || data?.result?.download?.proxy;
      if (usable(stream)) url = stream;
    } catch {                           }
  }
  if (!url) return null;
  try {
    const result = await detectChordsFromUrl(url, {
      signal, lines,
      duration: Number(duration) || lyricDuration(track?.duration) || 0,
      onProgress: (value) => onProgress?.(value),
    });
    return result?.chords && Object.keys(result.chords).length ? result.chords : null;
  } catch { return null; }
}

// Setiap baris bisa punya kunci gitar sendiri. Kuncinya ditampilkan di atas
// teks (bukan menggeser tata letak karaoke) supaya sorotan kata tetap stabil.
const LyricsRows = memo(function LyricsRows({ lines, timings, activeIndex, onSeek, translations, syncOffset, duetSides, chords }) {
  return <ol>{lines.map((line, index) => {
    const active = index === activeIndex;
    const time = line.time == null ? NaN : Number(line.time);
    const canSeek = Boolean(onSeek) && Number.isFinite(time) && time >= 0;
    const translation = String(translations[index] || '').trim();
    const bracketInfo = splitBracketText(line.text);
    const displayText = bracketInfo ? bracketInfo.main : line.text;
    const bracketText = bracketInfo ? bracketInfo.bracket : '';
    let displayTiming = timings[index];
    let displayLine = line;
    if (bracketInfo && displayTiming?.cues?.length) {
      const displayWords = displayText.match(/\S+\s*/gu) || [];
      if (displayWords.length && displayTiming.cues.length > displayWords.length) {
        const sliced = displayTiming.cues.slice(0, displayWords.length);
        if (sliced.length === displayWords.length) {
          displayTiming = { ...displayTiming, cues: sliced };
          displayLine = { ...line, text: displayText };
        }
      } else if (displayWords.length) {
        displayLine = { ...line, text: displayText };
      }
    } else if (bracketInfo) {
      displayLine = { ...line, text: displayText };
    }
    const content = active ? <KaraokeText line={displayLine} timing={displayTiming} syncOffset={syncOffset} /> : wordSpans(displayLine, displayTiming);
    const duetSide = duetSides?.[index] || null;
    const duetClass = duetSide ? ` duet-${duetSide}` : '';
    const chordText = String(chords?.[index] || '').trim();
    return <li key={`${line.time ?? ''}-${index}`} data-index={index} data-distance={activeIndex < 0 ? 0 : Math.min(3, Math.abs(index - activeIndex))} data-passed={activeIndex >= 0 && index < activeIndex ? 'true' : undefined} className={`${active ? 'is-active' : ''}${duetClass}`.trim()}>
      {chordText ? <span className="lyric-chords__line-chords">{chordText.split(/\s+/).filter(Boolean).map((chord, chordIndex) => (
        <b key={`${chord}-${chordIndex}`} className="lyric-chords__chip">{chord}</b>))}</span> : null}
      {canSeek ? <button type="button" onClick={() => onSeek(Math.max(0, time - syncOffset))} aria-current={active ? 'true' : undefined}>{content}</button> : <span>{content}</span>}
      {bracketText ? <span className="yt-lyrics__paren">{bracketText}</span> : null}
      {translation ? <em>{translation}</em> : null}
    </li>;
  })}</ol>;
});

const EMPTY = [];

// Immersive lyrics, based on the user's video: big left-aligned words, a warm
// cover-derived ambient background and the track/seek/volume dock at the bottom.
const PROVIDER_LABELS = {
  betterlyrics: 'BetterLyrics', lyricsplus: 'LyricsPlus', lrcred: 'lrc.red / BiniLyrics', paxsenix: 'Paxsenix',
  lrclib: 'LrcLib', simpmusic: 'SimpMusic', kugou: 'Kugou', ytmusic: 'YouTube Music', ytsubtitle: 'YouTube Subtitle',
  unison: 'Unison', kapanlagi: 'KapanLagi', rri: 'RRI', plain: 'lyrics.ovh', transcribe: 'Transkrip audio',
};
export function providerLabel(provider) {
  const key = String(provider || '').toLowerCase();
  return key && key !== 'none' ? (PROVIDER_LABELS[key] || provider) : '';
}

export default function LyricsScreen({
  track, lines = EMPTY, activeIndex = -1, status = '', loading = false,
  currentTime = 0, duration = 0, onSeek, onClose, translated = EMPTY,
  translation, onToggleTranslation, translationLoading = false, syncOffset = 0,
  onSyncChange, estimated = false, isCurrentTrack = true, onPlay, provider = '',
}) {
  const { isPlaying, togglePlayback, previous, next, volume, setVolume, audioElement, getAudioTrack } = usePlayer();
  const [showTranslation, setShowTranslation] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [activeOutOfView, setActiveOutOfView] = useState(false);
  // Kunci gitar: data per lagu di perangkat + tombol aktifkan/nonaktifkan.
  const chordKey = `soft-sound-chords:${track?.videoId || track?.title || ''}`;
  const [chordMap, setChordMap] = useState({});
  const [chordsOn, setChordsOn] = useState(false);
  const [chordSource, setChordSource] = useState('');
  const [chordCredit, setChordCredit] = useState('');
  const [chordDetecting, setChordDetecting] = useState(false);
  const [chordProgress, setChordProgress] = useState(0);
  const [chordError, setChordError] = useState('');
  const detectRef = useRef(null);
  const [chordTranspose, setChordTranspose] = useState(0);
  const [fullscreen, setFullscreen] = useState(() => {
    try { return appStorage.getItem('soft-sound-lyrics-fullscreen') === '1'; } catch { return false; }
  });
  const [tint, setTint] = useState(() => tintFromString(track?.title || 'Zutify'));
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const menuRef = useRef(null);
  const moreRef = useRef(null);
  const closeRef = useRef(null);
  const activeRef = useRef(activeIndex);
  const suspendedUntil = useRef(0);
  const resumeTimer = useRef(0);
  const visibilityFrame = useRef(0);
  const firstScroll = useRef(true);
  const previousVolume = useRef(volume || .7);
  const uid = useId().replace(/:/g, '');
  activeRef.current = activeIndex;

  const artwork = artworkUrl(track?.artwork || '/assets/music-cover.svg');
  const all = useMemo(() => Array.isArray(lines) ? lines.filter((line) => line && String(line.text || '').trim()) : [], [lines]);
  const isDuet = useMemo(() => {
    const t = String(track?.title || '');
    const a = String(track?.artist || '');
    if (/\(.*\b(with|feat\.?|ft\.?|duet)\b.*\)/i.test(t)) return true;
    const lowT = t.toLowerCase();
    const lowA = a.toLowerCase();
    if (lowA.includes(',') || lowA.includes('&') || /\bfeat\b/i.test(a)) return true;
    if (/\bwith\b/i.test(lowT) && lowT.includes('&')) return true;
    if (/&/.test(t) && /with/i.test(t)) return true;
    // fallback: artist string punya banyak nama
    const artistCount = a.split(/[,&]/).filter(x=>x.trim()).length;
    if (artistCount >= 2) return true;
    return false;
  }, [track?.title, track?.artist]);
  const duetSides = useMemo(() => {
    if (!isDuet || !all.length) return null;
    const freq = new Map();
    for (const l of all) {
      const k = String(l.text||'').trim().toLowerCase();
      if (!k) continue;
      freq.set(k, (freq.get(k)||0)+1);
    }
    const chorusKeywords = ["genggam tanganku","kota ini tak sama","masih rasa ingin","habiskan waktu","mungkin tiga"];
    const isChorus = (text) => {
      const low = String(text||'').toLowerCase();
      if (chorusKeywords.some(k=> low.includes(k))) return true;
      return (freq.get(low.trim())||0) >= 3;
    };
    const sides=[];
    let toggle=0;
    for (let i=0;i<all.length;i++){
      const text = all[i].text||'';
      if (!String(text).trim()) { sides.push('center'); continue; }
      if (isChorus(text)) sides.push('center');
      else { sides.push(toggle===0?'left':'right'); toggle=1-toggle; }
    }
    return sides;
  }, [isDuet, all]);
  const safeDuration = lyricDuration(duration) || lyricDuration(track?.duration);
  const safeTime = isCurrentTrack ? Math.max(0, Number(currentTime) || 0) : 0;
  const progress = safeDuration ? Math.min(100, safeTime / safeDuration * 100) : 0;
  const timings = useMemo(() => all.map((line, index) => lyricCues(line, all[index + 1], safeDuration)), [all, safeDuration]);
  const translations = showTranslation && Array.isArray(translated) ? translated : EMPTY;
  const hasTimeline = all.some((line) => line.time != null);
  const hasWordTiming = timings.some((timing) => !timing.estimated && timing.cues.length);
  const playingThis = isCurrentTrack && isPlaying;
  const playback = onPlay || togglePlayback;

  useEffect(() => {
    let alive = true;
    tintFromImage(artwork).then((value) => { if (alive) setTint(value); });
    return () => { alive = false; };
  }, [artwork]);
  useLayoutEffect(() => { applyTint(rootRef.current, tint); }, [tint]);

  useEffect(() => {
    try {
      const saved = JSON.parse(appStorage.getItem(chordKey) || 'null');
      const map = saved && typeof saved === 'object' ? saved.map : null;
      const clean = {};
      for (const [index, value] of Object.entries(map && typeof map === 'object' ? map : {})) {
        if (/^\d+$/.test(index) && typeof value === 'string' && value.trim()) clean[index] = value.slice(0, 60);
      }
      setChordMap(clean);
      setChordsOn(Boolean(saved?.on) && Object.keys(clean).length > 0);
      setChordSource(typeof saved?.source === 'string' ? saved.source : '');
      setChordTranspose(Number.isFinite(Number(saved?.transpose)) ? Math.max(-11, Math.min(11, Math.round(Number(saved.transpose)))) : 0);
    } catch { setChordMap({}); setChordsOn(false); setChordSource(''); setChordTranspose(0); }
  }, [chordKey]);

  const saveChords = useCallback((map, on = true, source = 'manual') => {
    const clean = {};
    for (const [index, value] of Object.entries(map || {})) {
      if (/^\d+$/.test(index) && typeof value === 'string' && value.trim()) clean[index] = value.trim().slice(0, 60);
    }
    const hasChords = Object.keys(clean).length > 0;
    setChordMap(clean);
    setChordsOn(on && hasChords);
    setChordSource(hasChords ? source : '');
    try { appStorage.setItem(chordKey, JSON.stringify({ map: clean, on: on && hasChords, transpose: chordTranspose, source })); } catch {                                                   }
  }, [chordKey, chordTranspose]);

  const clearChords = useCallback(() => {
    setChordMap({}); setChordsOn(false); setChordSource(''); setChordError('');
    try { appStorage.removeItem(chordKey); } catch {               }
  }, [chordKey]);

  // SATU tombol, tanpa menu: tekan tombol gitar → chord lagu ini langsung
  // diambil dari ChordTela lalu ditempel ke baris lirik. Kalau ChordTela tidak
  // punya lagunya, audio lagu dianalisis di perangkat sebagai cadangan.
  const loadChords = useCallback(async () => {
    if (!all.length) { setChordError('Lirik belum tersedia untuk lagu ini.'); return; }
    if (detectRef.current) { detectRef.current.abort(); return; }
    const controller = new AbortController();
    detectRef.current = controller;
    setChordDetecting(true); setChordProgress(.06); setChordError('');
    try {
      const found = await loadChordSheet({ title: track?.title || '', artist: track?.artist || '', signal: controller.signal });
      if (controller.signal.aborted) return;
      setChordProgress(.6);
      const next = mapSheetToLines(parseChordSheet(found.text), all);
      if (!Object.keys(next).length) throw new Error('Chord ditemukan, tetapi tidak ada baris lirik yang cocok.');
      saveChords(next, true, 'chordtela');
      setChordCredit(found.url);
      setChordsOn(true);
      setChordProgress(1);
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return;
      const fallback = await detectFromAudioUrl({ track, lines: all, duration, audioElement, getAudioTrack, signal: controller.signal, onProgress: setChordProgress });
      if (controller.signal.aborted) return;
      if (fallback) { saveChords(fallback, true, 'auto'); setChordCredit(''); setChordsOn(true); }
      else setChordError(error?.message || 'Chord lagu ini belum bisa diambil. Coba lagi.');
    } finally {
      if (detectRef.current === controller) detectRef.current = null;
      setChordDetecting(false); setChordProgress(0);
    }
  }, [all, audioElement, getAudioTrack, duration, track, saveChords]);

  const toggleChords = useCallback(() => {
    setChordsOn((previous) => {
      const next = !previous;
      try { appStorage.setItem(chordKey, JSON.stringify({ map: chordMap, on: next, transpose: chordTranspose, source: chordSource })); } catch {               }
      return next;
    });
  }, [chordKey, chordMap, chordTranspose, chordSource]);

  const chordsForRows = useMemo(() => (chordsOn ? transposeChordMap(chordMap, chordTranspose) : EMPTY), [chordsOn, chordMap, chordTranspose]);

  const toggleFullscreen = useCallback(() => {
    setFullscreen((previous) => {
      const next = !previous;
      try { appStorage.setItem('soft-sound-lyrics-fullscreen', next ? '1' : '0'); } catch {               }
      return next;
    });
  }, []);

  useEffect(() => {
    firstScroll.current = true;
    suspendedUntil.current = 0;
    setBrowsing(false); setActiveOutOfView(false); setShowTranslation(false); setMenuOpen(false);
    setChordDetecting(false); setChordProgress(0); setChordError('');
    detectRef.current?.abort(); detectRef.current = null;
    closeRef.current?.focus({ preventScroll: true });
    window.clearTimeout(resumeTimer.current);
    cancelAnimationFrame(visibilityFrame.current);
  }, [track?.id, track?.videoId, track?.title]);

  useEffect(() => {
    if (!browsing) setActiveOutOfView(false);
  }, [browsing]);

  useLayoutEffect(() => {
    const oldOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    // A modal must not leave the underlying player/home controls in the
    // keyboard or accessibility tree. Restore each sibling's earlier state.
    // Presence is display:contents, but it is still a DOM parent. Inert the
    // actual app siblings, not the modal's empty animation-wrapper siblings.
    const layer = rootRef.current?.closest('.presence') || rootRef.current;
    const siblings = Array.from(layer?.parentElement?.children || [])
      .filter((node) => node !== layer)
      .map((node) => ({ node, inert: node.inert }));
    siblings.forEach(({ node }) => { node.inert = true; });
    return () => {
      siblings.forEach(({ node, inert }) => { node.inert = inert; });
      document.body.style.overflow = oldOverflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus?.({ preventScroll: true });
      window.clearTimeout(resumeTimer.current);
      cancelAnimationFrame(visibilityFrame.current);
    };
  }, []);

  // Scroll from real row geometry, not a fixed line height (long lines wrap).
  const scrollActive = useCallback((force = false, immediate = false) => {
    const list = listRef.current;
    if (!list || activeRef.current < 0 || (!force && Date.now() < suspendedUntil.current)) return;
    const row = list.querySelector(`[data-index="${activeRef.current}"]`);
    if (!row) return;
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const target = list.scrollTop + rowRect.top - listRect.top - list.clientHeight * .3 + rowRect.height / 2;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ top: Math.max(0, target), behavior: immediate || reduce ? 'instant' : 'smooth' });
  }, []);

  // Tombol "Ikuti lirik" baru relevan setelah baris yang sedang diputar benar-
  // benar keluar dari area baca. Scroll manual saja tidak cukup untuk
  // memunculkannya: selama lirik aktif masih terlihat, biarkan pengguna
  // membaca tanpa tombol mengambang.
  const updateActiveVisibility = useCallback(() => {
    const list = listRef.current;
    const index = activeRef.current;
    if (!list || index < 0) { setActiveOutOfView(false); return; }
    const row = list.querySelector(`[data-index="${index}"]`);
    if (!row) { setActiveOutOfView(false); return; }
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (listRect.height <= 0 || rowRect.height <= 0) { setActiveOutOfView(false); return; }
    const visibleHeight = Math.max(0, Math.min(rowRect.bottom, listRect.bottom) - Math.max(rowRect.top, listRect.top));
    // Keep the control hidden while any part of the synchronized line is still
    // visible. Show it only once that row has completely left the lyrics viewport.
    setActiveOutOfView(visibleHeight <= 0);
  }, []);
  const queueVisibilityCheck = useCallback(() => {
    cancelAnimationFrame(visibilityFrame.current);
    visibilityFrame.current = requestAnimationFrame(updateActiveVisibility);
  }, [updateActiveVisibility]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      scrollActive(false, firstScroll.current);
      if (!loading && activeIndex >= 0) firstScroll.current = false;
      queueVisibilityCheck();
    });
    return () => cancelAnimationFrame(raf);
  }, [activeIndex, loading, all.length, showTranslation, scrollActive, queueVisibilityCheck]);

  useEffect(() => {
    const list = listRef.current;
    const onLayout = () => { scrollActive(false, true); queueVisibilityCheck(); };
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onLayout) : null;
    if (list) {
      observer?.observe(list);
      // Font loading/wrapped lines can change the lyric content height without
      // resizing its scroller. Recenter after the real glyph layout settles.
      const content = list.querySelector('ol');
      if (content) observer?.observe(content);
    }
    let alive = true;
    const onFontsReady = () => { if (alive) onLayout(); };
    document.fonts?.ready.then(onFontsReady);
    document.fonts?.addEventListener('loadingdone', onFontsReady);
    return () => { alive = false; observer?.disconnect(); document.fonts?.removeEventListener('loadingdone', onFontsReady); };
  }, [scrollActive, queueVisibilityCheck, all.length]);

  const suspendScroll = useCallback(() => {
    suspendedUntil.current = Date.now() + 5000;
    setBrowsing(true);
    queueVisibilityCheck();
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      setBrowsing(false);
      setActiveOutOfView(false);
      scrollActive(true);
    }, 5100);
  }, [queueVisibilityCheck, scrollActive]);
  const resumeScroll = useCallback(() => {
    window.clearTimeout(resumeTimer.current);
    suspendedUntil.current = 0;
    setBrowsing(false);
    setActiveOutOfView(false);
    setMenuOpen(false);
    scrollActive(true);
  }, [scrollActive]);
  const seekLine = useCallback((time) => {
    suspendedUntil.current = 0;
    setBrowsing(false);
    setActiveOutOfView(false);
    window.clearTimeout(resumeTimer.current);
    onSeek?.(time);
  }, [onSeek]);
  const manualScroll = useCallback(() => {
    suspendScroll();
    queueVisibilityCheck();
  }, [queueVisibilityCheck, suspendScroll]);

  const toggleTranslation = useCallback(() => {
    const nextValue = !showTranslation;
    setShowTranslation(nextValue);
    if (nextValue && !translated.length) onToggleTranslation?.();
  }, [showTranslation, translated.length, onToggleTranslation]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (event) => {
      if (!menuRef.current?.contains(event.target) && !moreRef.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [menuOpen]);

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (menuOpen) { setMenuOpen(false); moreRef.current?.focus(); }
      else onClose?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = Array.from(rootRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]') || [])
      .filter((node) => node.getClientRects().length);
    const first = focusables[0], last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };
  const toggleMute = () => {
    if (volume > 0) { previousVolume.current = volume; setVolume(0); }
    else setVolume(previousVolume.current || .7);
  };

  return <div className={`yt-lyrics ${browsing ? 'is-browsing' : ''} ${fullscreen ? 'is-fullscreen' : ''}`} ref={rootRef} role="dialog" aria-modal="true" aria-label={`Lirik ${track?.title || ''}`} onKeyDown={onKeyDown} data-lyrics-version="immersive-v2">
    <div className="yt-lyrics__bg" aria-hidden="true"><img src={artwork} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} /></div>
    <header className="yt-lyrics__top">
      <div className="yt-lyrics__top-group">
        <button type="button" className="yt-lyrics__round" ref={closeRef} onClick={onClose} aria-label="Tutup lirik"><ChevronDown size={23} strokeWidth={2} /></button>
        {                                                                       
                                                                             
                                                      }
        <button type="button" className={`yt-lyrics__round yt-lyrics__chord-toggle ${chordsOn ? 'is-on' : ''}`}
          onClick={() => { if (chordDetecting) return; if (Object.keys(chordMap).length) toggleChords(); else loadChords(); }}
          aria-pressed={chordsOn} aria-busy={chordDetecting}
          aria-label={chordDetecting ? 'Mengambil kunci gitar' : chordsOn ? 'Sembunyikan kunci gitar' : 'Tampilkan kunci gitar'}
          title={chordDetecting ? 'Mengambil kunci gitar…' : chordsOn ? 'Sembunyikan kunci gitar' : 'Tampilkan kunci gitar'}>
          {chordDetecting ? <Loader2 className="is-spinning" size={20} strokeWidth={1.8} /> : <Guitar size={20} strokeWidth={1.8} />}
        </button>
      </div>
      <span className="yt-lyrics__handle" aria-hidden="true" />
      <div className="yt-lyrics__top-group">
        <button type="button" className={`yt-lyrics__round ${fullscreen ? 'is-on' : ''}`} onClick={toggleFullscreen} aria-pressed={fullscreen} aria-label={fullscreen ? 'Keluar dari lirik layar penuh' : 'Lirik layar penuh'}><Maximize2 size={19} strokeWidth={1.8} /></button>
        <button type="button" className={`yt-lyrics__round ${showTranslation ? 'is-on' : ''}`} onClick={toggleTranslation} aria-pressed={showTranslation} aria-label="Terjemahan Bahasa Indonesia" disabled={translationLoading}><Languages size={20} strokeWidth={1.8} /></button>
      </div>
    </header>

    <div className={`yt-lyrics__list ${isDuet ? 'is-duet' : ''} ${chordsOn ? 'has-chords' : ''} ${fullscreen ? 'is-fullscreen' : ''}`} ref={listRef} tabIndex={0} aria-label="Lirik lagu, gulir untuk membaca"
      // Scroll events may arrive late after smooth scrolling or image/font
      // layout changes. Only explicit user input starts manual browsing.
      onScroll={() => { if (Date.now() < suspendedUntil.current) suspendScroll(); queueVisibilityCheck(); }}
      onWheel={manualScroll} onTouchMove={manualScroll} onPointerDown={manualScroll}
      onPointerMove={(event) => { if (event.buttons) manualScroll(); }}
      onKeyDown={(event) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) { event.stopPropagation(); manualScroll(); } }}>
      {loading ? <div className="yt-lyrics__skeleton" role="status" aria-label="Memuat lirik"><i /><i /><i /><i /><i /></div> : null}
      {!loading && !all.length ? <p className="yt-lyrics__empty">{status || 'Lirik belum tersedia untuk lagu ini.'}</p> : null}
      {!loading && all.length ? <LyricsRows lines={all} timings={timings} activeIndex={activeIndex} onSeek={onSeek ? seekLine : undefined} translations={translations} syncOffset={syncOffset} duetSides={duetSides} chords={chordsForRows} /> : null}
      {translation?.error && showTranslation ? <p className="yt-lyrics__empty" role="status">{translation.error}</p> : null}
    </div>

    {browsing && activeOutOfView && activeIndex >= 0 ? <button type="button" className="yt-lyrics__follow" onClick={resumeScroll}><LocateFixed size={15} /> Ikuti lirik</button> : null}

    <footer className="yt-lyrics__bottom">
      <div className="yt-lyrics__trackrow">
        <button type="button" className={`yt-lyrics__artwork ${!playingThis ? 'is-paused' : ''}`} onClick={playback} aria-label={playingThis ? 'Jeda musik' : 'Putar musik'}>
          <img src={artwork} alt="" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = '/assets/music-cover.svg'; }} />
          <span>{playingThis ? <Pause size={22} fill="currentColor" strokeWidth={0} /> : <Play size={22} fill="currentColor" strokeWidth={0} />}</span>
        </button>
        <div className="yt-lyrics__track"><strong>{track?.title || 'Belum ada lagu'}</strong><small>{track?.artist || 'Pilih lagu untuk melihat lirik'}</small></div>
        <button type="button" className="yt-lyrics__round" onClick={() => setCardOpen(true)} aria-label="Bagikan Card Lagu / Lirik" title="Buat Card Lagu / Lirik"><Disc3 size={21} strokeWidth={1.8} /></button>
        <button type="button" className="yt-lyrics__round" onClick={onClose} aria-label="Kembali ke pemutar"><Minimize2 size={23} strokeWidth={1.8} /></button>
        <button type="button" className="yt-lyrics__round" ref={moreRef} onClick={() => setMenuOpen((value) => !value)} aria-label="Opsi lirik" aria-expanded={menuOpen} aria-controls={`lyr-menu-${uid}`}><MoreHorizontal size={23} strokeWidth={2.5} /></button>
      </div>
      <div className="yt-lyrics__seek">
        <label className="sr-only" htmlFor={`lyr-seek-${uid}`}>Posisi lagu</label>
        <input id={`lyr-seek-${uid}`} type="range" min="0" max={safeDuration || 1} step="0.1" value={Math.min(safeTime, safeDuration || 1)}
          onChange={(event) => onSeek?.(Number(event.target.value))} disabled={!onSeek || !safeDuration}
          aria-valuetext={`${formatTime(safeTime)} dari ${formatTime(safeDuration)}`} style={{ '--fill': `${progress}%` }} />
        <div className="yt-lyrics__times"><span>{formatTime(safeTime)}</span><span>-{formatTime(Math.max(0, safeDuration - safeTime))}</span></div>
      </div>
      <div className="yt-lyrics__volume">
        <button type="button" className="yt-lyrics__round" onClick={toggleMute} aria-label={volume > 0 ? 'Bisukan volume' : 'Aktifkan volume'}>{volume > 0 ? <Volume1 size={22} strokeWidth={1.8} /> : <VolumeX size={22} strokeWidth={1.8} />}</button>
        <label className="sr-only" htmlFor={`lyr-volume-${uid}`}>Volume</label>
        <input id={`lyr-volume-${uid}`} type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(Number(event.target.value))} aria-valuetext={`${Math.round(volume * 100)} persen`} style={{ '--fill': `${volume * 100}%` }} />
        <button type="button" className="yt-lyrics__round" onClick={() => setVolume(1)} aria-label="Volume maksimum"><Volume2 size={22} strokeWidth={1.8} /></button>
      </div>
      {menuOpen ? <div className="yt-lyrics__menu" id={`lyr-menu-${uid}`} ref={menuRef} role="group" aria-label="Opsi lirik">
        <div className="yt-lyrics__controls">
          <button type="button" onClick={previous} aria-label="Lagu sebelumnya" disabled={!isCurrentTrack}><SkipBack size={23} fill="currentColor" strokeWidth={0} /></button>
          <button type="button" className="yt-lyrics__play" onClick={playback} aria-label={playingThis ? 'Jeda musik' : 'Putar musik'}>{playingThis ? <Pause size={23} fill="currentColor" strokeWidth={0} /> : <Play size={23} fill="currentColor" strokeWidth={0} />}</button>
          <button type="button" onClick={next} aria-label="Lagu berikutnya" disabled={!isCurrentTrack}><SkipForward size={23} fill="currentColor" strokeWidth={0} /></button>
        </div>
        <button type="button" onClick={() => { setMenuOpen(false);setCardOpen(true); }}><Disc3 size={19} />Bagikan Card Lagu / Lirik (Vinyl)</button>
        <button type="button" onClick={() => { setMenuOpen(false);setShareOpen(true); }} disabled={!all.length}><ImagePlus size={19} />Bagikan Lirik sebagai Gambar</button>
        <button type="button" onClick={toggleTranslation} disabled={translationLoading}><Languages size={19} />{translationLoading ? 'Menerjemahkan…' : showTranslation ? 'Sembunyikan terjemahan' : 'Terjemahan Bahasa Indonesia'}</button>
        {hasTimeline && onSyncChange ? <div className="yt-lyrics__sync" role="group" aria-label="Sesuaikan sinkronisasi lirik">
          <span>Sinkron lirik</span>
          <div className="yt-lyrics__sync-controls">
            <button type="button" onClick={() => onSyncChange(Math.max(-30, Math.round((syncOffset - 0.5) * 10) / 10))} aria-label="Lirik lebih lambat 0,5 detik">−0,5 dtk</button>
            <strong aria-live="polite">{syncOffset > 0 ? `+${syncOffset.toFixed(1)}` : syncOffset.toFixed(1)} dtk</strong>
            <button type="button" onClick={() => onSyncChange(Math.min(30, Math.round((syncOffset + 0.5) * 10) / 10))} aria-label="Lirik lebih cepat 0,5 detik">+0,5 dtk</button>
            {syncOffset !== 0 ? <button type="button" onClick={() => onSyncChange(0)} aria-label="Atur ulang sinkronisasi">Reset</button> : null}
          </div>
          <small>Lirik terlambat? Tekan +0,5 dtk. Terlalu cepat? Tekan −0,5 dtk.</small>
        </div> : null}
        {activeIndex >= 0 ? <button type="button" onClick={resumeScroll}><LocateFixed size={19} />Ikuti lirik yang diputar</button> : null}
        <p>{!hasTimeline ? 'Lirik teks penuh — waktu belum tersedia.' : estimated ? 'Waktu lirik dan sorotan kata diperkirakan.' : hasWordTiming ? 'Tersinkron per kata dari penyedia lirik.' : 'Waktu per baris; sorotan kata diperkirakan.'}{providerLabel(provider) ? ` Sumber: ${providerLabel(provider)}.` : ''}</p>
      </div> : null}
    </footer>
    {chordsOn && chordCredit ? <p className="yt-lyrics__chordsrc">Kunci gitar dari ChordTela</p> : null}
    {shareOpen && <Suspense fallback={null}><LyricShareDialog track={track} lines={all} activeIndex={activeIndex} onClose={() => setShareOpen(false)} onOpenVinyl={() => { setShareOpen(false); setCardOpen(true); }} /></Suspense>}
    {cardOpen && <Suspense fallback={null}><CombinedCardDialog track={track} lines={all} activeIndex={activeIndex} onClose={() => setCardOpen(false)} /></Suspense>}
  </div>;
}
