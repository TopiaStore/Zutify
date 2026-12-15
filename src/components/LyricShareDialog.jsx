import { useEffect, useRef, useState } from 'react';
import { Disc3, Download, Loader2, Share2 } from 'lucide-react';
import FeatureDialog from './FeatureDialog.jsx';
import { friendlyError } from '../lib/friendlyError.js';
import { deliverImage, renderLyricImage } from '../lib/shareImage.js';
export default function LyricShareDialog({ track, lines, activeIndex, onClose, onOpenVinyl }) {
  const [selected, setSelected] = useState(() => [Math.max(0, activeIndex)].filter(i => lines[i]));
  const [settings, setSettings] = useState({ style: 'cover', size: 'square', font: 'Inter', weight: 700, align: 'left', color: '#ffffff', blur: true });
  const [image, setImage] = useState(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const latestUrlRef = useRef('');
  const update = (key, value) => setSettings(s => ({ ...s, [key]: value, ...(key === 'style' && value === 'paper' && s.color === '#ffffff' ? { color: '#182333' } : {}) }));
  useEffect(() => {
    let alive = true;
    setBusy(true);
    setError('');
    renderLyricImage({ ...settings, track, lines: [...selected].sort((a, b) => a - b).map(i => lines[i]?.text).filter(Boolean) })
      .then(result => {
        if (!alive) return;
        const nextUrl = URL.createObjectURL(result.blob);
        if (latestUrlRef.current) URL.revokeObjectURL(latestUrlRef.current);
        latestUrlRef.current = nextUrl;
        setImage({ ...result, url: nextUrl });
      })
      .catch(e => {
        if (alive) setError(friendlyError(e, 'Gambar lirik belum berhasil dibuat. Silakan coba lagi.'));
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => { alive = false; };
  }, [track, lines, selected, settings]);
  useEffect(() => () => { if (latestUrlRef.current) URL.revokeObjectURL(latestUrlRef.current); }, []);
  const deliver = async share => { if (!image) return;try { setNotice(await deliverImage(image.blob, `zutify-lirik-${settings.size}.png`, share)); } catch (e) { if (e.name !== 'AbortError') setError('Gambar belum dapat dibagikan langsung. Silakan tekan tombol Unduh.'); } };
  return <FeatureDialog title="Bagikan Lirik sebagai Gambar" onClose={onClose} className="lyric-share">{onOpenVinyl && <div className="vinyl-promo-banner"><span>Ingin tampilan piringan hitam vinyl & turntable kustom?</span><button type="button" onClick={onOpenVinyl}><Disc3 size={14} />Studio Card Vinyl</button></div>}<div className="image-editor"><div className="image-editor__preview">{image ? <img src={image.url} alt="Pratinjau gambar lirik" width={image.width} height={image.height} /> : <span role="status">{busy ? <Loader2 className="is-spinning" /> : 'Pilih baris lirik'}</span>}</div><div className="image-editor__settings"><fieldset><legend>Pilih hingga 6 baris lirik</legend><div className="lyric-share__lines">{lines.map((line, index) => <label key={index}><input type="checkbox" checked={selected.includes(index)} onChange={e => { if (e.target.checked && selected.length >= 6) { setNotice('Maksimal 6 baris per gambar.');return; }setSelected(s => e.target.checked ? [...s, index] : s.filter(i => i !== index)); }} /><span>{line.text}</span></label>)}</div></fieldset><fieldset><legend>Gaya latar</legend><div className="feature-segments">{[['cover', 'Sampul'], ['gradient', 'Aurora'], ['midnight', 'Midnight'], ['paper', 'Kertas']].map(([id, name]) => <button type="button" key={id} aria-pressed={settings.style === id} onClick={() => update('style', id)}>{name}</button>)}</div></fieldset><div className="feature-settings-grid"><label>Ukuran<select aria-label="Ukuran" value={settings.size} onChange={e => update('size', e.target.value)}><option value="square">Square · 1080×1080</option><option value="story">Story · 1080×1920</option></select></label><label>Font<select aria-label="Font" value={settings.font} onChange={e => update('font', e.target.value)}>{['Inter','Poppins','Outfit','Space Grotesk','Montserrat','Caveat','Serif','Mono','System'].map(f => <option key={f}>{f}</option>)}</select></label><label>Ketebalan<select aria-label="Ketebalan" value={settings.weight} onChange={e => update('weight', Number(e.target.value))}><option value={400}>Regular</option><option value={600}>Semibold</option><option value={700}>Bold</option><option value={800}>Extra bold</option></select></label><label>Perataan<select aria-label="Perataan" value={settings.align} onChange={e => update('align', e.target.value)}><option value="left">Kiri</option><option value="center">Tengah</option><option value="right">Kanan</option></select></label><label>Warna tulisan<input aria-label="Warna tulisan" type="color" value={settings.color} onChange={e => update('color', e.target.value)} /></label><label style={{display:'flex',alignItems:'center',gap:8}}>Blur latar belakang<input aria-label="Blur latar" type="checkbox" checked={settings.blur} onChange={e => update('blur', e.target.checked)} /></label></div></div></div>{error && <p className="feature-error" role="alert">{error}</p>}{notice && <p role="status" className="feature-notice">{notice}</p>}<div className="feature-actions"><button type="button" className="feature-primary" disabled={!image || busy} onClick={() => deliver(false)}><Download size={18} />Unduh PNG</button><button type="button" className="feature-secondary" disabled={!image || busy} onClick={() => deliver(true)}><Share2 size={18} />Bagikan gambar</button></div></FeatureDialog>;
}
