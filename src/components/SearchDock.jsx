import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import SearchField from './SearchField.jsx';

export default function SearchDock({ active, query, onChange, onActivate, onExit, onMic, onSubmit, suggestions, onSuggestion, focusToken, navigation, children }) {
  const input = useRef(null), dock = useRef(null), field = useRef(null), player = useRef(null), menu = useRef(null);
  const consumedFocus = useRef(0);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(() => window.visualViewport?.height || window.innerHeight);

  useEffect(() => {
    // Consume an explicit focus request once. Re-entering Search via a navbar
    // drag or browser Back must not reopen the keyboard using an old request.
    const requested = Boolean(focusToken) && focusToken !== consumedFocus.current;
    consumedFocus.current = focusToken;
    if (!active) { if (document.activeElement === input.current) input.current.blur(); return; }
    if (requested) input.current?.focus({ preventScroll: true });
  }, [active, focusToken]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const update = () => {
      const editing = document.activeElement === input.current;
      const inset = editing ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      setKeyboardInset(Math.round(inset));
      setViewportHeight(viewport.height);
      setKeyboardOpen(editing && (inset > 100 || viewport.height < window.screen.height * .6));
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    update();
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);

  useLayoutEffect(() => {
    const shell = dock.current?.closest('.app-shell'), header = shell?.querySelector('.app-header');
    if (!shell || !header) return undefined;
    const measure = () => {
      const searchHeight = field.current?.getBoundingClientRect().height || 0;
      const playerHeight = player.current?.getBoundingClientRect().height || 0;
      const menuHeight = menu.current?.getBoundingClientRect().height || 0;
      const menuOffset = menuHeight ? menuHeight + 10 : 0;
      const bottomHeight = menuOffset + (active ? playerHeight : playerHeight + searchHeight + (playerHeight ? 10 : 0));
      shell.style.setProperty('--navigation-offset', `${Math.ceil(menuOffset)}px`);
      shell.style.setProperty('--dock-height', `${Math.ceil(bottomHeight)}px`);
      shell.style.setProperty('--header-height', `${Math.ceil(header.getBoundingClientRect().height)}px`);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    [header, field.current, player.current, menu.current].filter(Boolean).forEach(node => observer?.observe(node));
    return () => { observer?.disconnect(); shell.style.removeProperty('--dock-height'); shell.style.removeProperty('--header-height'); shell.style.removeProperty('--navigation-offset'); };
  }, [active, keyboardOpen, Boolean(children), Boolean(navigation)]);

  const submit = term => { onSubmit(term); input.current?.blur(); };
  return <div ref={dock} className={`search-dock ${active ? 'search-dock--active' : ''} ${keyboardOpen ? 'search-dock--keyboard' : ''}`} style={{ '--keyboard-inset': `${keyboardInset}px`, '--visible-viewport-height': `${viewportHeight}px` }} role="region" aria-label="Pencarian dan pemutar musik">
    {!keyboardOpen && children && <div ref={player} className="search-dock__player">{children}</div>}
    {                                                                                   }
    <div ref={field} className="search-dock__field" data-position={active ? 'top' : 'bottom'}>
      <SearchField id="global-music-search" value={active ? query : ''} inputRef={input}
        onChange={value => { onActivate(); onChange(value); }} onFocus={onActivate} onMic={onMic} onSubmit={submit} onExit={onExit}
        placeholder="Cari lagu, artis, atau playlist" suggestions={active ? suggestions : []}
        onSuggestion={value => { onSuggestion(value); input.current?.blur(); }}
      />
    </div>
    {!keyboardOpen && navigation && <div ref={menu} className="search-dock__navigation">{navigation}</div>}
  </div>;
}
