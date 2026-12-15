import { useEffect, useMemo, useState } from 'react';
import { Award, Check, ChevronRight, CircleDashed, CloudOff, Download, Heart, ListMusic, LockKeyhole, LogOut, Music2, ShieldCheck, Smartphone, Sparkles, UserRound } from 'lucide-react';
import { isStandalone, onInstallAvailability, promptInstall } from '../lib/pwa.js';
import useOfflineLibrary from '../hooks/useOfflineLibrary.js';
import SectionShell from '../components/SectionShell.jsx';
import SignInEntry from '../auth/SignInEntry.jsx';
import { AccountSyncCard } from '../auth/AccountSyncGate.jsx';
import ProfileAvatar from '../components/ProfileAvatar.jsx';
import MusicStatistics from '../components/MusicStatistics.jsx';
import { summarizeActivity } from '../lib/listening.js';
import { useActivity } from '../hooks/useListening.js';
import useCollections from '../hooks/useCollections.js';
import { buildBadgeFacts, evaluateBadges } from '../lib/badges.js';
import { BadgeButton } from '../components/Badges.jsx';

const settings = [
  { id: 'appearance', label: 'Tampilan & Liquid Glass', Icon: Sparkles },
  { id: 'about', label: 'Tentang Zutify', Icon: CircleDashed },
  { id: 'account', label: 'Akun & Profil', Icon: UserRound },
  { id: 'data', label: 'Hemat Data', Icon: CircleDashed },
  { id: 'privacy', label: 'Privasi', Icon: ShieldCheck },
  { id: 'signout', label: 'Keluar akun', Icon: LogOut },
];

