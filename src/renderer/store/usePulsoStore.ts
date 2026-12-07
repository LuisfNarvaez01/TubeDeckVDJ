import { create } from 'zustand';
import type { EnergyProfile } from '../dj/pulso/energyCurve';
import type { TandaStatus } from '../dj/pulso/tandaPlanner';

const PULSO_SETTING_KEY = 'pulso.config';

interface PersistedPulsoConfig {
  enabled: boolean;
  energyProfile: EnergyProfile;
}

const VALID_PROFILES: EnergyProfile[] = ['auto', 'warmup', 'peak', 'closing'];

function sanitizeConfig(raw: unknown): PersistedPulsoConfig {
  if (!raw || typeof raw !== 'object') {
    return { enabled: false, energyProfile: 'auto' };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : false;
  const profile = VALID_PROFILES.includes(obj.energyProfile as EnergyProfile)
    ? (obj.energyProfile as EnergyProfile)
    : 'auto';
  return { enabled, energyProfile: profile };
}

interface PulsoStore {
  enabled: boolean;
  energyProfile: EnergyProfile;
  tandaStatus: TandaStatus | null;
  lastTransitionLabel: string | null;
  loaded: boolean;
  load: () => Promise<void>;
  setEnabled: (enabled: boolean) => void;
  setEnergyProfile: (profile: EnergyProfile) => void;
  setTandaStatus: (tanda: TandaStatus | null) => void;
  setLastTransitionLabel: (label: string | null) => void;
}

function persistPulso(enabled: boolean, energyProfile: EnergyProfile): void {
  void window.tubedeckAPI?.setSetting?.(PULSO_SETTING_KEY, { enabled, energyProfile });
}

export const usePulsoStore = create<PulsoStore>((set, get) => ({
  enabled: false,
  energyProfile: 'auto',
  tandaStatus: null,
  lastTransitionLabel: null,
  loaded: false,
  load: async () => {
    const res = await window.tubedeckAPI?.getSetting?.<unknown>(PULSO_SETTING_KEY, {});
    const cfg = sanitizeConfig(res && res.success ? res.data : {});
    set({ ...cfg, loaded: true });
  },
  setEnabled: (enabled) => {
    const { energyProfile } = get();
    set({ enabled });
    persistPulso(enabled, energyProfile);
  },
  setEnergyProfile: (energyProfile) => {
    const { enabled } = get();
    set({ energyProfile });
    persistPulso(enabled, energyProfile);
  },
  setTandaStatus: (tandaStatus) => {
    const cur = get().tandaStatus;
    if (
      cur &&
      tandaStatus &&
      cur.genre === tandaStatus.genre &&
      cur.playedInTanda === tandaStatus.playedInTanda &&
      cur.targetInTanda === tandaStatus.targetInTanda &&
      cur.nextGenreHint === tandaStatus.nextGenreHint
    ) {
      return;
    }
    if (!cur && !tandaStatus) return;
    set({ tandaStatus });
  },
  setLastTransitionLabel: (lastTransitionLabel) => set({ lastTransitionLabel })
}));
