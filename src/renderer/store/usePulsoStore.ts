import { create } from 'zustand';
import type { EnergyProfile } from '../dj/pulso/energyCurve';
import { sanitizeScheduleSlots, type PulsoScheduleSlot } from '../dj/pulso/schedulePlanner';
import type { TandaSize, TandaStatus } from '../dj/pulso/tandaPlanner';

const PULSO_SETTING_KEY = 'pulso.config';

export type PulsoMaxCueInSec = 8 | 12 | 18;
export type PulsoTransitionMode = 'smart' | 'smooth';
export type PulsoTandaSize = TandaSize;
export type PulsoQrPriority = 'tanda-end' | 'urgent';

interface PersistedPulsoConfig {
  enabled: boolean;
  energyProfile: EnergyProfile;
  smartCueInEnabled: boolean;
  maxCueInSec: PulsoMaxCueInSec;
  smartOutroEnabled: boolean;
  transitionMode: PulsoTransitionMode;
  tandaSize: PulsoTandaSize;
  qrPriority: PulsoQrPriority;
  scheduleSlots: PulsoScheduleSlot[];
}

const VALID_PROFILES: EnergyProfile[] = ['auto', 'warmup', 'peak', 'closing'];
const VALID_MAX_CUE_IN: PulsoMaxCueInSec[] = [8, 12, 18];

function sanitizeConfig(raw: unknown): PersistedPulsoConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      enabled: false,
      energyProfile: 'auto',
      smartCueInEnabled: true,
      maxCueInSec: 18,
      smartOutroEnabled: true,
      transitionMode: 'smart',
      tandaSize: 'standard',
      qrPriority: 'tanda-end',
      scheduleSlots: []
    };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : false;
  const energyProfile = VALID_PROFILES.includes(obj.energyProfile as EnergyProfile)
    ? (obj.energyProfile as EnergyProfile)
    : 'auto';
  const smartCueInEnabled = typeof obj.smartCueInEnabled === 'boolean' ? obj.smartCueInEnabled : true;
  const maxCueInSec = VALID_MAX_CUE_IN.includes(obj.maxCueInSec as PulsoMaxCueInSec)
    ? (obj.maxCueInSec as PulsoMaxCueInSec)
    : 18;
  const smartOutroEnabled = typeof obj.smartOutroEnabled === 'boolean' ? obj.smartOutroEnabled : true;
  const transitionMode: PulsoTransitionMode = obj.transitionMode === 'smooth' ? 'smooth' : 'smart';
  const tandaSize: PulsoTandaSize = obj.tandaSize === 'short' ? 'short' : 'standard';
  const qrPriority: PulsoQrPriority = obj.qrPriority === 'urgent' ? 'urgent' : 'tanda-end';
  const scheduleSlots = sanitizeScheduleSlots(obj.scheduleSlots);
  return {
    enabled,
    energyProfile,
    smartCueInEnabled,
    maxCueInSec,
    smartOutroEnabled,
    transitionMode,
    tandaSize,
    qrPriority,
    scheduleSlots
  };
}

interface PulsoStore extends PersistedPulsoConfig {
  tandaStatus: TandaStatus | null;
  activeScheduleLabel: string | null;
  lastTransitionLabel: string | null;
  operatorNote: string | null;
  holdGenreNonce: number;
  nextTandaNonce: number;
  onHoldCurrentGenre: (() => void) | null;
  onForceNextTandaGenre: (() => void) | null;
  loaded: boolean;
  load: () => Promise<void>;
  setEnabled: (enabled: boolean) => void;
  setEnergyProfile: (profile: EnergyProfile) => void;
  setSmartCueInEnabled: (enabled: boolean) => void;
  setMaxCueInSec: (sec: PulsoMaxCueInSec) => void;
  setSmartOutroEnabled: (enabled: boolean) => void;
  setTransitionMode: (mode: PulsoTransitionMode) => void;
  setTandaSize: (size: PulsoTandaSize) => void;
  setQrPriority: (priority: PulsoQrPriority) => void;
  setScheduleSlots: (slots: PulsoScheduleSlot[]) => void;
  addScheduleSlot: (slot?: Partial<PulsoScheduleSlot>) => void;
  updateScheduleSlot: (id: string, patch: Partial<PulsoScheduleSlot>) => void;
  removeScheduleSlot: (id: string) => void;
  setTandaStatus: (tanda: TandaStatus | null) => void;
  setActiveScheduleLabel: (label: string | null) => void;
  setLastTransitionLabel: (label: string | null) => void;
  setOperatorNote: (note: string | null) => void;
  registerTandaHandlers: (handlers: {
    holdCurrentGenre?: (() => void) | null;
    forceNextTandaGenre?: (() => void) | null;
  }) => void;
  requestHoldCurrentGenre: () => void;
  requestForceNextTandaGenre: () => void;
}

function pickPersisted(state: PersistedPulsoConfig): PersistedPulsoConfig {
  return {
    enabled: state.enabled,
    energyProfile: state.energyProfile,
    smartCueInEnabled: state.smartCueInEnabled,
    maxCueInSec: state.maxCueInSec,
    smartOutroEnabled: state.smartOutroEnabled,
    transitionMode: state.transitionMode,
    tandaSize: state.tandaSize,
    qrPriority: state.qrPriority,
    scheduleSlots: state.scheduleSlots
  };
}

function persistPulso(state: PersistedPulsoConfig): void {
  void window.tubedeckAPI?.setSetting?.(PULSO_SETTING_KEY, pickPersisted(state));
}