function useOnlineState() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export default function ProfilePanel({ activeSection, onNavigate, onOpenModal, profileName, profilePhoto = '', email = '', accountIdentity = false, canSignIn = false, emailVerified = false, privateSession, likedCount = 0 }) {
  const collections = useCollections(), offline = useOfflineLibrary();
  const { data: activity } = useActivity();
  const summary = summarizeActivity(activity, 'all');
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(() => isStandalone());
  const badges = useMemo(() => evaluateBadges(buildBadgeFacts({ activity, summary, likedCount, playlistCount: collections.length, downloadCount: offline.ready && !offline.error ? offline.count : 0, installed, signedIn: accountIdentity, verified: accountIdentity && emailVerified, privateSession: Boolean(privateSession) })), [activity, summary, likedCount, collections.length, offline.ready, offline.error, offline.count, installed, accountIdentity, emailVerified, privateSession]);
  const earnedBadges = badges.filter(badge => badge.earned);
  // Rel menampilkan lencana terbuka lebih dulu (berwarna), lalu yang masih gelap.
  const railBadges = [...earnedBadges, ...badges.filter(badge => !badge.earned)].slice(0, 16);
  const online = useOnlineState();
  useEffect(() => onInstallAvailability(prompt => setCanInstall(Boolean(prompt))), []);
  useEffect(() => {
    if (activeSection !== 'profile' || window.location.hash !== '#profile-statistics') return;
    const frame = requestAnimationFrame(() => document.getElementById('profile-statistics')?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [activeSection]);
  const stats = [
    { label: 'Disukai', value: likedCount, Icon: Heart },
    { label: 'Playlist', value: collections.length, Icon: ListMusic },
    { label: 'Artis didengar', value: summary.topArtists.length, Icon: Music2 },
    { label: 'Unduhan', value: !offline.ready ? '…' : offline.error ? '—' : offline.count, Icon: Download },
  ];

  return <SectionShell id="profile" title="Profil" activeSection={activeSection}>
    <h1 className="page-title" tabIndex={-1}>Profil</h1>
    <div className="profile-dashboard">
      <header className="profile-heading">
        <div className="profile-heading__cover">
          <div className="profile-heading__avatar"><ProfileAvatar src={profilePhoto} name={profileName} /><span className="verified-badge" title={accountIdentity ? emailVerified ? 'Email terverifikasi' : 'Email belum diverifikasi' : 'Profil aktif'}>{accountIdentity && !emailVerified ? <UserRound size={15} /> : <Check size={16} strokeWidth={2.4} />}</span></div>
          <span className="profile-heading__sparkle" aria-hidden="true"><Sparkles size={17} /></span>
        </div>
        <h3>{profileName}</h3>
        {accountIdentity && <p className="profile-heading__email">{email}</p>}
        <div className="profile-heading__chips">
          {privateSession && <span className="private-session-chip"><LockKeyhole size={13} />Sesi privat</span>}
          <span className={`private-session-chip ${online ? 'is-online' : 'is-offline'}`}>{online ? <Check size={13} /> : <CloudOff size={13} />}{online ? 'Daring' : 'Luring'}</span>
          {installed && <span className="private-session-chip"><Smartphone size={13} />Aplikasi terpasang</span>}
        </div>
        <button className="profile-edit-button" type="button" onClick={() => onOpenModal('account')}><UserRound size={16} />Edit profil</button>
      </header>
      {canSignIn && !accountIdentity && <SignInEntry className="profile-account-entry" />}
      {accountIdentity && <AccountSyncCard />}
      <div className="profile-stats" aria-label="Ringkasan koleksi musik">{stats.map(({ label, value, Icon }) => <div className="profile-stat" key={label}><span className="profile-stat__icon"><Icon size={17} /></span><strong>{value}</strong><span>{label}</span></div>)}</div>

      <MusicStatistics privateSession={privateSession} onSearch={() => onNavigate('search', true)} onOpenStats={() => onOpenModal('stats')} />

      <section className="profile-section profile-section--badges" aria-labelledby="badges-heading">
        <div className="profile-section__heading"><h2 id="badges-heading">Lencana</h2><span className="profile-section__count profile-section__count--badges">{earnedBadges.length}/{badges.length}</span></div>
        <p className="feature-muted badges-hint">{earnedBadges.length ? `${earnedBadges.length} lencana terbuka. Lencana gelap masih terkunci — ketuk untuk melihat syaratnya.` : 'Lencana terbuka dari waktu dengar nyata, dimulai setelah 30 detik pertama. Yang gelap masih terkunci.'}</p>
        <div className="badges-rail scroll-rail">{railBadges.map(badge => <BadgeButton key={badge.id} badge={badge} onClick={() => onOpenModal('badge', badge)} />)}</div>
        <button type="button" className="badges-all-button" onClick={() => onOpenModal('badges', { badges })}><Award size={16} />Lihat semua {badges.length} lencana<ChevronRight size={16} /></button>
      </section>

      <section className="profile-section profile-section--pwa" aria-labelledby="profile-pwa-heading">
        <div className="pwa-card"><span className="pwa-card__icon"><Smartphone size={22} /></span><div className="pwa-card__body"><strong id="profile-pwa-heading">Pasang aplikasi</strong><small>{installed ? 'Zutify sudah terpasang di perangkat ini.' : canInstall ? 'Tambahkan ke layar utama — bisa dibuka seperti aplikasi.' : 'Di iPhone/iPad: Bagikan → Tambah ke Layar Utama. Di Chrome: menu ⋮ → Pasang aplikasi.'}</small></div><button type="button" className="pwa-card__button" disabled={installed || !canInstall} onClick={async () => { const result = await promptInstall(); if (result.installed) setInstalled(true); }}>{installed ? 'Terpasang' : canInstall ? 'Pasang' : 'Panduan'}</button></div>
      </section>

      <section className="profile-section profile-section--settings" aria-labelledby="settings-heading">
        <div className="profile-section__heading"><h2 id="settings-heading">Pengaturan</h2></div>
        <div className="settings-list">{settings.map(({ id, label, Icon }) => <button type="button" className={`settings-row ${id === 'signout' ? 'settings-row--signout' : ''}`} key={id} onClick={() => onOpenModal(id)}><Icon size={19} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span><ChevronRight className="settings-row__chevron" size={18} aria-hidden="true" /></button>)}</div>
      </section>
    </div>
  </SectionShell>;
}
