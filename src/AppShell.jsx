import { useEffect } from 'react';
import './styles.css';
import { initLenis } from './lib/lenis.js';
import App from './App.jsx';

export default function AppShell() {
  useEffect(() => {
    initLenis();
  }, []);

  return <App />;
}
