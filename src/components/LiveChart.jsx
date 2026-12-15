import { useState } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import { getApi } from '../lib/api.js';
import { friendlyError } from '../lib/friendlyError.js';

const formatStreams = (value) => Number.isFinite(Number(value)) ? new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(value)) : '—';

export default function LiveChart() {
  const [state, setState] = useState({ phase: 'idle', entries: [], date: '', error: '' });

  async function load() {
    setState((previous) => ({ ...previous, phase: 'loading', error: '' }));
    try {
      const data = await getApi('kworb', { action: 'chart', country: 'id', period: 'daily', limit: '6' });
      setState({ phase: 'ready', entries: (data.result?.entries || []).slice(0, 6), date: data.result?.chartDate || '', error: '' });
    } catch (error) {
      setState({ phase: 'error', entries: [], date: '', error: friendlyError(error, 'Tangga lagu Indonesia belum dapat dimuat sekarang.') });
    }
  }

  return <section className="chart-ranking live-chart" aria-labelledby="live-chart-heading">
    <div className="section-header"><h3 id="live-chart-heading"><TrendingUp size={16} aria-hidden="true" /> Musik Teratas Indonesia</h3><span className="live-discovery__tag">LIVE</span></div>
    {state.phase === 'idle' ? <div className="live-chart__intro"><p>Lihat lagu yang sedang banyak didengarkan di Indonesia.</p><button type="button" onClick={load}>Muat chart</button></div> : null}
    {state.phase === 'loading' ? <div className="live-discovery__skeleton" aria-label="Loading Indonesia chart"><i /><i /><i /></div> : null}
    {state.phase === 'error' ? <div className="live-discovery__error"><span>{state.error}</span><button type="button" onClick={load} aria-label="Retry Indonesia chart"><RefreshCw size={16} /></button></div> : null}
    {state.phase === 'ready' ? <><p className="live-chart__date">{state.date ? `Data: ${state.date}` : 'Data chart harian'} · streams per hari</p>
      {state.entries.length ? <ol className="live-chart__list">{state.entries.map((song, index) => <li key={`${song.trackId || song.title}-${index}`}><span className="live-chart__rank">{song.rank || index + 1}</span><span className="live-chart__name"><strong>{song.title || 'Untitled'}</strong><small>{song.artist || 'Unknown artist'}</small></span><span className="live-chart__streams">{formatStreams(song.streamsPeriod)}</span></li>)}</ol> : <p className="live-discovery__note">Data chart belum tersedia. Coba lagi nanti.</p>}
    </> : null}
  </section>;
}
