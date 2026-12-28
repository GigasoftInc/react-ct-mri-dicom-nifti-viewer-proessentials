import { createContext, useCallback, useContext, useMemo, useReducer, type ReactNode } from 'react';
import type { Triple } from './volume';

/** 0 from right to left, 1 from front to back, 2 up. */
export type Axis = 0 | 1 | 2;

/** The slice that goes through each axis. Its color is part of the theme. */
export const SLICES = [
  { name: 'Sagittal' },
  { name: 'Coronal' },
  { name: 'Axial' },
] as const;

interface Shared {
  /** In mm. */
  position: Triple;
  /** Size of the scan in mm. */
  lengths: Triple;
  /** Moves along one or several axes. */
  move: (to: Partial<Record<Axis, number>>) => void;
}

const PositionContext = createContext<Shared | undefined>(undefined);

/** One position for all charts and sliders inside, wherever they are on the page. */
export function PositionProvider({ lengths, start, children }: { lengths: Triple; start: Triple; children: ReactNode }) {
  const [position, change] = useReducer((before: Triple, to: Partial<Record<Axis, number>>) => {
    const after = before.map((value, axis) => Math.min(Math.max(to[axis as Axis] ?? value, 0), lengths[axis])) as Triple;
    // The same place is no change, so nothing is drawn again.
    return after.every((value, axis) => value === before[axis]) ? before : after;
  }, start);
  const move = useCallback((to: Partial<Record<Axis, number>>) => change(to), []);
  const shared = useMemo(() => ({ position, lengths, move }), [position, lengths, move]);
  return <PositionContext.Provider value={shared}>{children}</PositionContext.Provider>;
}

export function usePosition() {
  const shared = useContext(PositionContext);
  if (!shared) throw new Error('usePosition needs a PositionProvider around it.');
  return shared;
}
