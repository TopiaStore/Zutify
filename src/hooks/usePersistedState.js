import { appStorage, clearAccountKeys, accountKey } from '../lib/accountStorage.js';
import { useCallback, useEffect, useRef, useState } from 'react';

// localStorage bisa berisi data rusak (versi lama, edit manual, kuota penuh).
// Semua akses dibungkus try/catch dan nilainya divalidasi terhadap bentuk awal.
const shapeOf = (value) => {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return typeof value;
};

function readStored(key, initialValue) {
  try {
    const raw = appStorage.getItem(key);
    if (raw === null) return initialValue;
    const parsed = JSON.parse(raw);
    if (shapeOf(parsed) !== shapeOf(initialValue)) return initialValue;
    if (Array.isArray(parsed) && Array.isArray(initialValue) && parsed.length && initialValue.length) {
      const sameKind = parsed.every((item) => shapeOf(item) === shapeOf(initialValue[0]));
      if (!sameKind) return initialValue;
    }
    return parsed;
  } catch {
    return initialValue;
  }
}

export function usePersistedState(key, initialValue) {
  const [value, setValue] = useState(() => readStored(key, initialValue));
  const initialRef = useRef(initialValue), valueRef = useRef(value);

  useEffect(() => {
    const load = event => {
      if (event?.type === 'storage' && event.key !== accountKey(key)) return;
      const next = readStored(key, initialRef.current);
      if (JSON.stringify(valueRef.current) === JSON.stringify(next)) return;
      valueRef.current = next;setValue(next);
    };
    window.addEventListener('rikimusicfy:cloud-applied', load);window.addEventListener('storage', load);
    // Catch hydration between the first render and subscription, without
    // writing a display default back as an intentional account edit.
    load();
    return () => { window.removeEventListener('rikimusicfy:cloud-applied', load);window.removeEventListener('storage', load); };
  }, [key]);

  // Persist only explicit setters, synchronously at the edit boundary. The
  // background merger can then see this edit even before React's next effect;
  // remote hydration never echoes a write or skips the next real user edit.
  // Keep side effects outside React's replayable state-updater functions.
  const setSafe = useCallback((next) => {
    const resolved = typeof next === 'function' ? next(valueRef.current) : next;
    if (resolved === undefined) return;
    const valid = shapeOf(resolved) === shapeOf(initialRef.current) ? resolved : initialRef.current;
    valueRef.current = valid;
    try { appStorage.setItem(key, JSON.stringify(valid)); }
    catch {                                                       }
    setValue(valid);
  }, [key]);

  return [value, setSafe];
}

                                                                            
export function clearPersistedKeys(prefix = 'soft-sound-') {
  try {
    clearAccountKeys(prefix);
    // Resetting this device is not a request to delete its cloud account.
    appStorage.removeItem('__cloud-baseline-v1');appStorage.removeItem('__cloud-pending-v1');
    return true;
  } catch {
    return false;
  }
}
