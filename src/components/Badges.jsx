import { useMemo, useState } from 'react';
import { Award, Lock, BadgeCheck, Bird, Briefcase, CalendarCheck, CalendarDays, CalendarRange, Clock, CloudMoon, Compass, Crown, Disc3, Download, EyeOff, Feather, Flag, Flame, Flower2, Footprints, Ghost, Globe, Hand, Heart, HeartHandshake, Leaf, ListMusic, Luggage, Medal, Mic, Moon, MoonStar, Music, Music4, PartyPopper, Repeat, SlidersHorizontal, Smartphone, Sofa, Sparkles, Sprout, Star, Sun, Sunrise, Sunset, Tent, Timer, TreeDeciduous, TreePine, Trophy, UserRound, Wine, Zap } from 'lucide-react';

const ICONS = { Award, BadgeCheck, Bird, Briefcase, CalendarCheck, CalendarDays, CalendarRange, Clock, CloudMoon, Compass, Crown, Disc3, Download, EyeOff, Feather, Flag, Flame, Flower2, Footprints, Ghost, Globe, Hand, Heart, HeartHandshake, Leaf, ListMusic, Luggage, Medal, Mic, Moon, MoonStar, Music, Music4, PartyPopper, Repeat, SlidersHorizontal, Smartphone, Sofa, Sparkles, Sprout, Star, Sun, Sunrise, Sunset, Tent, Timer, TreeDeciduous, TreePine, Trophy, UserRound, Wine, Zap };
export function BadgeIcon({ name, size = 20, strokeWidth = 2.2, ...props }) { const Icon = ICONS[name] || Award; return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />; }
import { groupBadges } from '../lib/badges.js';

// Segel lencana: berwarna sesuai kategori saat terbuka, gelap (grayscale) saat
// masih terkunci. Warna asli dipakai kembali begitu lencana terbuka.
export function BadgeSeal({ badge, size = 48, className = '' }) {
  const [a, b] = badge.colors || ['#6e929f', '#89a7b0'];
  return <span className={`badge-seal ${badge.earned ? 'is-earned' : 'is-locked'} badge-seal--tier-${badge.tier ?? 0} ${className}`} style={{ '--seal-a': a, '--seal-b': b, '--seal-size': `${size}px` }} aria-hidden="true">
    <span className="badge-seal__face"><BadgeIcon name={badge.icon} size={Math.round(size * .46)} className="badge-seal__icon" /></span>
    {!badge.earned && <span className="badge-seal__lock"><Lock size={Math.max(10, Math.round(size * .26))} strokeWidth={2.4} /></span>}
  </span>;
}

export function BadgeProgress({ badge }) {
  return <div className={`badge-progress ${badge.earned ? 'is-earned' : ''}`} aria-label={`Progres ${badge.progressText}`}>
    <span className="badge-progress__bar"><span style={{ width: `${Math.round(badge.progress * 100)}%` }} /></span>
    <span className="badge-progress__text">{badge.earned ? 'Terbuka ✓' : badge.progressText}</span>
  </div>;
}

export function BadgeButton({ badge, onClick, size = 43 }) {
  return <button type="button" className={`achievement ${badge.earned ? 'achievement--earned' : 'achievement--locked'}`} onClick={() => onClick?.(badge)} aria-label={`${badge.earned ? 'Lihat lencana' : 'Lencana terkunci'} ${badge.name}`} title={badge.name}>
    <BadgeSeal badge={badge} size={size} />
    <span>{badge.name}</span>
  </button>;
}

// Rincian satu lencana (dipakai dialog "badge" dan panel detail di galeri).
export function BadgeDetail({ badge, compact = false }) {
  return <div className={`badge-detail ${compact ? 'badge-detail--compact' : ''}`}>
    <BadgeSeal badge={badge} size={compact ? 56 : 84} />
    <div className="badge-detail__body">
      <span className="badge-detail__category">{badge.categoryLabel}{badge.key ? '' : ` · ${badge.tierLabel}`}</span>
      <h3>{badge.name}</h3>
      <p>{badge.description}</p>
      <BadgeProgress badge={badge} />
      {!compact && <span className="badge-dialog__footnote">{badge.earned ? 'Lencana ini sudah terbuka dan berwarna di profilmu.' : 'Masih terkunci — tampil gelap sampai syaratnya terpenuhi.'}</span>}
    </div>
  </div>;
}

// Galeri semua lencana, dikelompokkan per kategori, dengan filter dan detail.
export default function BadgeGallery({ badges }) {
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(() => badges.find(b => b.earned) || badges[0]);
  const groups = useMemo(() => groupBadges(badges), [badges]);
  const earned = badges.filter(b => b.earned).length;
  const visible = groups.map(group => ({ ...group, badges: group.badges.filter(b => filter === 'all' || (filter === 'earned' ? b.earned : !b.earned)) })).filter(group => group.badges.length);
  return <div className="badge-gallery">
    <div className="badge-gallery__summary">
      <strong>{earned} / {badges.length}</strong>
      <span>lencana terbuka</span>
      <span className="badge-gallery__bar"><span style={{ width: `${Math.round(earned / badges.length * 100)}%` }} /></span>
    </div>
    <div className="badge-gallery__filters" role="tablist" aria-label="Saring lencana">
      {[['all', 'Semua'], ['earned', 'Terbuka'], ['locked', 'Terkunci']].map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={filter === id} className={filter === id ? 'is-active' : ''} onClick={() => setFilter(id)}>{label}</button>)}
    </div>
    {selected && <BadgeDetail badge={selected} compact />}
    <div className="badge-gallery__groups">
      {visible.map(group => <section className="badge-group" key={group.id} aria-label={group.label}>
        <header><span className="badge-group__icon"><BadgeIcon name={group.icon} size={15} /></span><h4>{group.label}</h4><small>{group.badges.filter(b => b.earned).length}/{group.badges.length}</small></header>
        <div className="badge-grid">{group.badges.map(badge => <button type="button" key={badge.id} className={`achievement ${badge.earned ? 'achievement--earned' : 'achievement--locked'} ${selected?.id === badge.id ? 'is-selected' : ''}`} onClick={() => setSelected(badge)} aria-pressed={selected?.id === badge.id} aria-label={`${badge.name}${badge.earned ? '' : ' (terkunci)'}`}><BadgeSeal badge={badge} size={44} /><span>{badge.name}</span></button>)}</div>
      </section>)}
      {!visible.length && <p className="feature-muted">Tidak ada lencana untuk saringan ini.</p>}
    </div>
  </div>;
}
