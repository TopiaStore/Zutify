import { useState } from 'react';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { getApi } from '../lib/api.js';
import { friendlyError } from '../lib/friendlyError.js';

const dayOf = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '•' : date.getDate();
};

const shortDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

export default function LiveConcerts() {
  const [state, setState] = useState({ phase: 'idle', items: [], error: '' });

  async function load() {
    setState((previous) => ({ ...previous, phase: 'loading', error: '' }));
    try {
      const data = await getApi('infokonser', { action: 'posts', perPage: '5' });
      setState({ phase: 'ready', items: (data.result?.items || []).slice(0, 5), error: '' });
    } catch (error) {
      setState({ phase: 'error', items: [], error: friendlyError(error, 'Berita konser belum dapat dimuat sekarang.') });
    }
  }

  return <section className="chart-ranking live-chart live-news" aria-labelledby="live-concerts-heading">
    <div className="section-header"><h3 id="live-concerts-heading"><CalendarDays size={16} aria-hidden="true" /> Berita Konser</h3><span className="live-discovery__tag">NEWS</span></div>
    {state.phase === 'idle' ? <div className="live-chart__intro"><p>Jadwal konser dan festival musik terbaru untukmu.</p><button type="button" onClick={load}>Muat berita</button></div> : null}
    {state.phase === 'loading' ? <div className="live-discovery__skeleton" aria-label="Loading concert news"><i /><i /><i /></div> : null}
    {state.phase === 'error' ? <div className="live-discovery__error"><span>{state.error}</span><button type="button" onClick={load} aria-label="Retry concert news"><RefreshCw size={16} /></button></div> : null}
    {state.phase === 'ready' ? <>
      {state.items.length ? <ul className="live-chart__list live-news__list">{state.items.map((item, index) => <li key={`${item.id || item.slug}-${index}`}>
        <span className="live-chart__rank">{dayOf(item.publishedAt)}</span>
        <span className="live-chart__name"><strong><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a></strong><small>{[item.categories?.[0]?.name, shortDate(item.publishedAt)].filter(Boolean).join(' · ')}</small></span>
      </li>)}</ul> : <p className="live-discovery__note">Berita konser belum tersedia. Coba lagi nanti.</p>}
    </> : null}
  </section>;
}
