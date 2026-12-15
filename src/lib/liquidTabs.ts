// Physics + geometry for the owner's "Preview Navbar 4 Tab" liquid bottom tabs.
// The reference drives its glass with critically damped springs; those springs
// are ported here as pure functions so the same feel runs on the DOM/CSS
// implementation in LiquidBottomTabs.jsx (no WebGL2 context, no wallpaper demo).
//
// Every helper is total: bad input returns a sane, already clamped value.

export const LIQUID_TABS_HEIGHT = 64;
export const LIQUID_TABS_PADDING = 4;
export const LIQUID_TABS_PILL_HEIGHT = 56;
export const LIQUID_TABS_COUNT = 4;
                                                                                
export const LIQUID_TABS_PRESS_SCALE = 78 / 56;
                                                                  
export const LIQUID_TABS_SLOT = 78;

const finite = (value: number, fallback = 0) => (Number.isFinite(value) ? value : fallback);
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, finite(value, min)));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
export const easeOutCubic = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3;

export type TabIndex = 0 | 1 | 2 | 3 | number;

   
                                                                              
                                                                               
                                   
   
export type SpringState = { value: number; target: number; velocity: number; settled: boolean };
export function springState(value = 0): SpringState {
  return { value, target: value, velocity: 0, settled: true };
}
export function springTo(state: SpringState, target: number) {
  if (state.target !== target) state.settled = false;
  state.target = finite(target, state.target);
}
export function springSnap(state: SpringState, value: number) {
  state.value = finite(value, state.value);
  state.target = state.value;
  state.velocity = 0;
  state.settled = true;
}
export function springStep(
  state: SpringState,
  dt: number,
  { dampingRatio = 1, stiffness = 300, threshold = 0.001 } = {},
): number {
  if (state.settled) return state.value;
  const step = clamp(dt, 0, 0.05) / 4;
  const c = 2 * dampingRatio * Math.sqrt(stiffness);
  for (let i = 0; i < 4; i += 1) {
    const displacement = state.value - state.target;
    state.velocity += (-stiffness * displacement - c * state.velocity) * step;
    state.value += state.velocity * step;
  }
  if (Math.abs(state.value - state.target) < threshold && Math.abs(state.velocity) < threshold * 10) {
    state.value = state.target;
    state.velocity = 0;
    state.settled = true;
  }
  return state.value;
}

export type LiquidTabsGeometry = {
  height: number;
  padding: number;
  slot: number;
  itemHeight: number;
  radius: number;
  pillWidth: number;
                                                   
  pillOffset: (index: number) => number;
};

export function liquidTabsGeometry(width: number, count = LIQUID_TABS_COUNT): LiquidTabsGeometry | null {
  if (!Number.isFinite(width) || width <= 0 || !Number.isInteger(count) || count < 1) return null;
  const padding = LIQUID_TABS_PADDING;
  const height = LIQUID_TABS_HEIGHT;
  const slot = Math.max(1, (width - padding * 2) / count);
  return {
    height,
    padding,
    slot,
    itemHeight: height - padding * 2,
    radius: Math.min(height / 2, width / 2),
    pillWidth: slot,
    pillOffset: (index: number) => padding + clamp(Math.round(finite(index)), 0, count - 1) * slot,
  };
}

                                                                            
export function liquidTabsMaxWidth(width: number) {
  if (!Number.isFinite(width) || width <= 0) return 0;
  return Math.min(width, 460);
}

   
                                                                             
                                                                              
                                                                              
                                   
   
export const LIQUID_TABS_SECTIONS = ['home', 'search', 'library', 'profile'] as const;
export function liquidTabsActiveIndex(section: string): number {
  if (section === 'search') return 1;
  if (section === 'library') return 2;
  if (section === 'profile') return 3;
  return 0;
}

                                         
export const LIQUID_TABS_ROUTE: Record<string, string> = {
  home: 'home',
  search: 'search',
  library: 'library',
  profile: 'profile',
};

   
                                                                              
                                                                               
                                                 
   
export function displacementPixels(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 1024 || height > 512) {
    throw new Error('Invalid liquid map dimensions');
  }
  const data = new Uint8ClampedArray(width * height * 4);
  const radius = Math.min(width, height) / 2;
  const band = Math.max(2, radius * 0.55);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const qx = Math.min(Math.max(px, radius), Math.max(radius, width - radius));
      let vx = px - qx;
      let vy = py - radius;
      let distance = Math.hypot(vx, vy);
      if (distance < 1e-6) { vx = 0; vy = -1; distance = 1; }
      const edge = Math.max(0, radius - distance);
      const crown = Math.max(0, 1 - edge / band) ** 2.4;
      const dx = clamp((-vx / distance) * crown * 0.95 - ((px - cx) / cx) * 0.06, -1, 1);
      const dy = clamp((-vy / distance) * crown * 0.95 - ((py - cy) / cy) * 0.06, -1, 1);
      const at = (y * width + x) * 4;
      data[at] = (128 + 127 * dx) | 0;
      data[at + 1] = (128 + 127 * dy) | 0;
      data[at + 2] = 128;
      data[at + 3] = 255;
    }
  }
  return data;
}
