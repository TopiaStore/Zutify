import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  LIQUID_TABS_COUNT,
  LIQUID_TABS_PRESS_SCALE,
  LIQUID_TABS_ROUTE,
  clamp,
  displacementPixels,
  liquidTabsGeometry,
  springSnap,
  springState,
  springStep,
  springTo,
} from '../../lib/liquidTabs.ts';

// Bottom tabs – the owner's "Preview Navbar 4 Tab" design, rebuilt on the DOM.
//
// The upload renders the capsule with WebGL2 because it refracts a demo
// wallpaper. The real app cannot hand a live page to a canvas (there is no
// drawImage(document.body) and html2canvas is not a dependency here), so the
// same design runs on the repo's proven option instead: a CSS `backdrop-filter`
// capsule (the real app blurs through it) plus the SVG displacement filter that
// already ships in this project for liquid refraction. Icons, labels, spring
// constants (78/56 press stretch, 1000 "value" stiffness) and the two-layer
// "labels / colour" compositing of the reference are kept 1:1.
const TABS = [
  { id: 'home', label: 'Beranda' },
  { id: 'search', label: 'Cari' },
  { id: 'library', label: 'Koleksi' },
  { id: 'profile', label: 'Profil' },
];

const FILTER_ID = 'liquid-tabs-refraction';
const MAP_W = 78;
const MAP_H = 56;

function TabIcon({ id }) {
  const common = { width: 24, height: 24, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' };
  if (id === 'home') {
    return <svg {...common}><path fill="currentColor" d="M11.05 2.6a1.6 1.6 0 0 1 1.9 0l8.4 6.9c.35.29.55.72.55 1.17v8.83A2.5 2.5 0 0 1 19.4 22h-3.53a1 1 0 0 1-1-1v-5.15a2.87 2.87 0 0 0-5.74 0V21a1 1 0 0 1-1 1H4.6a2.5 2.5 0 0 1-2.5-2.5V10.67c0-.45.2-.88.55-1.17z" /></svg>;
  }
  if (id === 'search') {
    return <svg {...common} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m16 16 4 4" /></svg>;
  }
  if (id === 'library') {
    return <svg {...common}><rect x="6" y="3" width="12" height="18" rx="3" fill="currentColor" /><circle cx="11" cy="14" r="1.8" fill="#fff" /></svg>;
  }
  // Profil – the reference's Material "person" outline, scaled from its 960 box.
  return <svg {...common} viewBox="0 -960 960 960"><path fill="currentColor" d="M480-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47ZM160-160v-112q0-34 17.5-62.5T224-378q62-31 126-46.5T480-440q66 0 130 15.5T736-378q29 15 46.5 43.5T800-272v112H160Z" /></svg>;
}

function useDisplacementMap() {
  const [href, setHref] = useState('');
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const chromium = /(?:Chrome|Chromium|Edg)\/\d+/.test(navigator.userAgent);
    const supported = chromium && Boolean(
      window.CSS?.supports?.('backdrop-filter', `url("#${FILTER_ID}")`)
      || window.CSS?.supports?.('-webkit-backdrop-filter', `url("#${FILTER_ID}")`),
    );
    if (!supported) return undefined;
    let cancelled = false;
    const idle = window.requestIdleCallback || (callback => window.setTimeout(callback, 350));
    idle(() => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = MAP_W;
        canvas.height = MAP_H;
        const context = canvas.getContext('2d');
        if (!context) return;
        const image = context.createImageData(MAP_W, MAP_H);
        image.data.set(displacementPixels(MAP_W, MAP_H));
        context.putImageData(image, 0, 0);
        setHref(canvas.toDataURL('image/png'));
      } catch {                                  }
    });
    return () => { cancelled = true; };
  }, []);
  return href;
}

