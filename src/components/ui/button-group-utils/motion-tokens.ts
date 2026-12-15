import type { Transition } from 'motion/react';

                                                                             
export const motionTokens = {
  duration: { instant: 0.12, fast: 0.16, standard: 0.24, considered: 0.48 },
  ease: {
    enter: [0.16, 1, 0.3, 1],
    standard: [0.22, 1, 0.36, 1],
    exit: [0.7, 0, 0.84, 0],
  },
  blur: { soft: 3 },
  spring: {
    snappy: { type: 'spring', stiffness: 440, damping: 36, mass: 0.8 } satisfies Transition,
    morph: { type: 'spring', stiffness: 350, damping: 32, mass: 0.8 } satisfies Transition,
  },
} as const;
