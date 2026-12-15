import { Headphones, House, LibraryBig, Search, Sparkles } from 'lucide-react';
import FeatureDialog from './FeatureDialog.jsx';
import { useFeatures } from '../hooks/useFeatures.jsx';

export function AppearanceSettings({ onClose }) {
  const { preferences, platform, update, notice } = useFeatures();
  const options = [
    ['ambient', 'Mode Ambient', 'Cahaya latar mengikuti sampul musik tanpa mengganti basis putih–biru.'],
    ['animatedArtwork', 'Artwork beranimasi', 'Opsional, mati secara default. Gerak ringan saat lagu berjalan; mengikuti Reduced Motion dan Hemat Data.'],
  ];
  // Lirik di layar kunci hanya relevan di aplikasi Android (APK).
  if (isNativeApp()) options.push(['lyricsIsland', 'Lirik saat layar mati', 'Ketuk dua kali layar untuk menampilkan lirik lagu yang sedang diputar. Butuh izin "tampil di atas aplikasi lain".']);
  return <FeatureDialog title="Tampilan & Liquid Glass" onClose={onClose}>
    <div className="feature-intro"><Sparkles size={29} /><h3>Tampilan sesuai caramu.</h3><p>{platform.richGlass ? 'Pilih navigasi dan efek kaca yang nyaman untukmu.' : 'Pilih tampilanmu. Glass ringan tetap aktif agar lebih hemat.'}</p></div>
    <fieldset className="appearance-layout" aria-describedby="navigation-layout-description">
      <legend>Tampilan aplikasi</legend>
      <p id="navigation-layout-description">Dua pilihan navigasi. Tanpa navbar menu aktif secara default.</p>
      <div className="appearance-layout__options">{[true, false].map((withNavbar, index) => {
        const id = withNavbar ? 'with-navbar' : 'without-navbar';
        const selected = preferences.navigationBar === withNavbar;
        return <label className="appearance-choice" data-selected={selected} key={id}>
          <span className="appearance-choice__number">Tampilan {index + 1}</span>
          <input type="radio" name="navigation-layout" value={id} checked={selected} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onChange={() => update('navigationBar', withNavbar)} />
          <span className={`appearance-choice__preview ${withNavbar ? 'has-navbar' : ''}`} aria-hidden="true">
            <span className="appearance-choice__header"><i /><b /></span>
            <span className="appearance-choice__content"><i /><i /><i /></span>
            <span className="appearance-choice__search"><Search size={10} /><i /></span>
            {withNavbar && <span className="appearance-choice__navbar"><House size={12} /><Search size={12} /><LibraryBig size={12} /></span>}
          </span>
          <strong id={`${id}-title`}>{withNavbar ? 'Dengan navbar menu' : 'Tanpa navbar menu'}</strong>
          <small id={`${id}-description`}>{withNavbar ? 'Menu Beranda, Cari, dan Koleksi di bawah.' : 'Tampilan ringkas seperti sekarang.'}</small>
          <span className="appearance-choice__tags">{!withNavbar && <span>Default</span>}{selected && <span className="is-selected">Aktif</span>}</span>
        </label>;
      })}</div>
      <p className="appearance-layout__note">Langsung diterapkan dan disimpan di perangkat ini. Profil tetap lewat foto di kanan atas.</p>
    </fieldset>
    <h3>Efek tampilan</h3>
    <div className="feature-settings">{options.map(([key, title, text]) => <label className="feature-switch-row" key={key}><span><strong>{title}</strong><small>{text}</small></span><input type="checkbox" role="switch" checked={preferences[key]} onChange={e => {
      const next = e.target.checked;
      update(key, next);
      if (key === 'lyricsIsland') {
        // Di APK: lirik layar mati butuh izin "tampil di atas aplikasi lain".
        setNativeLyricsOverlay(next);
        nativeOverlayAllowed().then((allowed) => { if (allowed === false && next) requestNativeOverlayPermission(); });
      }
    }} /><i aria-hidden="true" /></label>)}<label className="feature-range-row"><span>Intensitas kaca</span><input aria-label="Intensitas kaca" type="range" min=".2" max="1" step=".05" value={preferences.glassStrength} onChange={e => update('glassStrength', Number(e.target.value))} /><output>{Math.round(preferences.glassStrength * 100)}%</output></label></div>
    {notice && <p className="feature-error" role="status">{notice}</p>}
  </FeatureDialog>;
}
export function AboutDialog({ onClose }) {
  return <FeatureDialog title="Tentang Zutify" onClose={onClose}>
    <div className="feature-intro"><Headphones size={35} /><h3>Musik untuk semua.</h3><p>Semua fitur Zutify tetap <strong>gratis digunakan</strong>. Tidak ada fitur berbayar atau keharusan memberi dukungan.</p></div>
    <h3>Musik & video</h3><p>Video YouTube yang tersedia diputar sebagai visual tanpa suara. Audio lagu tetap menjadi satu-satunya soundtrack; sampul lagu menjadi latar. Jika sumber video tidak tersedia, audio tetap berjalan. File pribadi yang berhak kamu gunakan dapat ditambahkan melalui Info Lagu.</p>
    <h3>Aplikasi PWA</h3><p>Pasang ke layar utama melalui menu browser. Kontrol layar kunci dan notifikasi menggunakan Media Session sesuai dukungan perangkat.</p>
    <h3>Privasi & Statistik</h3><p>Dalam mode akun, playlist, suka, riwayat, dan daftar unduhan disinkronkan per akun. File audio/video offline serta pengaturan perangkat tetap lokal. Sesi privat tidak menambah statistik. Riwayat lama yang tidak tercatat tidak dibuat-buat.</p>
    <p className="feature-footnote">Layanan katalog eksternal tetap tunduk pada ketersediaan dan ketentuan penyedianya.</p>
  </FeatureDialog>;
}
