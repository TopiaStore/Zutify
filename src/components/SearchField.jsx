import { useEffect, useRef, useState } from 'react';
import { Mic, Search, X } from 'lucide-react';

export default function SearchField({ id, value, onChange, onFocus, onMic, onSubmit, onExit, inputRef, placeholder = 'Cari lagu, artis, atau playlist', compact = false, suggestions = [], onSuggestion }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(-1);
  const ownRef = useRef(null), ref = inputRef || ownRef;
  const blurTimer = useRef(null);
  const items = open ? [...new Set(suggestions.filter(item => typeof item === 'string' && item))].slice(0, 6) : [];
  useEffect(() => () => window.clearTimeout(blurTimer.current), []);
  useEffect(() => setSelected(-1), [value]);

  function pick(item) {
    window.clearTimeout(blurTimer.current);
    if (onSuggestion) onSuggestion(item); else onChange(item);
    setOpen(false); setSelected(-1);
  }

  return <div className="search-field-wrap" role="search" aria-label="Pencarian musik">
    <div className={`search-field ${compact ? 'search-field--compact' : ''}`}>
      <Search size={21} strokeWidth={1.8} aria-hidden="true" />
      <label className="sr-only" htmlFor={id}>Cari musik</label>
      <input id={id} ref={ref} type="search" value={value} maxLength={120}
        onChange={event => { onChange(event.target.value); setOpen(true); }}
        onFocus={event => { window.clearTimeout(blurTimer.current); setOpen(true); onFocus?.(event); }}
        onBlur={() => { blurTimer.current = window.setTimeout(() => setOpen(false), 140); }}
        onKeyDown={event => {
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!items.length) onExit?.(); setOpen(false); setSelected(-1); }
          if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length) {
            event.preventDefault();
            setSelected(index => event.key === 'ArrowDown' ? (index + 1) % items.length : (index <= 0 ? items.length - 1 : index - 1));
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (selected >= 0 && items[selected]) pick(items[selected]);
            else if (value.trim()) { setOpen(false); onSubmit?.(value.trim()); }
          }
        }}
        placeholder={placeholder} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
        role="combobox" aria-autocomplete="list" aria-expanded={items.length > 0}
        aria-controls={items.length ? `suggest-${id}` : undefined}
        aria-activedescendant={selected >= 0 && items[selected] ? `${id}-option-${selected}` : undefined}
      />
      {value && <button type="button" className="search-field__clear" onClick={() => { onChange(''); setSelected(-1); ref.current?.focus(); }} aria-label="Bersihkan pencarian"><X size={18} /></button>}
      <span className="search-field__divider" aria-hidden="true" />
      <button type="button" className="search-field__mic" onClick={onMic} aria-label="Cari dengan suara"><Mic size={20} strokeWidth={1.7} /></button>
    </div>
    {items.length > 0 && <ul className="search-suggest" id={`suggest-${id}`} role="listbox" aria-label="Saran pencarian">
      {items.map((item, index) => <li key={item} id={`${id}-option-${index}`} role="option" aria-selected={selected === index}><button type="button" tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => pick(item)}><Search size={16} aria-hidden="true" /><span>{item}</span></button></li>)}
    </ul>}
  </div>;
}
