import { useEffect, useSyncExternalStore } from 'react';
import { initOffline, offlineSnapshot, subscribeOffline } from '../lib/offline.js';

// Stable, shared snapshot: count, list and bytes change in the same render.
export default function useOfflineLibrary() {
  const snapshot = useSyncExternalStore(subscribeOffline, offlineSnapshot, offlineSnapshot);
  useEffect(() => { initOffline(); }, []);
  return snapshot;
}
