import { ArrowLeft } from 'lucide-react';
import Brand from './Brand.jsx';
import ProfileAvatar from './ProfileAvatar.jsx';

const labels = { home: 'Beranda', search: 'Pencarian', library: 'Koleksi musikmu', profile: 'Profil' };

export default function AppHeader({ section, onNavigate, onBack, profileName, profilePhoto }) {
  return <header className="app-header">
    <div className="app-header__inner">
      {section !== 'home' && <button type="button" className="app-header__back" onClick={onBack} aria-label="Kembali" title="Kembali"><ArrowLeft size={21} /></button>}
      <Brand onClick={() => onNavigate('home')} />
      <span className="app-header__location" aria-hidden="true">{labels[section]}</span>
      <button type="button" className={`app-header__avatar ${section === 'profile' ? 'is-active' : ''}`} onClick={() => onNavigate('profile')} aria-label="Buka profil" aria-current={section === 'profile' ? 'page' : undefined} title={`Profil ${profileName}`}>
        <ProfileAvatar src={profilePhoto} name={profileName} decorative />
      </button>
    </div>
  </header>;
}
