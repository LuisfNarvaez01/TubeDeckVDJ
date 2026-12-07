import type { KeyboardEvent, ReactElement } from 'react';
import { Activity } from 'lucide-react';
import type { Genre } from '../dj/automix/genreOf';
import { ENERGY_PROFILE_LABEL, type EnergyProfile } from '../dj/pulso/energyCurve';
import { usePulsoStore } from '../store/usePulsoStore';

const PROFILES: EnergyProfile[] = ['auto', 'warmup', 'peak', 'closing'];

const GENRE_DISPLAY: Record<Genre, string> = {
  reggaeton: 'Reggaetón',
  'pop-latino': 'Pop Latino',
  salsa: 'Salsa',
  merengue: 'Merengue',
  bachata: 'Bachata',
  vallenato: 'Vallenato',
  popular: 'Popular',
  balada: 'Balada',
  'rock-es': 'Rock',
  'pop-anglo': 'Pop Anglo',
  electronica: 'Electrónica',
  'regional-mx': 'Regional',
  champeta: 'Champeta',
  otros: 'Mix'
};

interface PulsoControlProps {
  compact?: boolean;
}

/** Standalone Pulso autonomous DJ control: toggle, energy profile selector and live tanda readout. */
export function PulsoControl({ compact = false }: PulsoControlProps): ReactElement {
  const enabled = usePulsoStore((s) => s.enabled);
  const energyProfile = usePulsoStore((s) => s.energyProfile);
  const tandaStatus = usePulsoStore((s) => s.tandaStatus);
  const lastTransitionLabel = usePulsoStore((s) => s.lastTransitionLabel);
  const setEnabled = usePulsoStore((s) => s.setEnabled);
  const setEnergyProfile = usePulsoStore((s) => s.setEnergyProfile);

  const handleProfileKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = PROFILES.indexOf(energyProfile);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      setEnergyProfile(PROFILES[(idx + 1) % PROFILES.length]);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      setEnergyProfile(PROFILES[(idx - 1 + PROFILES.length) % PROFILES.length]);
    }
  };

  const genreLabel = tandaStatus ? GENRE_DISPLAY[tandaStatus.genre] : null;

  return (
    <div
      className={`flex flex-col gap-1.5 rounded-lg border border-white/[0.06] bg-surface ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Modo Pulso"
          onClick={() => setEnabled(!enabled)}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors duration-150 cursor-pointer ${
            enabled
              ? 'border-deck-a/50 bg-deck-a/15 text-deck-a'
              : 'border-white/[0.06] bg-raised text-ink-soft hover:bg-raised-2 hover:text-ink'
          }`}
        >
          <Activity className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Modo Pulso</span>
          <span
            aria-hidden="true"
            className={`ml-0.5 inline-block h-1.5 w-1.5 rounded-full ${
              enabled ? 'bg-deck-a' : 'bg-muted/50'
            }`}
          />
        </button>

        <div
          role="radiogroup"
          aria-label="Perfil de energía de Pulso"
          onKeyDown={handleProfileKeyDown}
          className="flex items-center rounded-md border border-white/[0.06] bg-ground p-0.5 text-[10px]"
        >
          {PROFILES.map((profile) => {
            const active = energyProfile === profile;
            return (
              <button
                key={profile}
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
      </div>

      {enabled && (
        <div
          aria-live="polite"
          className="flex items-center justify-between gap-2 text-[11px] text-ink-soft"
        >
          <span className="truncate">
            Pulso
            {genreLabel && tandaStatus && tandaStatus.playedInTanda > 0 ? (
              <>
                {' · Tanda '}
                <span className="text-ink font-medium">{genreLabel}</span>{' '}
                <span className="font-mono-tabular text-deck-a">
                  ({tandaStatus.playedInTanda}/{tandaStatus.targetInTanda})
                </span>
              </>
            ) : (
              ' · Escuchando mezcla'
            )}
            {lastTransitionLabel ? ` · Mezcla ${lastTransitionLabel}` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
