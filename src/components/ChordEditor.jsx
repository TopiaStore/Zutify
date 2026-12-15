import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link2, Loader2, RotateCcw, Sparkles, Wand2, X } from 'lucide-react';
import { CHORD_PRESETS, chordShape, suggestChordMap, transposeChordMap } from '../lib/chords.js';
import { parseChordSheet } from '../lib/chordSheet.js';
import { fetchChordSheet, isChordSourceUrl } from '../lib/chordScrape.js';

export function ChordDiagram({ chord, size = 52, label = true }) {
  const shape = useMemo(() => chordShape(chord), [chord]);
  if (!shape) return null;
  const { frets, baseFret } = shape;
  const width = Math.max(44, size), top = 17, left = 11, span = 5;
  const stringGap = (width - left * 2) / 5, fretGap = (width - 6) / span;
  return (
    <svg className="chord-diagram" width={width} height={width + 20} viewBox={`0 0 ${width} ${width + 20}`} role="img" aria-label={`Diagram kunci ${chord}`}>
      <title>{`Diagram kunci ${chord}`}</title>
      {[0, 1, 2, 3, 4, 5].map((string) => <line key={`s${string}`} x1={left + string * stringGap} y1={top} x2={left + string * stringGap} y2={top + span * fretGap} stroke="currentColor" strokeWidth="1" opacity=".55" />)}
      {[0, 1, 2, 3, 4, 5].map((fret) => <line key={`f${fret}`} x1={left} y1={top + fret * fretGap} x2={left + 5 * stringGap} y2={top + fret * fretGap} stroke="currentColor" strokeWidth="1" opacity=".55" />)}
      {baseFret > 1 ? <text x="0" y={top + fretGap * .75} fontSize="9" fill="currentColor" opacity=".85">{baseFret}</text> : null}
      {frets.map((fret, string) => {
        const x = left + string * stringGap;
        if (fret === null) return <text key={`x${string}`} x={x} y={top - 5} fontSize="9" textAnchor="middle" fill="currentColor" opacity=".75">×</text>;
        if (fret === 0) return <circle key={`o${string}`} cx={x} cy={top - 8} r="2.5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".85" />;
        const row = Math.max(1, fret - baseFret + 1);
        return <circle key={`d${string}`} cx={x} cy={top + (row - .5) * fretGap} r={Math.min(5.5, stringGap * .3)} fill="currentColor" />;
      })}
      {label ? <text x={width / 2} y={width + 15} fontSize="11.5" fontWeight="700" textAnchor="middle" fill="currentColor">{chord}</text> : null}
    </svg>
  );
}

   
                                                                             
                                                                          
   
