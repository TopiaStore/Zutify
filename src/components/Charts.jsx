import { useState } from 'react';
import { listeningScale } from '../lib/chartScale.js';
const minuteLabel = value => new Intl.NumberFormat('id-ID', { maximumFractionDigits:2 }).format(value);

export function ListeningBarChart({ data }) {
  const [hovered, setHovered] = useState(null);
  const { max, ticks } = listeningScale(data);
  // HTML labels retain their real pixel size: stretching a tiny SVG used to
  // shrink/distort the day names and values inside the narrow desktop panels.
  return <div className="bar-chart-wrap">
    <div className="bar-chart" role="group" aria-label="Menit mendengarkan minggu ini">
      <div className="bar-chart__axis" aria-hidden="true">{ticks.map(value => <span key={value} className="chart-axis-label">{minuteLabel(value)}</span>)}</div>
      <div className="bar-chart__plot">
        <div className="bar-chart__grid" aria-hidden="true">{ticks.map(value => <i key={value} style={{ bottom: `${value / max * 100}%` }} />)}</div>
        <div className="bar-chart__columns">{data.map((item, index) => {
          const minutes = Number.isFinite(Number(item.minutes)) ? Math.max(0, Number(item.minutes)) : 0;
          return <button type="button" className="bar-chart__column" key={item.day}
            aria-label={`${item.day}: ${minuteLabel(minutes)} menit`}
            onMouseEnter={() => setHovered(index)} onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(index)} onBlur={() => setHovered(null)}
            onClick={() => setHovered(current => current === index ? null : index)}>
            <i className={`bar-chart__bar${index > 4 ? ' is-weekend' : ''}`} style={{ height: `${minutes / max * 100}%` }} />
            <span className="chart-day-label" data-short={({ Sen: 'Sn', Sel: 'Sl', Rab: 'Rb', Kam: 'Km', Jum: 'Jm', Sab: 'Sb', Min: 'Mg' })[item.day] || String(item.day).slice(0, 2)}><span>{item.day}</span></span>
          </button>;
        })}</div>
      </div>
    </div>
    {hovered !== null && data[hovered] && <div className="chart-tooltip" style={{ left: `${14 + hovered * 12}%` }}>{data[hovered].day}: {minuteLabel(data[hovered].minutes)} menit</div>}
  </div>;
}

export function GenreDonutChart({ data }) {
  const [hovered, setHovered] = useState(null);
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const circumference = 2 * Math.PI * 39;
  let traveled = 0;

  return (
    <div className="donut-layout">
      <div className="donut-visual">
        <svg viewBox="0 0 120 120" role="img" aria-label={`Listening by genre: ${data.map((item) => `${item.name} ${Math.round(item.value / total * 100)} percent`).join(', ')}`}>
          <circle cx="60" cy="60" r="39" fill="none" stroke="#e4e7e9" strokeWidth="27" />
          {data.map((item, index) => {
            const segment = item.value / total * circumference;
            const offset = traveled;
            traveled += segment;
            return <circle key={item.name} cx="60" cy="60" r="39" fill="none" stroke={item.color} strokeWidth={hovered === index ? 29 : 27} strokeDasharray={`${segment} ${circumference - segment}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" className="donut-segment" tabIndex="0" role="graphics-symbol" aria-label={`${item.name}: ${Math.round(item.value / total * 100)} percent`} onMouseEnter={() => setHovered(index)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(index)} onBlur={() => setHovered(null)} />;
          })}
          <circle cx="60" cy="60" r="25" fill="#f7f8fa" />
          {hovered !== null && data[hovered] && <><text x="60" y="57" textAnchor="middle" className="donut-center-number">{Math.round(data[hovered].value / total * 100)}%</text></>}
        </svg>
      </div>
      <div className="donut-legend">
        <div className="donut-legend__heading">Genre</div>
        {data.map((item, index) => <button key={item.name} type="button" className={`donut-legend__item ${hovered === index ? 'donut-legend__item--active' : ''}`} onMouseEnter={() => setHovered(index)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(index)} onBlur={() => setHovered(null)} onClick={() => setHovered((current) => current === index ? null : index)} aria-label={`${item.name}, ${Math.round(item.value / total * 100)} percent`}><span className="donut-legend__dot" style={{ backgroundColor: item.color }} />{item.name}</button>)}
      </div>
    </div>
  );
}
