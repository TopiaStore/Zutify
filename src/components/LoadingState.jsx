// Loading is tied to real work; navigation never inserts a fake waiting screen.
export default function LoadingState({ label = 'Memuat musik…', rows = 3, compact = false, className = '' }) {
  return <div className={`loading-state ${compact ? 'loading-state--compact' : ''} ${className}`} role="status" aria-live="polite" aria-label={label}>
    <div className="loading-state__caption">
      <span className="loading-state__bars" aria-hidden="true"><i /><i /><i /><i /></span>
      <span>{label}</span>
    </div>
    {!compact && <div className="loading-state__rows" aria-hidden="true">{Array.from({ length: rows }, (_, index) => <div className="loading-state__row" key={index} style={{ '--row': index }}><i /><span><b /><b /></span></div>)}</div>}
  </div>;
}
