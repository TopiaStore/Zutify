import brand from '../data/brand.json';

export default function Brand({ onClick, compact = false }) {
  return (
    <button type="button" className={`brand ${compact ? 'brand--compact' : ''}`} onClick={onClick} aria-label="Zutify — beranda musik">
      <img className="brand__mark" src={brand.mark} width="32" height="32" alt="" decoding="async" />
      <span className="brand__word">Zutify</span>
    </button>
  );
}
