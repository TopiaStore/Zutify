import { useMemo } from 'react';
import { ArrowUpRight, Headphones, LockKeyhole, Play, Radio, Sparkles } from 'lucide-react';
import { GenreDonutChart, ListeningBarChart } from './Charts.jsx';
import { usePlayer } from './PlayerContext.jsx';
import { useActivity } from '../hooks/useListening.js';
import { dayKey, summarizeActivity } from '../lib/listening.js';
import { formatHeardTime } from '../lib/chartScale.js';

export default function MusicStatistics({ privateSession, onSearch, onOpenStats }) {
  const { data, error } = useActivity();
  const { isPlaying, isBuffering, volume } = usePlayer();
  const summary = useMemo(() => summarizeActivity(data, '30d'), [data]);
  const weeklyListening = useMemo(() => {
    const first = new Date();
    first.setHours(0, 0, 0, 0);
    first.setDate(first.getDate() - (first.getDay() + 6) % 7);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(first); date.setDate(first.getDate() + index);
      const metrics = Object.values(data.days[dayKey(date)] || {});
      const seconds = metrics.reduce((sum, metric) => sum + metric.seconds, 0);
      return { day: ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'][index], minutes: seconds / 60, seconds, plays: metrics.reduce((sum, metric) => sum + metric.plays, 0) };
    });
  }, [data]);
  const weeklySeconds = weeklyListening.reduce((sum, day) => sum + day.seconds, 0);
  const weeklyPlays = weeklyListening.reduce((sum, day) => sum + day.plays, 0);
  const recording = isPlaying && !isBuffering && volume > 0 && !privateSession;
  const colors = ['#2f6fed', '#7c71bf', '#459895', '#b99563', '#788db1'];
  const genres = summary.topGenres.slice(0, 5).map((item, index) => ({ name: item.name, value: item.seconds, color: colors[index] }));

  return <section className="profile-statistics" id="profile-statistics" aria-labelledby="profile-statistics-title">
    <div className="section-header"><h2 id="profile-statistics-title">Statistik musik</h2><span className="section-caption">Dari waktu dengar nyata</span></div>
    <div className="listening-summary" aria-label="Waktu dengar minggu ini">
      <span className="listening-summary__icon"><Headphones size={24} /></span>
      <div><small>Minggu ini</small><strong data-listening-total>{formatHeardTime(weeklySeconds)}</strong><span>{weeklyPlays} putaran dihitung</span></div>
      <span className={`listening-state ${recording ? 'is-recording' : ''}`} role="status">{privateSession ? <><LockKeyhole size={13} />Sesi privat</> : recording ? <><i />Sedang dicatat</> : volume === 0 ? 'Suara dibisukan' : isBuffering ? 'Menyiapkan audio' : 'Siap dicatat'}</span>
    </div>
    {error && <p className="feature-error" role="status">{error}</p>}
    <div className="profile-statistics__charts">
      <section className={`chart-card chart-card--bars ${weeklySeconds ? '' : 'is-empty'}`} aria-labelledby="bar-chart-heading">
        <h3 id="bar-chart-heading">Menit mendengarkan</h3>
        {weeklySeconds > 0 ? <ListeningBarChart data={weeklyListening} /> : <div className="stats-empty"><Headphones size={29} /><strong>Belum ada waktu dengar minggu ini</strong><p>{privateSession ? 'Matikan sesi privat di pengaturan Privasi untuk mencatat pendengaran berikutnya.' : 'Putar lagu untuk mulai mencatat waktu dengar.'}</p><button type="button" onClick={onSearch}><Play size={15} fill="currentColor" />Cari & putar lagu</button></div>}
      </section>
      <section className={`chart-card chart-card--donut ${genres.length ? '' : 'is-empty'}`} aria-label="Genre musik 30 hari terakhir">
        {genres.length ? <GenreDonutChart data={genres} /> : <div className="genre-empty"><Radio size={24} /><div><strong>Genre belum tersedia</strong><p>Mengikuti metadata lagu. Waktu dengar tetap dicatat.</p></div></div>}
      </section>
    </div>
    <button className="profile-recap-entry" type="button" onClick={onOpenStats}><Sparkles size={24} /><span><strong>Statistik & Music Recap</strong><small>Lihat detail, cerita, dan poster musikmu</small></span><ArrowUpRight size={21} /></button>
  </section>;
}
