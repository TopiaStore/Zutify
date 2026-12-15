import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
export default function FeatureDialog({ title, children, onClose, className = '' }) {
  const ref = useRef(null), close = useRef(onClose);close.current = onClose;
  useEffect(() => {
    const focused = document.activeElement, layer = ref.current?.parentElement, overflow = document.body.style.overflow;
    const siblings = [...document.body.children].filter(n => n !== layer).map(node => ({ node, inert: node.inert }));siblings.forEach(({ node }) => { node.inert = true; });document.body.style.overflow = 'hidden';
    const nodes = () => [...ref.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')].filter(n => n.getClientRects().length);
    nodes()[0]?.focus({ preventScroll: true });
    const keys = e => { if (e.target?.closest?.('[data-button-group-menu]')) return; if (e.key === 'Escape') { e.preventDefault();e.stopImmediatePropagation();close.current(); } else if (e.key === 'Tab') { const a = nodes(), first = a[0], last = a.at(-1);if (e.shiftKey && document.activeElement === first) { e.preventDefault();last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault();first?.focus(); } } };
    window.addEventListener('keydown', keys, true);
    return () => { window.removeEventListener('keydown', keys, true);siblings.forEach(({ node, inert }) => { node.inert = inert; });document.body.style.overflow = overflow;if (focused?.isConnected) focused.focus({ preventScroll: true }); };
  }, []);
  return createPortal(<div className={`feature-overlay ${className}`} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section className="feature-dialog" ref={ref} role="dialog" aria-modal="true" aria-label={title}><header className="feature-dialog__head"><h2>{title}</h2><button className="feature-icon" type="button" onClick={onClose} aria-label={`Tutup ${title}`}><X size={22} /></button></header><div className="feature-dialog__body">{children}</div></section></div>, document.body);
}
