import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Activity, ChevronDown, Plus, SkipForward } from 'lucide-react';
import type { Genre } from '../dj/automix/genreOf';
import { ENERGY_PROFILE_LABEL, type EnergyProfile } from '../dj/pulso/energyCurve';
import { GENRE_LABELS } from '../dj/pulso/schedulePlanner';
import { usePulsoStore } from '../store/usePulsoStore';

const PROFILES: EnergyProfile[] = ['auto', 'warmup', 'peak', 'closing'];

const GENRE_DISPLAY: Record<Genre, string> = GENRE_LABELS;

interface PulsoControlProps {
  compact?: boolean;
  onHoldGenre?: () => void;
  onNextTanda?: () => void;
}

/** Standalone Pulso autonomous DJ control: toggle, energy profile selector and live tanda readout. */
export function PulsoControl({ compact = false, onHoldGenre, onNextTanda }: PulsoControlProps): ReactElement {
  const enabled = usePulsoStore((s) => s.enabled);
  const energyProfile = usePulsoStore((s) => s.energyProfile);
  const tandaStatus = usePulsoStore((s) => s.tandaStatus);
  const activeScheduleLabel = usePulsoStore((s) => s.activeScheduleLabel);
  const operatorNote = usePulsoStore((s) => s.operatorNote);
  const lastTransitionLabel = usePulsoStore((s) => s.lastTransitionLabel);
  const setEnabled = usePulsoStore((s) => s.setEnabled);
  const setEnergyProfile = usePulsoStore((s) => s.setEnergyProfile);
  const requestHoldCurrentGenre = usePulsoStore((s) => s.requestHoldCurrentGenre);
  const requestForceNextTandaGenre = usePulsoStore((s) => s.requestForceNextTandaGenre);
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!compact || !popoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [compact, popoverOpen]);

  const handleProfileKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = PROFILES.indexOf(energyProfile);
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % PROFILES.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + PROFILES.length) % PROFILES.length;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setEnergyProfile(PROFILES[nextIdx]);
      radioRefs.current[nextIdx]?.focus();
    }
  };

  const genreLabel = tandaStatus ? GENRE_DISPLAY[tandaStatus.genre] : null;
  const nextGenreLabel = tandaStatus?.nextGenreHint ? GENRE_DISPLAY[tandaStatus.nextGenreHint] : 'Otro';
  const safePlayed = tandaStatus ? Math.min(tandaStatus.playedInTanda, Math.max(1, tandaStatus.targetInTanda)) : 0;

  const handleHoldGenre = () => {
    requestHoldCurrentGenre();
    onHoldGenre?.();
  };

  const handleNextTanda = () => {
    requestForceNextTandaGenre();
    onNextTanda?.();
  };

  const profileSelector = (
    <div
      role="radiogroup"
      aria-label="Perfil de energía de Pulso"
      onKeyDown={handleProfileKeyDown}
      className="flex items-center rounded-md border border-white/[0.06] bg-ground p-0.5 text-[10px]"
    >
      {PROFILES.map((profile, idx) => {
        const active = energyProfile === profile;
        return (
          <button
            key={profile}
            ref={(el) => {
              radioRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => setEnergyProfile(profile)}
            className={`rounded px-1.5 py-0.5 font-medium transition-colors duration-150 cursor-pointer ${
              active
                ? 'bg-raised-2 text-ink ring-1 ring-white/[0.12]'
                : 'text-muted hover:text-ink-soft'
            }`}
          >
            {ENERGY_PROFILE_LABEL[profile]}
          </button>
        );
      })}
    </div>
  );

  if (compact) {
    return (
      <div
        ref={rootRef}
        className="relative flex h-8 items-center justify-between gap-1.5 rounded-lg border border-white/[0.06] bg-surface px-1.5"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Modo Pulso"
            onClick={() => setEnabled(!enabled)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors duration-150 cursor-pointer ${
              enabled
                ? 'border-live/50 bg-live/15 text-live'
                : 'border-white/[0.06] bg-raised text-ink-soft hover:bg-raised-2 hover:text-ink'
            }`}
          >
            <Activity className="h-3 w-3" aria-hidden="true" />
            <span>Pulso</span>
          </button>
          <span className="truncate text-[10px] text-ink-soft" aria-live="polite">
            {enabled
              ? genreLabel && tandaStatus && safePlayed > 0
                ? `${genreLabel} ${safePlayed}/${tandaStatus.targetInTanda}`
                : activeScheduleLabel || 'Escuchando…'
              : ENERGY_PROFILE_LABEL[energyProfile]}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          aria-expanded={popoverOpen}
          aria-label="Ajustar Modo Pulso"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.06] bg-raised px-1.5 py-0.5 text-[10px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink cursor-pointer"
        >
          <span>{ENERGY_PROFILE_LABEL[energyProfile]}</span>
          <ChevronDown className={`h-3 w-3 transition-transform duration-150 ${popoverOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>

        {popoverOpen ? (
          <div className="absolute inset-x-0 top-9 z-30 flex flex-col gap-2 rounded-lg border border-white/[0.1] bg-raised p-2.5 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">Energía</span>
              {profileSelector}
            </div>
            {enabled ? (
              <>
                <p className="text-[11px] text-ink-soft">
                  {genreLabel && tandaStatus && safePlayed > 0
                    ? `Tanda ${genreLabel} (${safePlayed}/${tandaStatus.targetInTanda})`
                    : 'Escuchando mezcla'}
                  {activeScheduleLabel ? ` · ${activeScheduleLabel}` : ''}
                  {operatorNote ? ` · ${operatorNote}` : lastTransitionLabel ? ` · Mezcla ${lastTransitionLabel}` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Atajos de tanda de Pulso">
                  <button
                    type="button"
                    onClick={handleHoldGenre}
                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-surface px-2 py-1 text-[10px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink cursor-pointer"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Mantener género</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNextTanda}
                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-surface px-2 py-1 text-[10px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink cursor-pointer"
                  >
                    <SkipForward className="h-3 w-3" aria-hidden="true" />
                    <span>Siguiente: {nextGenreLabel}</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[11px] text-muted">Activa Pulso para automatizar tandas, energía y horarios.</p>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-white/[0.06] bg-surface px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Modo Pulso"
          onClick={() => setEnabled(!enabled)}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors duration-150 cursor-pointer ${
            enabled
              ? 'border-live/50 bg-live/15 text-live'
              : 'border-white/[0.06] bg-raised text-ink-soft hover:bg-raised-2 hover:text-ink'
          }`}
        >
          <Activity className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Modo Pulso</span>
          <span
            aria-hidden="true"
            className={`ml-0.5 inline-block h-1.5 w-1.5 rounded-full ${
              enabled ? 'bg-live' : 'bg-muted/50'
            }`}
          />
        </button>

        {profileSelector}
      </div>

      {enabled && (
        <div className="flex flex-col gap-1.5">
          <div
            aria-live="polite"
            className="flex items-center justify-between gap-2 text-[11px] text-ink-soft"
          >
            <span className="truncate">
              Pulso
              {genreLabel && tandaStatus && safePlayed > 0 ? (
                <>
                  {' · Tanda '}
                  <span className="text-ink font-medium">{genreLabel}</span>{' '}
                  <span className="font-mono-tabular text-live">
                    ({safePlayed}/{tandaStatus.targetInTanda})
                  </span>
                </>
              ) : (
                ' · Escuchando mezcla'
              )}
              {activeScheduleLabel ? ` · Horario ${activeScheduleLabel}` : ''}
              {operatorNote ? ` · ${operatorNote}` : lastTransitionLabel ? ` · Mezcla ${lastTransitionLabel}` : ''}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Atajos de tanda de Pulso">
            <button
              type="button"
              onClick={handleHoldGenre}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-raised px-2 py-0.5 text-[10px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-live cursor-pointer"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>Mantener género</span>
            </button>
            <button
              type="button"
              onClick={handleNextTanda}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-raised px-2 py-0.5 text-[10px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-live cursor-pointer"
            >
              <SkipForward className="h-3 w-3" aria-hidden="true" />
              <span>Siguiente: {nextGenreLabel}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
