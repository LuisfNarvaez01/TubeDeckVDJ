import type { ReactElement } from 'react';
import { Sparkles } from 'lucide-react';
import { MOTION_LEVELS, useMotionStore } from '../motion/motionLevel';
import { chooseMotionLevel } from '../motion/useMotionSync';

/** Settings card: how much the app and Screen 2 move. */
export function MotionLevelSetting(): ReactElement {
  const level = useMotionStore((s) => s.level);
  const saved = useMotionStore((s) => s.saved);
  const prefersReduced = useMotionStore((s) => s.prefersReduced);
  const shown = MOTION_LEVELS.find((m) => m.id === level) ?? MOTION_LEVELS[0];

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-ground p-3">
      <h3 className="inline-flex items-center gap-1.5 font-semibold text-ink">
        <Sparkles className="h-4 w-4 text-muted" />
        Animaciones
      </h3>
      <div
        role="radiogroup"
        aria-label="Nivel de animaciones"
        className="grid grid-cols-3 gap-1"
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const i = MOTION_LEVELS.findIndex((m) => m.id === level);
          const next = MOTION_LEVELS[(i + step + MOTION_LEVELS.length) % MOTION_LEVELS.length];
          chooseMotionLevel(next.id);
          e.currentTarget.querySelector<HTMLButtonElement>(`[data-level="${next.id}"]`)?.focus();
        }}
      >
        {MOTION_LEVELS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={level === m.id}
            data-level={m.id}
            tabIndex={level === m.id ? 0 : -1}
            onClick={() => chooseMotionLevel(m.id)}
            className={`rounded border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
              level === m.id
                ? 'border-deck-a/50 bg-raised-2 text-ink'
                : 'border-white/[0.06] bg-raised text-muted hover:text-ink'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-muted">
        {shown.hint}
        {prefersReduced && saved !== 'apagado' ? ' Windows pide reducir el movimiento, por eso no pasa de Suave.' : ''}
      </p>
    </div>
  );
}