export const usePulsoStore = create<PulsoStore>((set, get) => ({
  enabled: false,
  energyProfile: 'auto',
  smartCueInEnabled: true,
  maxCueInSec: 18,
  smartOutroEnabled: true,
  transitionMode: 'smart',
  tandaSize: 'standard',
  qrPriority: 'tanda-end',
  scheduleSlots: [],
  tandaStatus: null,
  activeScheduleLabel: null,
  lastTransitionLabel: null,
  operatorNote: null,
  holdGenreNonce: 0,
  nextTandaNonce: 0,
  onHoldCurrentGenre: null,
  onForceNextTandaGenre: null,
  loaded: false,
  load: async () => {
    const res = await window.tubedeckAPI?.getSetting?.<unknown>(PULSO_SETTING_KEY, {});
    const cfg = sanitizeConfig(res && res.success ? res.data : {});
    set({ ...cfg, loaded: true });
  },
  setEnabled: (enabled) => {
    set({
      enabled,
      ...(enabled ? {} : { operatorNote: null, lastTransitionLabel: null, activeScheduleLabel: null })
    });
    persistPulso(get());
  },
  setEnergyProfile: (energyProfile) => {
    set({ energyProfile });
    persistPulso(get());
  },
  setSmartCueInEnabled: (smartCueInEnabled) => {
    set({ smartCueInEnabled });
    persistPulso(get());
  },
  setMaxCueInSec: (maxCueInSec) => {
    set({ maxCueInSec });
    persistPulso(get());
  },
  setSmartOutroEnabled: (smartOutroEnabled) => {
    set({ smartOutroEnabled });
    persistPulso(get());
  },
  setTransitionMode: (transitionMode) => {
    set({ transitionMode });
    persistPulso(get());
  },
  setTandaSize: (tandaSize) => {
    set({ tandaSize });
    persistPulso(get());
  },
  setQrPriority: (qrPriority) => {
    set({ qrPriority });
    persistPulso(get());
  },
  setScheduleSlots: (rawSlots) => {
    set({ scheduleSlots: sanitizeScheduleSlots(rawSlots) });
    persistPulso(get());
  },
  addScheduleSlot: (slot) => {
    const prev = get().scheduleSlots;
    const nextSlot: PulsoScheduleSlot = {
      id: slot?.id ?? `slot-${Date.now()}-${prev.length + 1}`,
      label: slot?.label?.trim() || `Horario ${prev.length + 1}`,
      startMinute: slot?.startMinute ?? 20 * 60,
      endMinute: slot?.endMinute ?? 0,
      genres: slot?.genres && slot.genres.length > 0 ? slot.genres : ['reggaeton', 'salsa'],
      ...(slot?.energyProfile ? { energyProfile: slot.energyProfile } : {}),
      enabled: slot?.enabled ?? true
    };
    set({ scheduleSlots: sanitizeScheduleSlots([...prev, nextSlot]) });
    persistPulso(get());
  },
  updateScheduleSlot: (id, patch) => {
    const next = get().scheduleSlots.map((slot) =>
      slot.id === id ? { ...slot, ...patch } : slot
    );
    set({ scheduleSlots: sanitizeScheduleSlots(next) });
    persistPulso(get());
  },
  removeScheduleSlot: (id) => {
    set({ scheduleSlots: get().scheduleSlots.filter((slot) => slot.id !== id) });
    persistPulso(get());
  },
  setActiveScheduleLabel: (activeScheduleLabel) => {
    if (get().activeScheduleLabel === activeScheduleLabel) return;
    set({ activeScheduleLabel });
  },
  setTandaStatus: (rawStatus) => {
    const tandaStatus = rawStatus
      ? {
          ...rawStatus,
          playedInTanda: Math.min(rawStatus.playedInTanda, Math.max(1, rawStatus.targetInTanda))
        }
      : null;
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
  setLastTransitionLabel: (lastTransitionLabel) => {
    if (get().lastTransitionLabel === lastTransitionLabel) return;
    set({ lastTransitionLabel });
  },
  setOperatorNote: (operatorNote) => {
    if (get().operatorNote === operatorNote) return;
    set({ operatorNote });
  },
  registerTandaHandlers: ({ holdCurrentGenre, forceNextTandaGenre }) => {
    set({
      onHoldCurrentGenre: holdCurrentGenre ?? null,
      onForceNextTandaGenre: forceNextTandaGenre ?? null
    });
  },
  requestHoldCurrentGenre: () => {
    const { onHoldCurrentGenre, tandaStatus, holdGenreNonce } = get();
    set({ holdGenreNonce: holdGenreNonce + 1 });
    if (onHoldCurrentGenre) {
      onHoldCurrentGenre();
      return;
    }
    if (tandaStatus) {
      set({
        tandaStatus: {
          ...tandaStatus,
          targetInTanda: tandaStatus.targetInTanda + 2
        }
      });
    }
  },
  requestForceNextTandaGenre: () => {
    const { onForceNextTandaGenre, tandaStatus, nextTandaNonce } = get();
    set({ nextTandaNonce: nextTandaNonce + 1 });
    if (onForceNextTandaGenre) {
      onForceNextTandaGenre();
      return;
    }
    if (tandaStatus) {
      set({
        tandaStatus: {
          ...tandaStatus,
          targetInTanda: Math.max(1, tandaStatus.playedInTanda)
        }
      });
    }
  }
}));
