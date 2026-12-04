import { create } from 'zustand';

/** How much the app moves: everything, only soft fades, or nothing. */
export type MotionLevel = 'completo' | 'suave' | 'apagado';

export const MOTION_SETTING_KEY = 'motionLevel';
export const MOTION_LEVELS: ReadonlyArray<{ id: MotionLevel; label: string; hint: string }> = [
  { id: 'completo', label: 'Completo', hint: 'Todo en movimiento: discos, brillos y pulsos.' },
  { id: 'suave', label: 'Suave', hint: 'Solo transiciones tranquilas. Ideal para equipos justos.' },
  { id: 'apagado', label: 'Apagado', hint: 'Nada se anima.' }
];

export function isMotionLevel(v: unknown): v is MotionLevel {
  return v === 'completo' || v === 'suave' || v === 'apagado';
}

/**
 * The level in force: the saved choice if there is one; otherwise "completo", or "suave"
 * when Windows asks to reduce motion. A saved "completo" is also capped to "suave" by the OS flag.
 */
export function resolveMotionLevel(saved: unknown, prefersReduced: boolean): MotionLevel {
  const chosen: MotionLevel = isMotionLevel(saved) ? saved : 'completo';
  if (prefersReduced && chosen === 'completo') return 'suave';
  return chosen;
}

interface MotionStore {
  /** What the user picked (null = never chose). */
  saved: MotionLevel | null;
  prefersReduced: boolean;
  /** Resolved level; read this from anywhere. */
  level: MotionLevel;
  setSaved: (saved: MotionLevel | null) => void;
  setPrefersReduced: (reduced: boolean) => void;
}

export const useMotionStore = create<MotionStore>((set, get) => ({
  saved: null,
  prefersReduced: false,
  level: 'completo',
  setSaved: (saved) => set({ saved, level: resolveMotionLevel(saved, get().prefersReduced) }),
  setPrefersReduced: (prefersReduced) =>
    set({ prefersReduced, level: resolveMotionLevel(get().saved, prefersReduced) })
}));

export function getMotionLevel(): MotionLevel {
  return useMotionStore.getState().level;
}

// ---- Bass bus: the render loop publishes the on-air low band, cheap listeners react ----

type BassListener = (bass: number) => void;
const bassListeners = new Set<BassListener>();

export function subscribeBass(fn: BassListener): () => void {
  bassListeners.add(fn);
  return () => {
    bassListeners.delete(fn);
  };
}

export function publishBass(bass: number): void {
  bassListeners.forEach((fn) => fn(bass));
}