export default function LiquidBottomTabs({ section, onNavigate, richGlass = true }) {
  const rootRef = useRef(null);
  const rowRef = useRef(null);
  const pillRef = useRef(null);
  const values = useRef({
    value: springState(liquidTabsIndexFor(section)),
    press: springState(0),
  });
  const reduceMotion = useRef(false);
  const href = useDisplacementMap();
  const refraction = Boolean(href) && richGlass !== false;

  // ---- physics loop: only runs while something is actually moving ----------
  const frame = useRef(0);
  const releaseTimer = useRef(0);
  const last = useRef(0);
  const tick = useCallback((now) => {
    frame.current = 0;
    const state = values.current;
    const dt = Math.min((now - (last.current || now)) / 1000, 0.05);
    last.current = now;
    const value = springStep(state.value, dt, { dampingRatio: 1, stiffness: 1000, threshold: 0.001 });
    const press = springStep(state.press, dt, { dampingRatio: 1, stiffness: 1000, threshold: 0.001 });
    const width = rootRef.current?.offsetWidth || 0;
    const geometry = liquidTabsGeometry(width, LIQUID_TABS_COUNT);
    if (pillRef.current && geometry) {
      const slotPlace = geometry.pillWidth;
      const rest = Math.max(0, clamp(value, 0, LIQUID_TABS_COUNT - 1) * slotPlace);
      pillRef.current.style.transform = `translate3d(${rest.toFixed(2)}px, 0, 0)`;
      const stretch = 1 + (LIQUID_TABS_PRESS_SCALE - 1) * press;
      pillRef.current.style.setProperty('--liquid-press', press.toFixed(4));
      pillRef.current.style.setProperty('--liquid-stretch', stretch.toFixed(4));
    }
    rowRef.current?.style.setProperty('--liquid-tint', clamp(value, 0, LIQUID_TABS_COUNT - 1).toFixed(4));
    if (!state.value.settled || !state.press.settled) frame.current = window.requestAnimationFrame(tick);
    else last.current = 0;
  }, []);
  const wake = useCallback(() => {
    if (reduceMotion.current) return;
    if (!frame.current) frame.current = window.requestAnimationFrame(tick);
  }, [tick]);

  useEffect(() => {
    reduceMotion.current = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    // Release the slot as well as the frame: React 18 StrictMode replays effects,
    // and a stale id here would block every later wake().
    return () => {
      if (frame.current) window.cancelAnimationFrame(frame.current);
      frame.current = 0;
      window.clearTimeout(releaseTimer.current);
    };
  }, []);

  // Paint the resting glass in its real slot before the first frame is shown,
  // so a deep link to ?section=library never flashes Beranda.
  useLayoutEffect(() => {
    const width = rootRef.current?.offsetWidth || 0;
    const geometry = liquidTabsGeometry(width, LIQUID_TABS_COUNT);
    if (!geometry || !pillRef.current) return;
    pillRef.current.style.transform = `translate3d(${(liquidTabsIndexFor(section) * geometry.pillWidth).toFixed(2)}px, 0, 0)`;
    // Only the first paint matters; later changes animate through the spring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!rootRef.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      const geometry = liquidTabsGeometry(rootRef.current?.offsetWidth || 0, LIQUID_TABS_COUNT);
      if (geometry && pillRef.current) {
        pillRef.current.style.transform = `translate3d(${(clamp(values.current.value.value, 0, LIQUID_TABS_COUNT - 1) * geometry.pillWidth).toFixed(2)}px, 0, 0)`;
      }
    });
    observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, []);

  // ---- host state -> pill position ----------------------------------------
  const target = liquidTabsIndexFor(section);
  useEffect(() => {
    const state = values.current.value;
    if (reduceMotion.current) {
      springSnap(state, target);
      if (pillRef.current) {
        const width = rootRef.current?.offsetWidth || 0;
        const geometry = liquidTabsGeometry(width, LIQUID_TABS_COUNT);
        if (geometry) pillRef.current.style.transform = `translate3d(${(target * geometry.pillWidth).toFixed(2)}px, 0, 0)`;
      }
      return;
    }
    springTo(state, target);
    wake();
  }, [target, wake]);

  // ---- press / release ----------------------------------------------------
  const press = useCallback(() => { springTo(values.current.press, 0.55); wake(); }, [wake]);
  const release = useCallback(() => { springTo(values.current.press, 0); wake(); }, [wake]);

  const select = useCallback((id, index) => {
    springTo(values.current.value, index);
    press();
    // Let the press spring relax on its own (the reference's pendingRelease).
    window.clearTimeout(releaseTimer.current);
    releaseTimer.current = window.setTimeout(release, 180);
    wake();
    const route = LIQUID_TABS_ROUTE[id];
    if (route && route !== section && typeof onNavigate === 'function') onNavigate(route);
  }, [onNavigate, press, release, section, wake]);

  const onKeyDown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const keys = { ArrowRight: 1, ArrowLeft: -1 };
    if (!(event.key in keys) && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const buttons = [...(rowRef.current?.querySelectorAll('.liquid-tab-item') || [])];
    const current = buttons.indexOf(document.activeElement);
    const from = current < 0 ? target : current;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? LIQUID_TABS_COUNT - 1 : clamp(from + keys[event.key], 0, LIQUID_TABS_COUNT - 1);
    buttons[next]?.focus({ preventScroll: true });
  };

  // ---- drag across the capsule (the reference's held glass) ---------------
  // A tap must stay a tap: the row only captures the pointer once the finger has
  // actually travelled, so the tab button still gets its native click.
  const drag = useRef({ active: false, startX: 0, startValue: 0, moved: false, pointerId: null });
  const onPointerDown = event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (!pillRef.current) return;
    drag.current = { active: true, startX: event.clientX, startValue: values.current.value.value, moved: false, pointerId: event.pointerId };
    press();
  };
  const onPointerMove = event => {
    const state = drag.current;
    if (!state.active || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    if (!state.moved && Math.abs(dx) < 6) return;
    if (!state.moved) {
      state.moved = true;
      try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch {                                }
    }
    const width = rootRef.current?.offsetWidth || 0;
    const geometry = liquidTabsGeometry(width, LIQUID_TABS_COUNT);
    if (!geometry) return;
    // Absolute mapping from the original contact: a drag never accumulates error.
    const next = clamp(state.startValue + dx / geometry.pillWidth, 0, LIQUID_TABS_COUNT - 1);
    values.current.value.value = next;
    values.current.value.target = next;
    values.current.value.velocity = 0;
    if (reduceMotion.current && pillRef.current) {
      pillRef.current.style.transform = `translate3d(${(next * geometry.pillWidth).toFixed(2)}px, 0, 0)`;
    } else {
      wake();
    }
  };
  const onPointerUp = event => {
    const state = drag.current;
    if (!state.active || state.pointerId !== event.pointerId) return;
    drag.current = { active: false, startX: 0, startValue: 0, moved: false, pointerId: null };
    if (!state.moved) { release(); return; }
    const index = event.type === 'pointercancel' ? target : clamp(Math.round(values.current.value.value), 0, LIQUID_TABS_COUNT - 1);
    release();
    if (reduceMotion.current) {
      springSnap(values.current.value, index);
      const geometry = liquidTabsGeometry(rootRef.current?.offsetWidth || 0, LIQUID_TABS_COUNT);
      if (geometry && pillRef.current) pillRef.current.style.transform = `translate3d(${(index * geometry.pillWidth).toFixed(2)}px, 0, 0)`;
    } else {
      springTo(values.current.value, index);
      wake();
    }
    const id = TABS[index]?.id;
    const route = id ? LIQUID_TABS_ROUTE[id] : null;
    if (route && route !== section && typeof onNavigate === 'function') onNavigate(route);
  };

  const defs = useMemo(() => (href ? (
    <svg className="liquid-tabs-defs" aria-hidden="true" focusable="false" width="0" height="0">
      <filter id={FILTER_ID} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
        <feImage href={href} x="0" y="0" width={MAP_W} height={MAP_H} preserveAspectRatio="none" result="map" />
        <feDisplacementMap in="SourceGraphic" in2="map" scale="26" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  ) : null), [href]);

  return (
    <>
      {defs}
      <nav ref={rootRef} className="liquid-tabs-root" aria-label="Menu utama" data-refraction={refraction ? 'true' : 'false'}>
        <div
          ref={rowRef}
          className="liquid-tabs-row"
          role="tablist"
          aria-label="Menu utama"
          aria-orientation="horizontal"
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{ '--liquid-index': target }}
        >
          {TABS.map((tab, index) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className="liquid-tab-item"
              data-tab={tab.id}
              data-active={index === target ? 'true' : undefined}
              aria-selected={index === target}
              aria-label={tab.label}
              tabIndex={index === target ? 0 : -1}
              onClick={() => select(tab.id, index)}
            >
              <TabIcon id={tab.id} />
              <span>{tab.label}</span>
            </button>
          ))}
          <div ref={pillRef} className="liquid-tabs-pill" aria-hidden="true" />
        </div>
      </nav>
    </>
  );
}

export function liquidTabsIndexFor(section) {
  if (section === 'search') return 1;
  if (section === 'library') return 2;
  if (section === 'profile') return 3;
  return 0;
}
