// Use the WebGL renderer from the supplied Preview Navbar 4 Tab HTML.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import LiquidBottomTabs from './liquid/LiquidBottomTabs.jsx';
import { mountReferenceNavbar } from './liquid/referenceNavbarEngine.js';

type Section = 'home' | 'search' | 'library' | 'profile';
type Props = { section: string; onNavigate: (section: Section, focusSearch?: boolean) => void; richGlass?: boolean };
const sections: Section[] = ['home', 'search', 'library', 'profile'];

export default function NavigationBar({ section, onNavigate, richGlass = true }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const controller = useRef<ReturnType<typeof mountReferenceNavbar>>(null);
  const navigate = useRef(onNavigate);
  navigate.current = onNavigate;
  const [fallback, setFallback] = useState(false);
  const index = Math.max(0, sections.indexOf(section as Section));
  const indexRef = useRef(index);
  indexRef.current = index;

  useLayoutEffect(() => {
    if (!root.current || !canvas.current) return;
    try {
      const instance = mountReferenceNavbar(root.current, canvas.current, (id: Section) => navigate.current(id), indexRef.current);
      if (!instance) { setFallback(true); return; }
      controller.current = instance;
      instance.select(indexRef.current);
      return () => { controller.current = null; instance.destroy(); };
    } catch (error) {
      console.error('Reference navbar could not start:', error);
      setFallback(true);
    }
  }, []);
  useEffect(() => { controller.current?.select(index); }, [index]);

  if (fallback) return <LiquidBottomTabs section={section} onNavigate={onNavigate} richGlass={richGlass} />;
  return <div className="reference-navbar" aria-label="Menu utama">
    <canvas className="reference-navbar__canvas" ref={canvas} aria-hidden="true" />
    <div className="reference-navbar__root" ref={root} role="tablist" aria-label="Menu utama" />
  </div>;
}
