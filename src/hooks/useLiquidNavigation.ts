import { useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { clamp, displacementPixels, glidePosition, insideCapsule, liquidGeometry, pointerPosition, tabAt, tabTint } from '../lib/liquidNavigation.ts';

type Options = { selected: number; count: number; filterId: string; richGlass: boolean; onSelect: (index: number) => void };
type Controls = { sync: (index: number) => void; click: (index: number, detail: number) => void; key: (event: ReactKeyboardEvent<HTMLElement>) => void };

// The whole glass stays inside the pill. Short taps glide from the active tab;
// holds/drags track the bounded contact and close in place. RAF is decorative:
// only the user's activation may navigate, never an animation callback.
export default function useLiquidNavigation({ selected, count, filterId, richGlass, onSelect }: Options) {
  const barRef = useRef<HTMLElement>(null), controls = useRef<Controls | null>(null);
  const selectedRef = useRef(selected), callback = useRef(onSelect);
  selectedRef.current = selected;callback.current = onSelect;

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const position = bar.querySelector<HTMLDivElement>('.navigation-bar__lens-position');
    const lens = bar.querySelector<HTMLDivElement>('.navigation-bar__lens');
    const filter = bar.querySelector<SVGFilterElement>('filter');
    const map = bar.querySelector<SVGFEImageElement>('feImage');
    const buttons = [...bar.querySelectorAll<HTMLButtonElement>('[data-nav-index]')];
    const displacements = [...bar.querySelectorAll<SVGFEDisplacementMapElement>('feDisplacementMap')];
    const initialGeometry = liquidGeometry(358, 84, 14, count);
    if (!position || !lens || !filter || !map || !initialGeometry || buttons.length !== count) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = motion.matches, disposed = false;
    const pointerSupport = 'PointerEvent' in window;
    const chromium = /(?:Chrome|Chromium|Edg)\/\d+/.test(navigator.userAgent);
    let refraction = richGlass && chromium && Boolean(window.CSS?.supports?.('backdrop-filter', `url("#${filterId}")`) || window.CSS?.supports?.('-webkit-backdrop-filter', `url("#${filterId}")`));
    const mode = () => { bar.dataset.glassMode = !richGlass ? 'light' : refraction ? 'refraction' : 'fallback'; };
    mode();bar.dataset.reducedMotion = String(reduced);map.removeAttribute('href');
    let geometry = initialGeometry;
    let active = selectedRef.current, x = Math.max(0, active) * geometry.slot, y = 0, velocity = 0;
    let hold = 0, frame = 0, lastMove = 0, mapKey = '', lastBoost = 1;
    let dragging = false, gliding = false, held = false, pointerId: number | null = null, moved = false, downX = 0, downY = 0, downAt = 0;
    let glideFrom = 0, glideTo = 0, glideAt = 0, glideDuration = 260;
    const clearHold = () => { window.clearTimeout(hold);hold = 0; };
    const stopGlide = () => { window.cancelAnimationFrame(frame);frame = 0;gliding = false; };
    const hideLens = (immediate = false) => {
      lens.classList.remove('is-visible');bar.dataset.lensActive = 'false';
      if (immediate) lens.getAnimations?.().forEach(animation => animation.cancel());
    };
    const paint = () => buttons.forEach((button, index) => button.style.setProperty('--lg-t', (dragging || gliding ? tabTint(clamp(x, 0, geometry.lastTabX), geometry.slot, index) : Number(index === active)).toFixed(3)));
    const draw = () => {
      if (disposed) return;
      x = clamp(x, geometry.minX, geometry.maxX);y = clamp(y, -geometry.maxY, geometry.maxY);
      position.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`;
      // Do not stretch past the calculated safe bounds; the inner CSS scale
      // is monotonic and never larger than one. Speed only changes refraction.
      lens.style.transform = 'none';
      const boost = 1 + .45 * (reduced ? 0 : Math.min(Math.abs(velocity) / 900, 1));
      if (refraction && Math.abs(boost - lastBoost) >= .04) {
        displacements.forEach((node, index) => node.setAttribute('scale', ([58, 50, 42][index] * geometry.lensHeight / 106 * boost).toFixed(1)));lastBoost = boost;
      }
      paint();
    };
    const releasePointer = (id: number | null) => {
      if (id === null) return;
      try { if (bar.hasPointerCapture(id)) bar.releasePointerCapture(id); } catch {                                  }
    };
    const cancelGesture = (immediate = false) => {
      const id = pointerId;pointerId = null;dragging = false;moved = false;held = false;
      clearHold();stopGlide();releasePointer(id);hideLens(immediate);bar.dataset.motion = 'idle';paint();
      // Leave the carrier in place while the surface closes.
    };
    const prepareMap = () => {
      if (!refraction || reduced) return;
      const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
      const width = Math.round(geometry.lensWidth * dpr), height = Math.round(geometry.lensHeight * dpr), key = `${width}x${height}`;
      if (mapKey === key) return;
      try {
        const canvas = document.createElement('canvas');canvas.width = width;canvas.height = height;
        const context = canvas.getContext('2d');if (!context) throw new Error('Canvas unavailable');
        const image = context.createImageData(width, height);image.data.set(displacementPixels(width, height));context.putImageData(image, 0, 0);
        map.setAttribute('href', canvas.toDataURL('image/png'));mapKey = key;
      } catch { refraction = false;mode();map.removeAttribute('href'); }
    };
    const showLens = () => {
      if (disposed || reduced) return;
      if (bar.closest('[inert]')) { cancelGesture();return; }
      prepareMap();lens.classList.add('is-visible');bar.dataset.lensActive = 'true';
    };
    const tick = (now: number) => {
      frame = 0;
      if (disposed || !gliding) return;
      if (reduced || bar.closest('[inert]')) { cancelGesture(true);return; }
      const next = glidePosition(glideFrom, glideTo, now - glideAt, glideDuration);
      velocity = (next - x) / Math.max(1, now - lastMove) * 1000;lastMove = now;x = next;y = 0;
      if (now - glideAt >= glideDuration) {
        x = glideTo;velocity = 0;gliding = false;bar.dataset.motion = 'idle';draw();hideLens();return;
      }
      draw();frame = window.requestAnimationFrame(tick);
    };
    const animateTap = (index: number) => {
      stopGlide();hideLens(true);
      // Profile has no selected menu: pulse at the destination instead of
      // inventing a previous selection or restoring retired navbar history.
      glideFrom = clamp((active >= 0 ? active : index) * geometry.slot, geometry.minX, geometry.maxX);
      glideTo = clamp(index * geometry.slot, geometry.minX, geometry.maxX);
      x = reduced ? glideTo : glideFrom;y = 0;velocity = 0;
      if (reduced) { bar.dataset.motion = 'idle';draw();return; }
      gliding = true;glideDuration = Math.abs(glideTo - glideFrom) < .1 ? 140 : 260;
      glideAt = lastMove = performance.now();bar.dataset.motion = 'glide';draw();showLens();
      if (gliding) frame = window.requestAnimationFrame(tick);
    };
    const place = (event: PointerEvent, moving: boolean) => {
      const next = pointerPosition(event.clientX, event.clientY, bar.getBoundingClientRect(), geometry), now = performance.now();
      velocity = moving ? clamp((next.x - x) / Math.max(1, now - lastMove) * 1000, -3000, 3000) : 0;
      x = next.x;y = next.y;lastMove = now;draw();
    };
    const select = (index: number, withGlide: boolean) => {
      if (disposed) return;
      if (bar.closest('[inert]')) { cancelGesture();return; }
      const next = Math.round(clamp(index, 0, count - 1));
      if (withGlide) animateTap(next);
      active = next;paint();callback.current(active); // Exactly once, now; no autofocus.
    };
    const measure = () => {
      if (disposed) return;
      cancelGesture(true);
      const box = bar.getBoundingClientRect();
      const next = liquidGeometry(box.width, box.height, parseFloat(getComputedStyle(bar).getPropertyValue('--lg-pad')) || 14, count);
      if (!next) return;
      geometry = next;x = Math.max(0, active) * geometry.slot;y = 0;velocity = 0;lastBoost = 1;
      // Keep the supplied RGB optics proportional to the smaller contained lens.
      displacements.forEach((node, index) => node.setAttribute('scale', ([58, 50, 42][index] * geometry.lensHeight / 106).toFixed(1)));
      bar.style.setProperty('--lg-inset', `${geometry.inset}px`);bar.style.setProperty('--lg-slot', `${geometry.slot}px`);bar.style.setProperty('--lg-width', `${geometry.lensWidth}px`);bar.style.setProperty('--lg-height', `${geometry.lensHeight}px`);
      const margin = Math.max(geometry.lensWidth, geometry.lensHeight) * .4;
      filter.setAttribute('x', String(-margin));filter.setAttribute('y', String(-margin));filter.setAttribute('width', String(Math.round(geometry.lensWidth + margin * 2)));filter.setAttribute('height', String(Math.round(geometry.lensHeight + margin * 2)));
      map.setAttribute('width', String(geometry.lensWidth));map.setAttribute('height', String(geometry.lensHeight));draw();
    };
    const down = (event: PointerEvent) => {
      if (disposed || pointerId !== null || event.isPrimary === false || event.pointerType === 'mouse' && event.button !== 0 || bar.closest('[inert]') || !insideCapsule(event.clientX, event.clientY, bar.getBoundingClientRect())) return;
      cancelGesture(true);pointerId = event.pointerId;dragging = true;moved = false;held = false;
      downX = event.clientX;downY = event.clientY;downAt = performance.now();bar.dataset.motion = 'drag';place(event, false);
      try { bar.setPointerCapture(pointerId); } catch {                                                     }
      hold = window.setTimeout(() => { hold = 0;if (dragging && !disposed) { held = true;showLens(); } }, 140);
    };
    const move = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId || disposed) return;
      if (bar.closest('[inert]')) { cancelGesture();return; }
      const dx = event.clientX - downX, dy = event.clientY - downY;
      // Once activated, capture keeps the same held lens alive even when the
      // finger leaves the pill. Only the surface position is clamped inside.
      if (!moved && !held && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { cancelGesture();return; }
      place(event, true);
      if (!moved && Math.abs(dx) > 4) { moved = true;clearHold();showLens(); }
    };
    const up = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId || disposed) return;
      const box = bar.getBoundingClientRect();
      place(event, false);
      // Lifting outside dismisses the preview without an accidental route;
      // re-entering before lifting remains a normal captured drag selection.
      if (!insideCapsule(event.clientX, event.clientY, box)) { cancelGesture();return; }
      const shortTap = !moved && !held && performance.now() - downAt < 140;
      const index = tabAt(event.clientX, box.left, geometry.pad, geometry.slot, count);
      cancelGesture(shortTap);select(index, shortTap);
    };
    const cancelled = (event: PointerEvent) => { if (event.pointerId === pointerId) cancelGesture(); };
    const visibility = () => { if (document.hidden) cancelGesture(true); };
    const blur = () => cancelGesture();
    // Pill padding is not a focusable button, and route changes may focus a
    // heading. Escape must still cancel an active decorative gesture there.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey || !dragging && !gliding) return;
      const consume = dragging && !bar.closest('[inert]');cancelGesture();
      // A tap glide is only decoration: do not steal Escape from a new dialog
      // or three-dot menu that has taken focus since the route changed.
      if (consume) { event.preventDefault();event.stopPropagation(); }
    };
    const reducedChange = () => { reduced = motion.matches;bar.dataset.reducedMotion = String(reduced);cancelGesture(true); };
    const controller: Controls = {
      sync(index) {
        if (index === active) return; // Preserve our own decorative glide/close.
        active = index >= 0 && index < count ? index : -1;cancelGesture();
      },
      click(index, detail) {
        if (pointerSupport && detail !== 0) return; // Pointerup already committed once.
        cancelGesture(true);select(index, true);
      },
      key(event) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Escape' && (dragging || gliding)) { event.preventDefault();event.stopPropagation();cancelGesture();return; }
        const focused = buttons.findIndex(button => button === document.activeElement);
        const start = focused < 0 ? Math.max(0, active) : focused;
        const index = event.key === 'ArrowRight' ? start + 1 : event.key === 'ArrowLeft' ? start - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null;
        if (index === null) return;
        event.preventDefault();event.stopPropagation();cancelGesture();buttons[clamp(index, 0, count - 1)]?.focus({ preventScroll: true });
      },
    };
    controls.current = controller;
    bar.addEventListener('pointerdown', down);bar.addEventListener('pointermove', move);bar.addEventListener('pointerup', up);bar.addEventListener('pointercancel', cancelled);bar.addEventListener('lostpointercapture', cancelled);
    document.addEventListener('visibilitychange', visibility);document.addEventListener('keydown', escape, true);window.addEventListener('blur', blur);
    if (motion.addEventListener) motion.addEventListener('change', reducedChange);else motion.addListener(reducedChange);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    measure();observer?.observe(bar);if (!observer) window.addEventListener('resize', measure);
    return () => {
      cancelGesture(true);disposed = true;observer?.disconnect();window.removeEventListener('resize', measure);
      bar.removeEventListener('pointerdown', down);bar.removeEventListener('pointermove', move);bar.removeEventListener('pointerup', up);bar.removeEventListener('pointercancel', cancelled);bar.removeEventListener('lostpointercapture', cancelled);
      document.removeEventListener('visibilitychange', visibility);document.removeEventListener('keydown', escape, true);window.removeEventListener('blur', blur);
      if (motion.removeEventListener) motion.removeEventListener('change', reducedChange);else motion.removeListener(reducedChange);
      if (controls.current === controller) controls.current = null;
    };
  }, [count, filterId, richGlass]);

  useLayoutEffect(() => { controls.current?.sync(selected); }, [selected]);
  return {
    barRef,
    onClick: (index: number, event: ReactMouseEvent<HTMLButtonElement>) => controls.current?.click(index, event.detail),
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => controls.current?.key(event),
  };
}
