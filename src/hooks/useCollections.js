import { useEffect, useState } from 'react';
import { onCollections, readCollections } from '../lib/collections.js';
export default function useCollections() { const [items, setItems] = useState(readCollections);useEffect(() => onCollections(() => setItems(readCollections())), []);return items; }
