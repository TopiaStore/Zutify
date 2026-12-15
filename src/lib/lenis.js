import Lenis from 'lenis';

let lenis = null;
let rafId = 0;

export function initLenis() {
  if (lenis) return lenis;
  // hormati reduced-motion & data saver
  if (typeof window !== 'undefined') {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    if (navigator.connection?.saveData) return null;
  }
  lenis = new Lenis({
    autoRaf: false,
    lerp: 0.075, // smooth tapi tidak laggy di HP
    duration: 1.0,
    easing: t => 1 - Math.pow(1 - t, 3), // easeOutCubic
    smoothWheel: true,
    smoothTouch: false, // biar tidak konflik dengan gesture native di mobile
    wheelMultiplier: 1,
    touchMultiplier: 1,
  });

  const raf = (time) => {
    lenis.raf(time);
    rafId = requestAnimationFrame(raf);
  };
  rafId = requestAnimationFrame(raf);

  // pause Lenis saat tab tidak terlihat
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(rafId);
    else rafId = requestAnimationFrame(raf);
  });

  return lenis;
}

export function getLenis() { return lenis; }

export function destroyLenis() {
  if (lenis) { cancelAnimationFrame(rafId); lenis.destroy(); lenis = null; }
}
