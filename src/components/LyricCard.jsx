import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, FileText, Languages, Loader2, Maximize2, Pause, Play, Share2, SkipBack, SkipForward } from 'lucide-react';
import { usePlayer } from './PlayerContext.jsx';
import ArtworkImage from './ArtworkImage.jsx';
import LoadingState from './LoadingState.jsx';
import { postApi } from '../lib/api.js';
import { lyricDuration } from '../lib/lyricTiming.js';
import { tintFromLoadedImage } from '../lib/palette.js';

export default function LyricCard({
  track, lines = [], activeIndex = -1, status = '', loading = false,
  currentTime = 0, duration = 0, onSeek, defaultTranslation = false,
  onClose, onExpand, full = false, label = 'Lirik',
}) {
  const { isPlaying, togglePlayback, previous, next } = usePlayer();
  const [translated, setTranslated] = useState(null);
  const [translationState, setTranslationState] = useState({ loading: false, error: '' });
  const [showTranslation, setShowTranslation] = useState(defaultTranslation);
  const translationAbort = useRef(null);
  const progressId = useId();
  const cardRef = useRef(null);
  useEffect(() => {
    translationAbort.current?.abort();
    setTranslated(null);
    setShowTranslation(defaultTranslation);
    setTranslationState({ loading: false, error: '' });
    return () => translationAbort.current?.abort();
  }, [track?.id, track?.videoId, defaultTranslation]);

  const all = Array.isArray(lines) ? lines.filter((line) => line && String(line.text || '').trim()) : [];
  const safeDuration = lyricDuration(duration) || lyricDuration(track?.duration);
  const progress = safeDuration > 0 ? Math.min(100, Math.max(0, (Number(currentTime) || 0) / safeDuration * 100)) : 0;
  const artwork = track?.artwork || '/assets/music-cover.svg';
  const requestTranslation = async () => {
    const nextValue = !showTranslation;
    setShowTranslation(nextValue);
    if (!nextValue || translated || translationState.loading || !all.length) return;
    const controller = new AbortController();
    translationAbort.current?.abort();
    translationAbort.current = controller;
    setTranslationState({ loading: true, error: '' });
    try {
      const data = await postApi('translate', {
        lines: all.slice(0, 250).map((line) => line.text), to: 'id', title: track?.title, artist: track?.artist,
      }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setTranslated(Array.isArray(data.translations) ? data.translations : []);
      setTranslationState({ loading: false, error: '' });
    } catch (error) {
      if (controller.signal.aborted) return;
      setTranslationState({ loading: false, error: error?.message || 'Terjemahan belum tersedia.' });
      setShowTranslation(false);
    }
  };
  const visible = showTranslation && translated
    ? all.map((line, index) => ({ ...line, text: String(translated[index] || '').trim() || line.text })) : all;
  const focus = activeIndex >= 0 ? activeIndex : 0;
  const windowSize = full ? 250 : 6;
  const start = visible.length <= windowSize ? 0 : Math.max(0, Math.min(visible.length - windowSize, focus - 2));
  const shown = visible.slice(start, start + windowSize);
  const hasTimeline = all.some((line) => line.time != null);
  const blockRef = useRef(null);
  useEffect(() => {
    if (!full || activeIndex < 0) return;
    const block = blockRef.current, row = block?.querySelector('li.is-active');
    if (!block || !row) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    block.scrollTo({ top: Math.max(0, row.offsetTop - block.clientHeight / 2 + row.clientHeight / 2), behavior: reduced ? 'auto' : 'smooth' });
  }, [full, activeIndex]);

  return <section ref={cardRef} className={`lg-card ${full ? 'lg-card--full' : ''}`} aria-label={`Lirik ${track?.title || ''}`}>
    <div className="lg-topline">
      <span className="lg-label"><FileText size={13} aria-hidden="true" />{label}</span>
      <div className="lg-actions">
        <button className="lg-icon" type="button" onClick={requestTranslation} disabled={loading || !all.length || translationState.loading} aria-busy={translationState.loading} aria-pressed={showTranslation} aria-label="Terjemahan Bahasa Indonesia" title="Terjemahan Bahasa Indonesia">{translationState.loading ? <Loader2 size={18} className="is-spinning" /> : <Languages size={18} />}</button>
        {onExpand && <button className="lg-icon" type="button" onClick={onExpand} aria-label="Buka lirik layar penuh" title="Buka lirik layar penuh"><Maximize2 size={17} /></button>}
        {full && onClose && <button className="lg-icon" type="button" onClick={onClose} aria-label="Tutup lirik"><ChevronDown size={20} /></button>}
      </div>
    </div>
    <header className="lg-head">
      <div className="lg-track">
        <ArtworkImage src={artwork} alt="" loading="lazy" onLoad={(event) => cardRef.current?.style.setProperty('--card-tint', tintFromLoadedImage(event.currentTarget).tint)} />
        <div><strong>{track?.title || 'Belum ada lagu'}</strong><small>{track?.artist || 'Pilih lagu untuk melihat lirik'}</small></div>
      </div>
    </header>
    {loading ? <LoadingState label="Memuat lirik…" rows={2} /> : null}
    {!loading && !shown.length ? <p className="lg-status">{status || 'Lirik belum tersedia untuk lagu ini.'}</p> : null}
    {translationState.error ? <p className="lg-status" role="status">{translationState.error}</p> : null}
    {shown.length ? <ol className="lg-sheet" ref={blockRef}>
      {shown.map((line, index) => {
        const realIndex = start + index, time = line.time == null ? NaN : Number(line.time);
        const canSeek = Boolean(onSeek) && Number.isFinite(time) && time >= 0;
        return <li key={`${line.time ?? ''}-${realIndex}`} className={realIndex === activeIndex ? 'is-active' : ''}>
          {canSeek ? <button type="button" onClick={() => onSeek(time)}>{line.text}</button> : <span>{line.text}</span>}
        </li>;
      })}
    </ol> : null}
    <div className="lg-progress">
      <label className="sr-only" htmlFor={progressId}>Posisi lagu pada kartu lirik</label>
      <input id={progressId} className="lg-progress__track" type="range" min="0" max={safeDuration || 1} step="0.1" value={Math.min(Number(currentTime) || 0, safeDuration || 0)} disabled={!onSeek || !safeDuration} onChange={(event) => onSeek?.(Number(event.target.value))} style={{ '--fill': `${progress}%` }} />
      <div className="lg-times"><span>{mmss(currentTime)}</span><span>{hasTimeline ? 'tersinkron' : mmss(safeDuration)}</span></div>
    </div>
    <div className="lg-controls">
      <button className="lg-icon lg-tool" type="button" onClick={previous} aria-label="Lagu sebelumnya"><SkipBack size={19} fill="currentColor" strokeWidth={0} /></button>
      <button className="lg-play" type="button" onClick={togglePlayback} aria-label={isPlaying ? 'Jeda musik' : 'Putar musik'}>{isPlaying ? <Pause size={20} fill="currentColor" strokeWidth={0} /> : <Play size={20} fill="currentColor" strokeWidth={0} />}</button>
      <button className="lg-icon lg-tool" type="button" onClick={next} aria-label="Lagu berikutnya"><SkipForward size={19} fill="currentColor" strokeWidth={0} /></button>
      <button className="lg-icon lg-tool" type="button" onClick={async () => {
        const url = `${window.location.origin}${window.location.pathname}?track=${encodeURIComponent(track?.id || '')}`;
        try { if (navigator.share) await navigator.share({ title: track?.title, text: `${track?.title} — ${track?.artist}`, url }); else await navigator.clipboard.writeText(url); } catch {                      }
      }} aria-label="Bagikan lagu"><Share2 size={17} /></button>
    </div>
  </section>;
}
function mmss(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