export default function ChordEditor({ open, onClose, title, lines, map, transpose = 0, onSave, onClear, hasSaved, autoDetected = false, onDetect, detecting = false, progress = 0 }) {
  const [draft, setDraft] = useState(map || {});
  const [sheet, setSheet] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');
  const [pasteMode, setPasteMode] = useState(false);
  const firstRef = useRef(null);

  // Buka editor: salin kunci tersimpan. Saat deteksi otomatis selesai,
  // hasilnya langsung masuk ke draft supaya bisa dilihat tanpa menekan Simpan.
  const seeded = useRef('');
  useEffect(() => {
    if (!open) { seeded.current = ''; return; }
    setNotice('');
    setSheet('');
    setPasteMode(false);
    const timer = window.setTimeout(() => firstRef.current?.focus({ preventScroll: true }), 40);
    return () => window.clearTimeout(timer);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const signature = JSON.stringify(map || {});
    if (signature === seeded.current) return;
    seeded.current = signature;
    setDraft(map || {});
  }, [open, map]);

  useEffect(() => {
    if (!open) return undefined;
    const key = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
      if (event.key === 'Tab') {
        const nodes = [...document.querySelectorAll('.lyric-chords button:not(:disabled), .lyric-chords input, .lyric-chords textarea')].filter((node) => node.getClientRects().length);
        if (!nodes.length) return;
        const first = nodes[0], last = nodes.at(-1), active = document.activeElement;
        if (event.shiftKey && (active === first || !nodes.includes(active))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (active === last || !nodes.includes(active))) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, onClose]);

  const setLine = (index, chord) => {
    setDraft((previous) => {
      const next = { ...previous };
      const value = String(chord || '').trim();
      if (!value) delete next[index];
      else next[index] = value;
      return next;
    });
  };

  // Terapkan teks chord sheet ke baris lirik. Mengembalikan jumlah baris
  // yang berhasil diberi kunci (0 = tidak ada yang terbaca).
  const applySheet = (text) => {
    const parsed = parseChordSheet(text);
    if (!parsed.lines.some((line) => line.chords)) {
      setNotice('Belum ada kunci yang terbaca. Tulis misalnya "C  G  Am  F" di atas baris lirik.');
      return 0;
    }
    const lyricIndexes = lines.map((line, index) => ({ text: String(line?.text || '').trim(), index })).filter((entry) => entry.text);
    const next = {};
    // 1) Cocokkan teks lirik persis (paling akurat untuk chord sheet yang
    //    ditempel dari situs kunci gitar).
    const byText = new Map();
    for (const entry of parsed.lines) {
      if (!entry.chords) continue;
      const key = String(entry.expect || entry.text || '').trim().toLowerCase();
      if (key && !byText.has(key)) byText.set(key, entry.chords);
    }
    let cursor = 0;
    let matched = 0;
    for (const line of lyricIndexes) {
      const chords = byText.get(line.text.toLowerCase());
      if (!chords) continue;
      next[line.index] = chords;
      matched += 1;
    }
    // 2) Sisa baris kunci dipasang berurutan ke lirik yang belum berkunci.
    for (const entry of parsed.lines) {
      if (!entry.chords) continue;
      const key = String(entry.expect || entry.text || '').trim().toLowerCase();
      if (key && byText.get(key) === entry.chords) { byText.delete(key); continue; }
      while (cursor < lyricIndexes.length && next[lyricIndexes[cursor].index]) cursor += 1;
      if (cursor >= lyricIndexes.length) break;
      next[lyricIndexes[cursor].index] = entry.chords;
      cursor += 1;
    }
    setDraft(next);
    setPasteMode(false);
    setNotice(`${Object.keys(next).length} baris lirik diberi kunci. Tekan Simpan kunci untuk memakainya.`);
    return Object.keys(next).length;
  };

  const importSheet = () => { applySheet(sheet); };

  // Tempel tautan halaman chord -> server mengambil HTML-nya (allowlist) ->
  // teks chord dipasangkan ke baris lirik yang sedang tampil.
  const importFromUrl = async () => {
    const value = sourceUrl.trim();
    if (!isChordSourceUrl(value)) {
      setNotice('Tautan belum didukung. Tempel tautan ChordTela / ChordIndonesia, atau tempel teks chordnya langsung.');
      return;
    }
    setImporting(true);
    setNotice('Membuka halaman chord…');
    try {
      const text = await fetchChordSheet(value);
      setSheet(text);
      const count = applySheet(text);
      if (count) setNotice(`${count} baris lirik diberi kunci dari halaman chord. Tekan Simpan kunci untuk memakainya.`);
    } catch (error) {
      setNotice(error?.message || 'Halaman chord belum bisa dibuka.');
    } finally {
      setImporting(false);
    }
  };

  if (!open) return null;
  const transposed = transposeChordMap(draft, transpose);
  const setCount = Object.keys(draft).length;
  const lyricLines = lines.map((line, index) => ({ line, index, text: String(line?.text || '').trim() })).filter((entry) => entry.text);

  return createPortal(<div className="lyric-chords" role="dialog" aria-modal="true" aria-label="Kunci gitar lirik">
    <div className="lyric-chords__panel">
      <header className="lyric-chords__head">
        <div><small>KUNCI GITAR</small><strong>{title || 'Lagu ini'}</strong></div>
        <button type="button" className="lyric-chords__close" onClick={onClose} aria-label="Tutup kunci gitar"><X size={19} /></button>
      </header>

      <div className="lyric-chords__toolbar">
        {onDetect ? <button type="button" ref={firstRef} className="lyric-chords__ghost lyric-chords__ghost--primary" onClick={onDetect} disabled={detecting}>
          {detecting ? <Loader2 className="is-spinning" size={15} /> : <Wand2 size={15} />} {detecting ? `Mendeteksi… ${Math.round(progress * 100)}%` : autoDetected ? 'Deteksi ulang dari audio' : 'Deteksi otomatis dari audio'}
        </button> : null}
        <button type="button" ref={onDetect ? undefined : firstRef} className="lyric-chords__ghost" onClick={() => { setDraft(suggestChordMap('C', lines.length + 1)); setNotice('Saran progresi C–G–Am–F dipasang. Ganti kunci mana pun sesuai lagunya.'); }}><Sparkles size={15} /> Saran C–G–Am–F</button>
        <button type="button" className="lyric-chords__ghost" onClick={() => setPasteMode((value) => !value)} aria-expanded={pasteMode}>{pasteMode ? 'Tutup tempel' : 'Ambil dari ChordTela'}</button>
        {setCount ? <button type="button" className="lyric-chords__ghost" onClick={() => { setDraft({}); setNotice('Semua kunci di editor dikosongkan.'); }}><RotateCcw size={15} /> Kosongkan</button> : null}
      </div>

      {pasteMode ? <div className="lyric-chords__paste">
        <label htmlFor="chord-url">Tempel tautan halaman chord</label>
        <div className="lyric-chords__urlrow">
          <input id="chord-url" type="url" inputMode="url" value={sourceUrl} autoComplete="off" spellCheck="false"
            onChange={(event) => setSourceUrl(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); importFromUrl(); } }}
            placeholder="https://www.chordtela.com/2026/02/..." />
          <button type="button" className="lyric-chords__apply" onClick={importFromUrl} disabled={importing}>
            {importing ? <Loader2 className="is-spinning" size={15} /> : <Link2 size={15} />} {importing ? 'Mengambil…' : 'Ambil'}
          </button>
        </div>
        <small>Didukung: ChordTela, ChordIndonesia, KordIndonesia, ChordFrenzy, Kunci-Kunci. Chord langsung dipasang ke baris lirik yang cocok.</small>
        <label htmlFor="chord-sheet">Atau tempel teks chord sheet</label>
        <textarea id="chord-sheet" value={sheet} onChange={(event) => setSheet(event.target.value)} rows={6} spellCheck="false"
          placeholder={'C        G\nKu ingin kau tahu\n\nAm       F\nSemua tentang kita'} />
        <small>Dua gaya didukung: kunci di baris atas lirik, atau kunci dalam kurung siku seperti <code>[C]Ku ingin</code>. Akor bas miring (E/G#, D/F#) juga terbaca.</small>
        <button type="button" className="lyric-chords__apply" onClick={importSheet}>Terapkan ke lirik</button>
      </div> : null}

      {notice ? <p className="lyric-chords__notice" role="status">{notice}</p> : null}

      <div className="lyric-chords__list">
        <p className="lyric-chords__hint">{autoDetected
          ? 'Kunci ini terdeteksi otomatis dari audio lagu (perkiraan, bukan partitur resmi). Rapikan bila perlu — hasil rapikan disimpan sebagai kunci manual.'
          : 'Ketik nama kunci (C, Am, F#m7) atau tekan Deteksi otomatis supaya kunci terisi dari audio lagu.'}</p>
        {lyricLines.map(({ line, index, text }) => {
          const value = draft[index] || '';
          const shown = transposed[index] || '';
          const firstChord = shown.split(/\s+/).filter(Boolean)[0] || '';
          return <div className={`lyric-chords__row ${value ? 'is-set' : ''}`} key={`${index}-${text.slice(0, 16)}`}>
            <span className="lyric-chords__index" aria-hidden="true">{index + 1}</span>
            <div className="lyric-chords__body">
              <span className="lyric-chords__line">{text}</span>
              <input value={value} onChange={(event) => setLine(index, event.target.value)} autoComplete="off" spellCheck="false"
                aria-label={`Kunci untuk baris ${index + 1}`} placeholder="contoh: C  G  Am" maxLength={60} />
              {shown && shown !== value ? <small className="lyric-chords__capo">Tampil dengan transpos {transpose > 0 ? '+' : ''}{transpose}: <b>{shown}</b></small> : null}
            </div>
            <span className="lyric-chords__diagram">{firstChord ? <ChordDiagram chord={firstChord} size={48} /> : null}</span>
          </div>;
        })}
        {!lyricLines.length ? <p className="lyric-chords__notice">Lirik belum tersedia, jadi belum ada baris untuk diberi kunci.</p> : null}
      </div>

      <footer className="lyric-chords__foot">
        <div className="lyric-chords__presets" aria-label="Kunci cepat">
          {CHORD_PRESETS.map((chord) => <button type="button" key={chord} className="lyric-chords__chip" onClick={() => {
            const target = lyricLines.find((entry) => !String(draft[entry.index] || '').trim()) || lyricLines[0];
            if (!target) return;
            const current = String(draft[target.index] || '').trim();
            setLine(target.index, current ? `${current} ${chord}` : chord);
          }}>{chord}</button>)}
        </div>
        <div className="lyric-chords__actions">
          {hasSaved ? <button type="button" className="lyric-chords__ghost" onClick={() => { onClear(); onClose(); }}>Hapus kunci</button> : null}
          <button type="button" className="lyric-chords__apply" onClick={() => { onSave(draft); onClose(); }}>Simpan kunci</button>
        </div>
      </footer>
    </div>
  </div>, document.body);
}

   
                                                                            
                                                              
   
export function ChordPreview({ chord, onClose }) {
  useEffect(() => {
    const key = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  if (!chord) return null;
  return createPortal(<div className="lyric-chords__preview" role="dialog" aria-label={`Diagram kunci ${chord}`}>
    <button type="button" className="lyric-chords__preview-card" onClick={onClose} aria-label={`Tutup diagram kunci ${chord}`}>
      <ChordDiagram chord={chord} size={92} />
      <small>Ketuk untuk menutup</small>
    </button>
  </div>, document.body);
}
