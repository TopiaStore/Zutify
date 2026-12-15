import { useCallback, useEffect, useRef, useState } from 'react';
import { navigationEntry, normalizeSection, sectionFromSearch, sectionUrl } from '../lib/navigation.js';

const HISTORY_KEY = 'rikimusicfyScreen';

export default function useAppNavigation() {
  const [activeSection, setActiveSection] = useState(() => sectionFromSearch(window.location.search));
  const [direction, setDirection] = useState('forward');
  const current = useRef(activeSection);
  const index = useRef(0);
  // Retain an explicit layout reset across reload, but do not reset ordinary
  // default/no-navbar history or pre-existing legacy entries on every mount.
  const epoch = useRef(navigationEntry(window.history.state).epoch);
  const shouldFocusTitle = useRef(false);

  useEffect(() => {
    const oldSection = new URLSearchParams(window.location.search).get('section');
    const anchor = ['charts', 'radio'].includes(oldSection) ? 'profile-statistics' : window.location.hash;
    window.history.replaceState({ ...window.history.state, [HISTORY_KEY]: { index: 0, epoch: epoch.current } }, '', sectionUrl(current.current, window.location.href, anchor));
    const onPopState = (event) => {
      const entry = navigationEntry(event.state), retired = entry.epoch !== epoch.current;
      const nextIndex = retired ? 0 : entry.index;
      setDirection(retired || nextIndex < index.current ? 'back' : 'forward');
      index.current = nextIndex;
      current.current = retired ? 'home' : sectionFromSearch(window.location.search);
      if (retired) {
        // The browser cannot delete arbitrary earlier history entries. Retire
        // only our older same-document screens, replacing them with Home.
        window.history.replaceState({ ...event.state, [HISTORY_KEY]: { index: 0, epoch: epoch.current } }, '', sectionUrl('home', window.location.href));
      }
      shouldFocusTitle.current = true;
      setActiveSection(current.current);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!shouldFocusTitle.current || activeSection === 'search') return;
    shouldFocusTitle.current = false;
    const frame = window.requestAnimationFrame(() => {
      document.querySelector(`#section-${activeSection} .page-title`)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeSection]);

  const navigate = useCallback((id, { replace = false } = {}) => {
    const next = normalizeSection(id);
    if (next === current.current) return;
    setDirection(next === 'home' ? 'back' : 'forward');
    if (!replace) index.current += 1;
    const state = { ...window.history.state, [HISTORY_KEY]: { index: index.current, epoch: epoch.current } };
    window.history[replace ? 'replaceState' : 'pushState'](state, '', sectionUrl(next, window.location.href));
    current.current = next;
    shouldFocusTitle.current = next !== 'search';
    setActiveSection(next);
  }, []);

  const resetBackToHome = useCallback(() => {
    // Navigation marker, not an authentication token. Only the explicit
    // navbar-on -> off transition calls this; the visible screen stays put.
    epoch.current = window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    index.current = 0;
    window.history.replaceState({ ...window.history.state, [HISTORY_KEY]: { index: 0, epoch: epoch.current } }, '', sectionUrl(current.current, window.location.href, window.location.hash));
  }, []);

  const goBack = useCallback(() => {
    // A cold start or explicit navbar-off reset has no current in-app back
    // stack. Never follow retired menu history or an unrelated external page.
    if (index.current > 0) window.history.back();
    else navigate('home', { replace: true });
  }, [navigate]);

  return { activeSection, direction, navigate, goBack, resetBackToHome };
}
