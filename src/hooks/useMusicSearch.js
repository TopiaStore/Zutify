import { useCallback, useEffect, useState } from 'react';
import { usePersistedState } from './usePersistedState.js';
import { getApi } from '../lib/api.js';

export default function useMusicSearch(query, enabled) {
  const [suggestions, setSuggestions] = useState([]);
  // Same storage key and data shape: moving the input never resets history.
  const [storedHistory, setHistory] = usePersistedState('soft-sound-search-history', []);
  const history = Array.isArray(storedHistory) ? storedHistory.filter(item => typeof item === 'string').slice(0, 10) : [];
  useEffect(() => {
    const term = query.trim();
    setSuggestions([]);
    if (!enabled || term.length < 2) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      getApi('suggest', { q: term.slice(0, 80) }, { signal: controller.signal })
        .then(data => { if (!controller.signal.aborted) setSuggestions(Array.isArray(data) ? data.filter(item => typeof item === 'string').slice(0, 6) : []); })
        .catch(() => { if (!controller.signal.aborted) setSuggestions([]); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, enabled]);
  const remember = useCallback(value => {
    const term = String(value || '').trim().slice(0, 120);
    if (!term) return;
    setHistory(previous => [term, ...(Array.isArray(previous) ? previous : []).filter(item => typeof item === 'string' && item.toLowerCase() !== term.toLowerCase())].slice(0, 10));
    setSuggestions([]);
  }, [setHistory]);
  const remove = useCallback(term => setHistory(previous => (Array.isArray(previous) ? previous : []).filter(item => item !== term)), [setHistory]);
  const clear = useCallback(() => setHistory([]), [setHistory]);
  return { history, suggestions, remember, remove, clear };
}
