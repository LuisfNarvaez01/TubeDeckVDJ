import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CloudDownload,
  Frame,
  Headphones,
  Keyboard,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Radio,
  Sliders,
  Sparkles,
  X
} from 'lucide-react';
import type {
  Crate,
  DeckId,
  MidiMapping,
  TasteSeedTrack,
  TasteSummary,
  VideoQualityPreference,
  FeedbackSignal,
  UpNextInfo,
  YouTubeTrack
} from '../shared/types';
import {
  AudioDspEngine,
  type AudioFxId,
  type CrossfaderCurve,
  type EqBand,
  type FxBeatDivision,
  type SamplerPadId
} from './audio/AudioDspEngine';
import { AudioOutputRouter } from './audio/AudioOutputRouter';
import { DualDeckMediaSync } from './audio/DualDeckMediaSync';
import { DeckPanel } from './components/DeckPanel';
import { HistoryAndCratesTab } from './components/HistoryAndCratesTab';
import { InteractiveGuideModal } from './components/InteractiveGuideModal';
import { TasteSetupModal } from './components/TasteSetupModal';
import { PulseBrandMark } from './components/ui/PulseBrandMark';
import { publishBass } from './motion/motionLevel';
import { useMotionSync } from './motion/useMotionSync';
import { LocalLibraryTab } from './components/LocalLibraryTab';
import { MixerCenter } from './components/MixerCenter';
import { OverlayControls } from './components/OverlayControls';
import { QueueTab } from './components/QueueTab';
import { PulsoControl } from './components/PulsoControl';
import { activateDialogFocus } from './controllers/dialogFocus';
import { RequestsTab } from './components/RequestsTab';
import { buildCloudQueueSnapshot, executeRemoteCtl } from './dj/lantifyControlBridge';
import { currentCandidate, pickUpNext, queueRequestOrder, SongRequestBridge } from './dj/SongRequestBridge';
import { PromoDriver } from './video/promoDriver';
import { usePromoStore } from './store/usePromoStore';
import { getKaraokeController } from './karaoke/KaraokeController';
import { attachKaraokeEngine, setDeckPitch } from './karaoke/karaokeAudio';
import { useKaraokeBridge } from './karaoke/useKaraokeBridge';
import { activeQr, pendingRequestCount, tableLabel, useSongRequestStore } from './store/useSongRequestStore';
import { SearchBrowserTab } from './components/SearchBrowserTab';
import {
  SimpleBoothView,
  buildSimpleBarChips,
  persistViewMode,
  readSavedViewMode,
  type BoothViewMode,
  type SimpleBarChip,
  type SimpleBarChipId
} from './components/SimpleBoothView';
import { SuggestionsTab } from './components/SuggestionsTab';
import { SettingsTab } from './components/SettingsTab';
import { type RgbWaveSample } from './components/ui/RgbWaveformStrip';
import { VideoPreviewBar } from './components/VideoPreviewBar';
import { PhaseMeter } from './components/ui/PhaseMeter';
import { RundownColumn } from './components/RundownColumn';
import { RecordButton } from './components/RecordButton';
import { MessagesCenter } from './components/MessagesCenter';
import { NotificationsCenter } from './components/NotificationsCenter';
import { AccountWarning } from './components/AccountGate';
import { useYouTubeAccess } from './components/YouTubeAccess';
import { useNetworkStatus } from './components/NetworkStatus';
import { mergeOverlayConfig, OVERLAY_SETTING_KEY, persistOverlayConfig } from './video/overlayPersistence';
import { bindOverlaySettings } from './video/bindOverlaySettings';
import { MixRecorder, type MixRecordingKind } from './audio/MixRecorder';
import { HotkeyManager, type HotkeyAction } from './controllers/HotkeyManager';
import { MidiLearnEngine, type MidiLearnMode } from './controllers/MidiLearnEngine';
import { BpmAndWaveformEngine } from './dj/BpmAndWaveformEngine';
import {
  computeOriginalBpmFromTap,
  computeSmartSync,
  computeTransitionGainMatch,
  evaluateBpmSampleGate,
  formatTempoDeviation,
  shouldAutoBeatMatchTransition,
  stepGainReturn,
  stepTempoReturnPitch
} from './dj/tempoAndLoudness';
import {
  beatPhase,
  estimateBeatAnchor,
  phaseCorrectionSec,
  phaseOffsetBeats,
  type OnsetSample
} from './dj/BeatPhase';
import { ChromaAccumulator } from './dj/HarmonicKey';
import { CueLoopTempoController } from './dj/CueLoopTempoController';
import { evaluateFaderStart } from './dj/faderStart';
import {
  type AutomixFadeType,
  DeckLoadSupersededError,
  QueueAndAutomixEngine
} from './dj/QueueAndAutomixEngine';
import {
  createSilenceTrimState,
  isSilenceTrimInhibited,
  shouldRunPulsoSilenceTrim,
  stepSmartCueIn,
  resetSmartOutro,
  clearOutroPending,
  stepSmartOutro,
  type SilenceTrimState
} from './dj/pulso/silenceTrim';
import { evaluatePulsoTransitionCurve, hasPulsoManualMixerEdit, capturePulsoDeckSnapshot, restorePulsoDeckSnapshot, releasePulsoDspOwnership, type PulsoDeckSnapshot } from './dj/pulso/transitionCurves';
import { passesQuality } from './dj/automix/qualityFilter';
import { buildGuestMomentFromSlot, pickGenreSearchQuery } from './dj/pulso/schedulePlanner';
import { bpmConfidenceForEstimate, planPulsoTransition, type PulsoTransitionStrategy } from './dj/pulso/transitionPlanner';
import { useDeckStore } from './store/useDeckStore';
import { useShallow } from 'zustand/react/shallow';
import { isTrackDrag, readDraggedTrack } from './dnd/trackDrag';
import { useLibraryStore } from './store/useLibraryStore';
import { useMixerStore } from './store/useMixerStore';
import { usePulsoStore } from './store/usePulsoStore';
import { useSettingsStore } from './store/useSettingsStore';
import {
  OverlayCompositor,
  cleanTrackTitleForOsd,
  type OverlayConfig
} from './video/OverlayCompositor';
import { startOutputRtcSender } from './video/outputRtcBridge';
import { VideoFxPipeline, type VideoFxId } from './video/VideoFxPipeline';
import {
  WebGLVideoCompositor,
  type VideoCrossfaderMode,
  type VideoTransitionId
} from './video/WebGLVideoCompositor';

type BrowserTab = 'search' | 'local' | 'suggest' | 'history';

const DOCK_HEIGHT_STORAGE_KEY = 'tubedeck.dockHeight';
const DOCK_MIN_HEIGHT = 120;

const BROWSER_TABS: Array<{ id: BrowserTab; getLabel: (localCount: number, qCount: number) => string }> = [
  { id: 'search', getLabel: () => 'Buscador YouTube' },
  { id: 'local', getLabel: (localCount) => `Biblioteca Local (${localCount})` },
  { id: 'suggest', getLabel: () => 'Sugerencias' },
  { id: 'history', getLabel: () => 'Historial & Crates' }
];

interface CrossfadeAnimationState {
  active: boolean;
  startMs: number;
  durationMs: number;
  fromPos: number;
  toPos: number;
  fromDeck: DeckId;
  toDeck: DeckId;
  fadeType: AutomixFadeType;
  pauseOutgoingOnComplete: boolean;
  pulsoStrategy?: PulsoTransitionStrategy | null;
  pulsoEchoActive?: boolean;
  pulsoSnapshots?: Partial<Record<DeckId, PulsoDeckSnapshot>>;
  pulsoDspReleased?: boolean;
  autoTempoDeck?: DeckId;
  autoTempoStartPitch?: number;
  autoTempoOverridden?: boolean;
  transitionGainMatch?: {
    targetLoudness: number | null;
    samples: number;
    ema: number;
    appliedGain: number;
  };
}

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Time until the on-air track ends, i.e. when the next queued song takes over. */
function NextCountdown(): ReactElement | null {
  const crossfader = useMixerStore((s) => s.crossfader);
  const active: DeckId = crossfader <= 0.5 ? 'A' : 'B';
  const remaining = useDeckStore((s) => {
    const d = s.decks[active];
    return d.track && d.playing && d.durationSec > 0
      ? Math.max(0, Math.round(d.durationSec - d.currentTimeSec))
      : -1;
  });
  if (remaining < 0) return null;
  return (
    <span
      className={`shrink-0 font-mono-tabular text-[11px] ${remaining <= 15 ? 'text-live' : 'text-muted'}`}
      title="Tiempo para que termine la canción al aire"
    >
      en {formatClock(remaining)}
    </span>
  );
}

/** How long a loaded deck may take to receive its first data before it is retried. */
const LOAD_DATA_WAIT_MS = 15_000;
/** A song that does not load is tried this many times (fresh URL each time) before showing the error. */
const LOAD_ATTEMPTS = 3;
const LOAD_RETRY_PAUSE_MS = 1500;
/** Screen 2 "A continuación": shown in a song's last 25 s, gone 4 s before the end, only on songs of 1 min or more. */
const UP_NEXT_LEAD_SEC = 25;
const UP_NEXT_HIDE_SEC = 4;
const UP_NEXT_MIN_SONG_SEC = 60;

type FeedbackTrack = Pick<YouTubeTrack, 'videoId' | 'title' | 'channel' | 'artists'>;

function sendFeedback(track: FeedbackTrack, signal: FeedbackSignal): void {
  void window.tubedeckAPI?.sendTrackFeedback?.({
    track: {
      videoId: track.videoId,
      title: track.title,
      channel: track.channel,
      ...(track.artists ? { artists: track.artists } : {})
    },
    signal
  });
}

/**
 * Implicit signals, like YouTube does: a radio suggestion dropped within 30 s of being
 * audible counts as a skip; any track heard for most of its length counts as completed.
 */
function reportImplicitFeedback(track: YouTubeTrack, audibleSec: number): void {
  const duration = track.durationSec > 0 ? track.durationSec : 210;
  if (audibleSec >= Math.max(60, duration * 0.6)) {
    sendFeedback(track, 'complete');
  } else if (track.recommendReason && audibleSec >= 3 && audibleSec < 30) {
    sendFeedback(track, 'skip');
  }
}

/** What the media cache needs to list a YouTube song when it is played offline. */
function cacheMetaOf(track: YouTubeTrack): { title: string; channel: string; durationSec: number; thumbnailUrl: string } {
  return {
    title: track.title,
    channel: track.channel ?? '',
    durationSec: track.durationSec ?? 0,
    thumbnailUrl: track.thumbnailUrl ?? ''
  };
}

interface ConnectedSimpleBoothViewProps {
  outputOpen: boolean;
  queueCount: number;
  pendingRequestsCount: number;
  activeBarChip: SimpleBarChipId;
  barChipBusy: boolean;
  masterCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  searchContent: ReactNode;
  localContent: ReactNode;
  queueContent: ReactNode;
  requestsContent: ReactNode;
  onTogglePlayDeck: (deck: DeckId) => void;
  onSeekDeck: (deck: DeckId, timeSec: number) => void;
  onNextSong: () => void;
  onMasterGainChange: (level: number) => void;
  onToggleOutputWindow: () => void;
  onRetryDeck: (deck: DeckId) => void;
  onSelectBarChip: (chip: SimpleBarChip) => void;
  onLoadToDeck: (deck: DeckId, track: YouTubeTrack) => void;
  onAddToQueue: (tracks: YouTubeTrack[]) => void;
  onPlayNextInQueue: (track: YouTubeTrack) => void;
  onPlayNow: (tracks: YouTubeTrack[]) => void;
  onNormalizeTempo: (deck: DeckId) => void;
}

function ConnectedSimpleBoothView({
  outputOpen,
  queueCount,
  pendingRequestsCount,
  activeBarChip,
  barChipBusy,
  masterCanvasRef,
  searchContent,
  localContent,
  queueContent,
  requestsContent,
  onTogglePlayDeck,
  onSeekDeck,
  onNextSong,
  onMasterGainChange,
  onToggleOutputWindow,
  onRetryDeck,
  onSelectBarChip,
  onLoadToDeck,
  onAddToQueue,
  onPlayNextInQueue,
  onPlayNow,
  onNormalizeTempo
}: ConnectedSimpleBoothViewProps): ReactElement {
  const crossfader = useMixerStore((s) => s.crossfader);
  const masterGain = useMixerStore((s) => s.masterGain);
  const decks = useDeckStore((s) => s.decks);
  const requests = useSongRequestStore((s) => s.snapshot.requests);
  const tasteProfile = useLibraryStore((s) => s.tasteProfile);
  const recentOnAir = useLibraryStore((s) => s.recentOnAir);
  const [tasteSummary, setTasteSummary] = useState<TasteSummary | null>(null);
  const [tasteSeeds, setTasteSeeds] = useState<TasteSeedTrack[]>([]);

  useEffect(() => {
    let alive = true;
    const api = window.tubedeckAPI;
    void api?.getTasteSummary?.()?.then((res) => {
      if (alive && res?.success) setTasteSummary(res.data);
    });
    void api?.getTasteSeeds?.()?.then((res) => {
      if (alive && res?.success) setTasteSeeds(res.data);
    });
    return () => {
      alive = false;
    };
  }, [tasteProfile?.totalPlays]);

  const dynamicBarChips = useMemo(
    () =>
      buildSimpleBarChips({
        tasteProfile,
        tasteSummary,
        seeds: tasteSeeds,
        recentTracks: recentOnAir
      }),
    [tasteProfile, tasteSummary, tasteSeeds, recentOnAir]
  );

  const onAirDeck: DeckId = crossfader <= 0.5 ? 'A' : 'B';
  const otherDeck: DeckId = onAirDeck === 'A' ? 'B' : 'A';
  const activeDeck: DeckId = decks[onAirDeck].track || !decks[otherDeck].playing ? onAirDeck : otherDeck;
  const standbyDeck: DeckId = activeDeck === 'A' ? 'B' : 'A';
  const active = decks[activeDeck];
  const standby = decks[standbyDeck];

  const standbyErrorTitle = standby.track
    ? cleanTrackTitleForOsd(standby.track.title) || standby.track.title
    : '';
  const visibleError =
    active.error ??
    (standby.error
      ? standbyErrorTitle
        ? `No se pudo poner «${standbyErrorTitle}»: ${standby.error}`
        : standby.error
      : null);
  const retryDeck: DeckId = active.error ? activeDeck : standby.error ? standbyDeck : activeDeck;

  const matchingRequest = active.track
    ? requests.find(
      (r) =>
        (r.state === 'playing' || r.state === 'queued') &&
        r.chosenVideoId === active.track?.videoId
    )
    : undefined;
  const originLabel = !active.track
    ? null
    : matchingRequest
      ? `Pedido · ${tableLabel(matchingRequest.table)}${matchingRequest.guest ? ` · ${matchingRequest.guest}` : ''}`
      : active.track.source === 'local'
        ? 'Archivo del PC'
        : 'YouTube';

  const tempoDeviation = formatTempoDeviation(active.bpm, active.pitchPercent);

  return (
    <SimpleBoothView
      activeTrack={active.track}
      activePlaying={active.playing}
      activeLoading={active.loading}
      activeError={visibleError}
      currentTimeSec={active.currentTimeSec}
      durationSec={active.durationSec}
      originLabel={originLabel}
      activeTempoDeviation={tempoDeviation}
      masterGain={masterGain}
      outputOpen={outputOpen}
      queueCount={queueCount}
      pendingRequestsCount={pendingRequestsCount}
      activeBarChip={activeBarChip}
      barChips={dynamicBarChips}
      barChipBusy={barChipBusy}
      masterCanvasRef={masterCanvasRef}
      pulsoSlot={<PulsoControl compact />}
      searchContent={searchContent}
      localContent={localContent}
      suggestionsContent={
        <SuggestionsTab
          simpleMode
          onLoadToDeck={onLoadToDeck}
          onAddToQueue={onAddToQueue}
          onPlayNextInQueue={onPlayNextInQueue}
          onPlayNow={(track) => onPlayNow([track])}
        />
      }
      queueContent={queueContent}
      requestsContent={requestsContent}
      onTogglePlay={() => onTogglePlayDeck(activeDeck)}
      onSeek={(timeSec) => onSeekDeck(activeDeck, timeSec)}
      onNextSong={onNextSong}
      onMasterGainChange={onMasterGainChange}
      onToggleOutputWindow={onToggleOutputWindow}
      onRetryActive={() => onRetryDeck(retryDeck)}
      onSelectBarChip={onSelectBarChip}
      onNormalizeActiveTempo={() => onNormalizeTempo(activeDeck)}
    />
  );
}

export function App(): ReactElement {
  const [viewMode, setViewMode] = useState<BoothViewMode>(readSavedViewMode);
  const viewModeRef = useRef<BoothViewMode>(viewMode);
  const viewModeRadioRefs = useRef<Record<BoothViewMode, HTMLButtonElement | null>>({
    dj: null,
    simple: null
  });
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);
  const handleViewModeChange = useCallback((next: BoothViewMode) => {
    setViewMode(next);
    persistViewMode(next);
  }, []);
  const [simpleBarChip, setSimpleBarChip] = useState<SimpleBarChipId>('todos');
  const [simpleChipBusy, setSimpleChipBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<BrowserTab>('search');
  // On-air state per deck (re-renders only when the A/B membership changes)
  const decksPlayingKey = useDeckStore(
    (s) => `${s.decks.A.playing ? 'A' : ''}${s.decks.B.playing ? 'B' : ''}`
  );
  const audibleKey = useMixerStore(
    (s) =>
      `${s.channels.A.fader > 0.05 && 1 - s.crossfader > 0.1 ? 'A' : ''}${s.channels.B.fader > 0.05 && s.crossfader > 0.1 ? 'B' : ''
      }`
  );
  /** Explicit browser-dock height in px; null = cabin keeps its natural height. */
  const [dockHeight, setDockHeight] = useState<number | null>(() => {
    try {
      const raw = window.localStorage.getItem(DOCK_HEIGHT_STORAGE_KEY);
      const n = raw ? Number(raw) : NaN;
      return Number.isFinite(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  });
  const dockSectionRef = useRef<HTMLElement | null>(null);
  const upNextRef = useRef<HTMLElement | null>(null);

  const updateDockHeight = useCallback((next: number | null) => {
    const clamped =
      next === null
        ? null
        : Math.round(Math.min(window.innerHeight - 180, Math.max(DOCK_MIN_HEIGHT, next)));
    setDockHeight(clamped);
    try {
      if (clamped === null) window.localStorage.removeItem(DOCK_HEIGHT_STORAGE_KEY);
      else window.localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(clamped));
    } catch {
      // storage unavailable: keep the in-memory height only
    }
  }, []);

  const handleDockResizeStart = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = dockSectionRef.current?.offsetHeight ?? 280;
      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);
      const onMove = (ev: PointerEvent) => updateDockHeight(startHeight + (startY - ev.clientY));
      const onUp = () => {
        target.removeEventListener('pointermove', onMove);
        target.removeEventListener('pointerup', onUp);
        target.removeEventListener('pointercancel', onUp);
      };
      target.addEventListener('pointermove', onMove);
      target.addEventListener('pointerup', onUp);
      target.addEventListener('pointercancel', onUp);
    },
    [updateDockHeight]
  );
  const [guideOpen, setGuideOpen] = useState(false);
  const [tasteSetupOpen, setTasteSetupOpen] = useState(false);
  const [tasteSetupFirstRun, setTasteSetupFirstRun] = useState(false);
  const [framesDrawerOpen, setFramesDrawerOpen] = useState(false);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [crates, setCrates] = useState<Crate[]>([]);
  const [midiDevices, setMidiDevices] = useState<string[]>([]);
  const [midiMappings, setMidiMappings] = useState<MidiMapping[]>([]);
  const [learningControlKey, setLearningControlKey] = useState<string | null>(null);

  const hotkeyManagerRef = useRef(new HotkeyManager());
  const midiEngineRef = useRef(new MidiLearnEngine());
  const activeSessionIdRef = useRef<string | null>(null);
  const onAirMsRef = useRef<Record<DeckId, number>>({ A: 0, B: 0 });
  /** Total audible time of the current track per deck (not reset on pause) — used for skip/complete signals. */
  const audibleMsRef = useRef<Record<DeckId, number>>({ A: 0, B: 0 });
  /** Bumped on every load/eject so a slower, older load can never overwrite a newer one. */
  const loadSeqRef = useRef<Record<DeckId, number>>({ A: 0, B: 0 });
  const lastMomentKeyRef = useRef<string>('');
  const lastLoggedTrackRef = useRef<Record<DeckId, string>>({ A: '', B: '' });

  const dspRef = useRef<AudioDspEngine | null>(null);
  // Echo time and flanger sweep follow each deck's tempo (detected, tapped, halved/doubled).
  useEffect(
    () =>
      useDeckStore.subscribe((st, prev) => {
        for (const d of ['A', 'B'] as const) {
          if (st.decks[d].bpm !== prev.decks[d].bpm) dspRef.current?.setDeckFxTempo(d, st.decks[d].bpm);
        }
      }),
    []
  );
  const routerRef = useRef<AudioOutputRouter | null>(null);
  const decksSyncRef = useRef<Record<DeckId, DualDeckMediaSync> | null>(null);
  const cueCtrlsRef = useRef<Record<DeckId, CueLoopTempoController> | null>(null);
  const chromaRef = useRef<Record<DeckId, ChromaAccumulator>>({
    A: new ChromaAccumulator(),
    B: new ChromaAccumulator()
  });
  const onsetRef = useRef<Record<DeckId, OnsetSample[]>>({ A: [], B: [] });
  const analysisTickRef = useRef<Record<DeckId, number>>({ A: 0, B: 0 });
  /** Playback watchdog: last media time that moved, when, and recovery attempts per track. */
  const stallRef = useRef<Record<DeckId, { lastT: number; lastMoveMs: number; videoId: string; attempts: number }>>({
    A: { lastT: -1, lastMoveMs: 0, videoId: '', attempts: 0 },
    B: { lastT: -1, lastMoveMs: 0, videoId: '', attempts: 0 }
  });
  /** A deck that could not be recovered counts as "ended" so Automix moves on. */
  const stallEndedRef = useRef<Record<DeckId, boolean>>({ A: false, B: false });
  /** Temporarily hides lagging DASH video on Screen 2 while keeping audio intact. */
  const videoHiddenRef = useRef<Record<DeckId, boolean>>({ A: false, B: false });
  const recentLoggedRef = useRef<Record<DeckId, string>>({ A: '', B: '' });
  const recoverStallRef = useRef<(deck: DeckId, atSec: number) => void>(() => { });
  const keyFrameBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const beatMatchRef = useRef<(deck: DeckId) => Promise<void>>(async () => { });
  const bpmEnginesRef = useRef<Record<DeckId, BpmAndWaveformEngine>>({
    A: new BpmAndWaveformEngine(),
    B: new BpmAndWaveformEngine()
  });
  const energySamplesRef = useRef<Record<DeckId, number[]>>({ A: [], B: [] });
  const energySampleTimesRef = useRef<Record<DeckId, number[]>>({ A: [], B: [] });
  const bpmGateRef = useRef<Record<DeckId, { lastTrackTimeSec: number; lastWallMs: number }>>({
    A: { lastTrackTimeSec: -1, lastWallMs: 0 },
    B: { lastTrackTimeSec: -1, lastWallMs: 0 }
  });
  const bpmManualRef = useRef<Record<DeckId, boolean>>({ A: false, B: false });
  const tempoReturnRef = useRef<
    Record<DeckId, { startPitch: number; startMs: number; durationMs: number } | null>
  >({ A: null, B: null });
  const gainReturnRef = useRef<
    Record<DeckId, { startGain: number; startMs: number; durationMs: number } | null>
  >({ A: null, B: null });
  const deckLoudnessRef = useRef<Record<DeckId, { ema: number | null; samples: number }>>({
    A: { ema: null, samples: 0 },
    B: { ema: null, samples: 0 }
  });
  const liveRgbRef = useRef<Record<DeckId, RgbWaveSample[]>>({ A: [], B: [] });
  const autoGainEmaRef = useRef<Record<DeckId, number>>({ A: 0.56, B: 0.56 });
  const brakeTimersRef = useRef<Record<DeckId, number | null>>({ A: null, B: null });
  const queueEngineRef = useRef(new QueueAndAutomixEngine());
  // Guests' song requests (Lantify POS table QR or Proyecta's own QR): approve → queue → PLAYING/PLAYED.
  const [requestBridge] = useState(
    () =>
      new SongRequestBridge({
        api: {
          decide: (id, decision) =>
            window.tubedeckAPI?.decideRequest
              ? window.tubedeckAPI.decideRequest(id, decision)
              : Promise.resolve({ success: false as const, error: 'Sin conexión con el proceso principal' }),
          nowPlaying: (np) => window.tubedeckAPI?.reportNowPlaying?.(np) ?? Promise.resolve(),
          upNext: (next) => window.tubedeckAPI?.reportUpNext?.(next) ?? Promise.resolve(),
          queueOrder: (ids) => window.tubedeckAPI?.reportQueueOrder?.(ids) ?? Promise.resolve(),
          markPendingReason: (id, reason) => window.tubedeckAPI?.markRequestPendingReason?.(id, reason) ?? Promise.resolve()
        },
        queue: {
          enqueue: (track, source, request) => queueEngineRef.current.enqueue(track, source, request),
          requestConflict: (track, nowMs) => queueEngineRef.current.requestConflict(track, nowMs)
        },
        onQueueChanged: () => useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue())
      })
  );
  const [upNextTab, setUpNextTab] = useState<'queue' | 'requests'>('queue');
  const [queueExpanded, setQueueExpanded] = useState(false);
  const requestMode = useSongRequestStore((s) => s.snapshot.mode);
  const remoteLock = useSongRequestStore((s) => Boolean(s.snapshot.desk.remoteLock));
  const cloudConnection = useSongRequestStore((s) => s.snapshot.cloud.connection);
  const hasRequests = useSongRequestStore((s) => s.snapshot.requests.length > 0);
  const pendingRequests = useSongRequestStore((s) => pendingRequestCount(s.snapshot.requests));
  const requestQrPng = useSongRequestStore((s) =>
    s.snapshot.page.qrOnScreen ? (activeQr(s.snapshot)?.png ?? null) : null
  );
  const requestQrLogo = useSongRequestStore((s) => s.snapshot.page.logoDataUrl);
  const requestQrVenue = useSongRequestStore((s) => s.snapshot.page.venueName || s.snapshot.cloud.business?.name || '');
  const showRequestsTab = requestMode !== 'off' || hasRequests;
  /** Mirrors the network banner for the Automix engine (read inside the render loop). */
  const offlineRef = useRef(false);
  const cloudTrackStartedAtRef = useRef<{ videoId: string | null; atMs: number }>({ videoId: null, atMs: 0 });
  const lastCloudQueueSigRef = useRef<string>('');
  /** Deck Automix just mixed into: if it does not start playing, retry and then skip it. */
  const automixTargetRef = useRef<{ deck: DeckId; atMs: number; lastTryMs: number } | null>(null);

  useEffect(() => {
    const api = window.tubedeckAPI;
    if (!api?.requestsSnapshot || !api.onRequestsEvent) return;
    let alive = true;
    const apply = (snapshot: Parameters<typeof requestBridge.sync>[0]): void => {
      useSongRequestStore.getState().setSnapshot(snapshot);
      void requestBridge.sync(snapshot);
    };
    void api.requestsSnapshot().then((res) => {
      if (alive && res.success) apply(res.data);
    });
    const off = api.onRequestsEvent(apply);
    const offFlyers = api.onCloudFlyers?.((items) => {
      if (alive) usePromoStore.getState().setCloudFlyers(items);
    });
    void api.getCloudFlyers?.().then((res) => {
      if (alive && res.success) usePromoStore.getState().setCloudFlyers(res.data);
    });
    return () => {
      alive = false;
      off();
      offFlyers?.();
    };
  }, [requestBridge]);

  // The "pide tu canción" QR card in a corner of Screen 2 (PNG images keep the canvas
  // untainted): the venue's logo, or its name, on top.
  useEffect(() => {
    if (!requestQrPng) {
      overlayCompRef.current.setRequestQr(null);
      return;
    }
    let cancelled = false;
    const load = (src: string): Promise<HTMLImageElement | null> =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });
    void Promise.all([load(requestQrPng), requestQrLogo ? load(requestQrLogo) : Promise.resolve(null)]).then(([qr, logo]) => {
      if (!cancelled && qr) overlayCompRef.current.setRequestQr(qr, 'Pide tu canción', { name: requestQrVenue, logo });
    });
    return () => {
      cancelled = true;
    };
  }, [requestQrPng, requestQrLogo, requestQrVenue]);

  const masterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compositorRef = useRef<WebGLVideoCompositor | null>(null);
  const fxPipelineRef = useRef(new VideoFxPipeline());
  const overlayCompRef = useRef(new OverlayCompositor(1280, 720));
  useEffect(() => bindOverlaySettings(overlayCompRef.current), []);
  useKaraokeBridge();
  // Karaoke cards (lyrics, singers, score, reactions) are drawn by the overlay on Screen 2
  useEffect(() => {
    const layer = getKaraokeController().layer;
    overlayCompRef.current.setExtraLayer((c, n, w, h, s) => layer.draw(c, n, w, h, s));
    return () => overlayCompRef.current.setExtraLayer(null);
  }, []);
  /** The song after the one on air (phone page "Sigue" and the Screen 2 "A continuación" cue). */
  const upNextSongRef = useRef<UpNextInfo | null>(null);
  /** Venue promos (flyer or card) shown on Screen 2 every few minutes. */
  const promoDriverRef = useRef(new PromoDriver());
  useEffect(() => {
    void usePromoStore.getState().load();
    void usePulsoStore.getState().load();
  }, []);
  useMotionSync(() => overlayCompRef.current);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);

  const crossfadeAnimRef = useRef<CrossfadeAnimationState | null>(null);
  const pulsoTrimRef = useRef<Record<DeckId, SilenceTrimState>>({
    A: createSilenceTrimState(),
    B: createSilenceTrimState()
  });
  const videoAutoAnimRef = useRef<{
    active: boolean;
    startMs: number;
    durationMs: number;
    fromSide: 'A' | 'B';
  } | null>(null);

  const masterSinkAudioRef = useRef<HTMLAudioElement | null>(null);
  const cueSinkAudioRef = useRef<HTMLAudioElement | null>(null);
  const cuePreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewContainersRef = useRef<Record<DeckId, HTMLDivElement | null>>({ A: null, B: null });
  const activeDominantDeckRef = useRef<DeckId>('A');

  const setDeckPatch = useDeckStore((s) => s.setDeckPatch);
  // The whole app re-rendered on every crossfade frame and every Automix tick because it
  // subscribed to entire stores. It now listens only to what it shows; fast-changing values
  // (crossfader, video mix, search text, download progress) are read by the components that
  // display them.
  const mixerStore = useMixerStore.getState();
  const settings = useSettingsStore(
    useShallow((s) => {
      const { videoMix: _videoMix, ...rest } = s;
      return rest;
    })
  );
  const libraryStore = useLibraryStore(
    useShallow((s) => ({
      queue: s.queue,
      automixEnabled: s.automixEnabled,
      autoRadioEnabled: s.autoRadioEnabled,
      recentOnAir: s.recentOnAir,
      previewingVideoId: s.previewingVideoId,
      localTracks: s.localTracks,
      setQueue: s.setQueue,
      setAutomixStatusNote: s.setAutomixStatusNote,
      setLocalLibrary: s.setLocalLibrary,
      setPreloadMode: s.setPreloadMode,
      setBatchDownload: s.setBatchDownload,
      setAutomixFadeType: s.setAutomixFadeType,
      setAutomixFadeDurationSec: s.setAutomixFadeDurationSec,
      setAutomixEnabled: s.setAutomixEnabled,
      setAutoRadioEnabled: s.setAutoRadioEnabled
    }))
  );
  const recentOnAir = libraryStore.recentOnAir;
  const deckATrackId = useDeckStore((st) => st.decks.A.track?.videoId ?? null);
  const deckBTrackId = useDeckStore((st) => st.decks.B.track?.videoId ?? null);

  const ensureAudioInitialized = useCallback(async () => {
    if (!dspRef.current) {
      dspRef.current = new AudioDspEngine();
    }
    if (!decksSyncRef.current) {
      decksSyncRef.current = {
        A: new DualDeckMediaSync('A'),
        B: new DualDeckMediaSync('B')
      };
    }

    const dsp = dspRef.current;
    await dsp.init();
    attachKaraokeEngine(dsp);
    getKaraokeController().attachAudio((deck) => {
      const an = dsp.getDeckKeyAnalyser(deck);
      if (!an) return null;
      const db = new Float32Array(an.frequencyBinCount);
      an.getFloatFrequencyData(db);
      return { db, sampleRate: dsp.getSampleRate(), fftSize: an.fftSize };
    });
    const { masterDest, cueDest } = dsp.getOutputDestinations();

    if (masterSinkAudioRef.current && masterSinkAudioRef.current.srcObject !== masterDest.stream) {
      masterSinkAudioRef.current.srcObject = masterDest.stream;
      void Promise.resolve(masterSinkAudioRef.current.play?.()).catch(() => { });
    }
    if (cueSinkAudioRef.current && cueSinkAudioRef.current.srcObject !== cueDest.stream) {
      cueSinkAudioRef.current.srcObject = cueDest.stream;
      void Promise.resolve(cueSinkAudioRef.current.play?.()).catch(() => { });
    }
    if (cuePreviewAudioRef.current) {
      dsp.attachCuePreviewElement(cuePreviewAudioRef.current);
    }

    if (!routerRef.current && masterSinkAudioRef.current && cueSinkAudioRef.current) {
      const router = new AudioOutputRouter(
        dsp,
        masterSinkAudioRef.current,
        cueSinkAudioRef.current
      );
      routerRef.current = router;
      const outputs = await router.enumerateOutputs();
      useSettingsStore.getState().setAudioOutputs(outputs);
      router.startWatchingDevices((info) => {
        const parts: string[] = [];
        if (info.masterFallback) parts.push('Master');
        if (info.cueFallback) parts.push('Audífonos');
        useSettingsStore
          .getState()
          .setAudioNotice(
            `Dispositivo desconectado (${parts.join(' / ')}): revertido a salida predeterminada.`
          );
      });
    }

    if (!cueCtrlsRef.current) {
      const persistMeta = (
        videoId: string,
        hotCues: ReturnType<CueLoopTempoController['getHotCues']>,
        loop: ReturnType<CueLoopTempoController['getLoop']>
      ) => {
        void window.tubedeckAPI?.upsertTrackMeta({ videoId, hotCues, loop });
      };
      cueCtrlsRef.current = {
        A: new CueLoopTempoController('A', decksSyncRef.current.A, persistMeta),
        B: new CueLoopTempoController('B', decksSyncRef.current.B, persistMeta)
      };
    }

    (['A', 'B'] as DeckId[]).forEach((id) => {
      const sync = decksSyncRef.current![id];
      for (const el of sync.getAllMediaElements()) {
        dsp.attachDeckElement(id, el);
      }
      const container = previewContainersRef.current[id];
      const videoEl = sync.getVideoElement();
      if (container && videoEl.parentElement !== container) {
        container.replaceChildren(videoEl);
      }
    });

    return { dsp, decks: decksSyncRef.current, cueCtrls: cueCtrlsRef.current };
  }, []);

  const attachPreviewContainer = useCallback((deck: DeckId, container: HTMLDivElement | null) => {
    previewContainersRef.current[deck] = container;
    const sync = decksSyncRef.current?.[deck];
    if (container && sync) {
      const videoEl = sync.getVideoElement();
      if (videoEl.parentElement !== container) {
        container.replaceChildren(videoEl);
      }
    }
  }, []);

  const stopCuePreview = useCallback(() => {
    const el = cuePreviewAudioRef.current;
    if (el) {
      el.pause();
      el.src = '';
    }
    useLibraryStore.getState().setPreviewState(null, false);
  }, []);

  const handleCuePreview = useCallback(
    async (track: YouTubeTrack) => {
      const curPreview = useLibraryStore.getState().previewingVideoId;
      if (curPreview === track.videoId) {
        stopCuePreview();
        return;
      }

      stopCuePreview();
      useLibraryStore.getState().setPreviewState(track.videoId, true);

      try {
        await ensureAudioInitialized();
        const streamRes =
          track.source === 'local' && track.localFilePath && window.tubedeckAPI.resolveLocalFile
            ? await window.tubedeckAPI.resolveLocalFile(track.localFilePath)
            : await window.tubedeckAPI.resolveStream(track.videoId, cacheMetaOf(track));

        if (useLibraryStore.getState().previewingVideoId !== track.videoId) {
          return;
        }
        if (!streamRes.success) {
          stopCuePreview();
          return;
        }

        const url = streamRes.data.audioUrl ?? streamRes.data.muxedUrl;
        const audioEl = cuePreviewAudioRef.current;
        if (!url || !audioEl) {
          stopCuePreview();
          return;
        }

        audioEl.crossOrigin = 'anonymous';
        audioEl.src = url;
        audioEl.currentTime = 0;
        await audioEl.play();
        useLibraryStore.getState().setPreviewState(track.videoId, false);
      } catch {
        stopCuePreview();
      }
    },
    [ensureAudioInitialized, stopCuePreview]
  );

  const resetActivePulsoTransitionDsp = useCallback(
    (dsp: AudioDspEngine | null | undefined, manual = false) => {
      const anim = crossfadeAnimRef.current;
      if (!anim?.active || !anim.pulsoStrategy) return;
      if (releasePulsoDspOwnership(anim, manual)) {
        restorePulsoDeckSnapshot(dsp, anim.fromDeck, anim.pulsoSnapshots?.[anim.fromDeck]);
        restorePulsoDeckSnapshot(dsp, anim.toDeck, anim.pulsoSnapshots?.[anim.toDeck]);
      }
      if (manual) usePulsoStore.getState().setOperatorNote('Recorte omitido (control manual)');
    },
    []
  );

  useEffect(() => {
    const unsubMixer = useMixerStore.subscribe((state, previous) => {
      const anim = crossfadeAnimRef.current;
      const dsp = dspRef.current;
      if (!anim?.active || !anim.pulsoStrategy || !dsp) return;
      const changed = (['A', 'B'] as const).filter((d) => {
        return hasPulsoManualMixerEdit(previous.channels[d], state.channels[d]);
      });
      if (!changed.length) return;
      resetActivePulsoTransitionDsp(dsp, true);
      for (const d of changed) {
        const a = state.channels[d], b = previous.channels[d];
        for (const band of ['low', 'mid', 'high'] as const) {
          if (a.eq[band] !== b.eq[band]) dsp.setEq(d, band, a.eq[band]);
          if (a.eqKill[band] !== b.eqKill[band]) dsp.setEqKill(d, band, a.eqKill[band]);
        }
        if (a.colorFilter !== b.colorFilter) dsp.setColorFilter(d, a.colorFilter);
      }
    });
    const unsubDeck = useDeckStore.subscribe((state, previous) => {
      const anim = crossfadeAnimRef.current;
      const dsp = dspRef.current;
      if (!anim?.active || !anim.pulsoStrategy || !dsp) return;
      const changed = (['A', 'B'] as const).filter((d) => {
        const a = state.decks[d].audioFx.echo, b = previous.decks[d].audioFx.echo;
        return a.enabled !== b.enabled || a.wet !== b.wet || a.beatDiv !== b.beatDiv;
      });
      if (!changed.length) return;
      resetActivePulsoTransitionDsp(dsp, true);
      for (const d of changed) {
        const deck = state.decks[d], echo = deck.audioFx.echo;
        dsp.setDeckFx(d, 'echo', echo.enabled, echo.wet, deck.bpm, echo.beatDiv);
      }
    });
    usePulsoStore.getState().registerTandaHandlers({
      holdCurrentGenre: () => {
        const tanda = queueEngineRef.current.holdCurrentGenre();
        usePulsoStore.getState().setTandaStatus(tanda);
      },
      forceNextTandaGenre: () => {
        const tanda = queueEngineRef.current.forceNextTandaGenre();
        usePulsoStore.getState().setTandaStatus(tanda);
      }
    });
    const unsubPulso = usePulsoStore.subscribe((state, previous) => {
      if (previous.enabled && !state.enabled) {
        const dsp = dspRef.current;
        resetActivePulsoTransitionDsp(dsp);
        if (dsp) {
          const mixerCh = useMixerStore.getState().channels;
          const decksNow = useDeckStore.getState().decks;
          (['A', 'B'] as const).forEach((d) => {
            const ch = mixerCh[d];
            for (const band of ['low', 'mid', 'high'] as const) {
              dsp.setEq(d, band, ch.eq[band]);
              dsp.setEqKill(d, band, ch.eqKill[band]);
            }
            dsp.setColorFilter(d, ch.colorFilter);
            const echo = decksNow[d].audioFx.echo;
            dsp.setDeckFx(d, 'echo', echo.enabled, echo.wet, decksNow[d].bpm, echo.beatDiv);
          });
        }
      }
    });
    return () => {
      unsubMixer();
      unsubDeck();
      unsubPulso();
      usePulsoStore.getState().registerTandaHandlers({
        holdCurrentGenre: null,
        forceNextTandaGenre: null
      });
    };
  }, [resetActivePulsoTransitionDsp]);

  const planDeckTransition = useCallback((fromDeck: DeckId, toDeck: DeckId) => {
    const decks = useDeckStore.getState().decks;
    const input = (deck: DeckId) => ({
      title: decks[deck].track?.title,
      channel: decks[deck].track?.channel,
      artists: decks[deck].track?.artists,
      bpm: decks[deck].bpm,
      bpmConfidence: decks[deck].bpmConfidence ?? null,
      beatAnchorSec: decks[deck].beatAnchorSec,
      musicalKey: decks[deck].musicalKey
    });
    return planPulsoTransition(input(fromDeck), input(toDeck), {
      transitionMode: usePulsoStore.getState().transitionMode
    });
  }, []);

  const cancelAutoCrossfade = useCallback(() => {
    if (crossfadeAnimRef.current?.active) {
      const { fromDeck, toDeck } = crossfadeAnimRef.current;
      decksSyncRef.current?.[fromDeck].setTemporaryBend(1);
      resetActivePulsoTransitionDsp(dspRef.current);
      gainReturnRef.current[toDeck] = null;
      if (!useMixerStore.getState().autoGainEnabled) {
        dspRef.current?.setDeckAutoGain(toDeck, 1);
        setDeckPatch(toDeck, { autoGainDb: 0 });
      }
      crossfadeAnimRef.current = null;
      useMixerStore.getState().setAutoFadeState(false, null);
    }
  }, [resetActivePulsoTransitionDsp, setDeckPatch]);

  const startUnifiedCrossfade = useCallback(
    async (
      toDeck: DeckId,
      durationSec: number,
      fadeType: AutomixFadeType = 'smart-crossfade',
      pauseOutgoingOnComplete = true
    ) => {
      const fromDeck: DeckId = toDeck === 'A' ? 'B' : 'A';
      cancelAutoCrossfade();
      queueEngineRef.current.clearDeckClaim(fromDeck);
      const syncs = decksSyncRef.current;
      const decksNow = useDeckStore.getState().decks;
      const toTrack = decksNow[toDeck].track;

      if (syncs && toTrack && syncs[toDeck].isPaused()) {
        try {
          // play() can stay pending while a stream buffers: never let it hold the fade back.
          const started = await Promise.race([
            syncs[toDeck].play().then(() => true),
            new Promise<boolean>((r) => setTimeout(() => r(false), 4000))
          ]);
          if (started) setDeckPatch(toDeck, { playing: true });
        } catch {
          // ignore if stream is still buffering; the Automix watchdog retries play
        }
      }

      const curPos = useMixerStore.getState().crossfader;
      const toPos = toDeck === 'B' ? 1 : 0;
      let durMs = fadeType === 'cut' ? 120 : Math.max(250, durationSec * 1000);
      let pulsoStrategy: PulsoTransitionStrategy | null = null;

      if (usePulsoStore.getState().enabled) {
        const plan = planDeckTransition(fromDeck, toDeck);
        pulsoStrategy = plan.strategy;
        durMs = Math.max(250, plan.durationSec * 1000);
        usePulsoStore.getState().setLastTransitionLabel(plan.label);
        usePulsoStore.getState().setOperatorNote(plan.operatorNote ?? null);
      }

      gainReturnRef.current[toDeck] = null;
      if (!useMixerStore.getState().autoGainEnabled) {
        dspRef.current?.setDeckAutoGain(toDeck, 1);
        setDeckPatch(toDeck, { autoGainDb: 0 });
      }

      useMixerStore.getState().setAutoFadeState(true, toDeck);
      crossfadeAnimRef.current = {
        active: true,
        startMs: performance.now(),
        durationMs: durMs,
        fromPos: curPos,
        toPos,
        fromDeck,
        toDeck,
        fadeType,
        pauseOutgoingOnComplete,
        pulsoStrategy,
        pulsoEchoActive: false,
        transitionGainMatch: {
          targetLoudness: deckLoudnessRef.current[fromDeck].ema,
          samples: 0,
          ema: deckLoudnessRef.current[toDeck].ema ?? 0,
          appliedGain: 1
        },
        pulsoSnapshots: pulsoStrategy ? Object.fromEntries(([fromDeck, toDeck] as DeckId[]).map((d) => [d,
          capturePulsoDeckSnapshot({
            eq: useMixerStore.getState().channels[d].eq,
            colorFilter: useMixerStore.getState().channels[d].colorFilter,
            echo: decksNow[d].audioFx.echo,
            bpm: decksNow[d].bpm
          })
        ])) : undefined
      };
    },
    [cancelAutoCrossfade, setDeckPatch, planDeckTransition]
  );

  // Initialize displays, yt-dlp, updater, local library, taste profile, batch download progress, MIDI, WebGL & WebRTC
  useEffect(() => {
    const api = window.tubedeckAPI;
    let unsubDisplays = () => { };
    let unsubClosed = () => { };
    let unsubUpdater = () => { };
    let unsubBatch = () => { };
    let rtcHandle: ReturnType<typeof startOutputRtcSender> | null = null;

    if (api) {
      void api.startSession().then((res) => {
        if (res.success) {
          activeSessionIdRef.current = res.data.id;
          setActiveSessionId(res.data.id);
        }
      });
      void Promise.all([
        api.getTasteSeeds?.(),
        api.getSetting?.<boolean>('tasteSetupDismissed', false)
      ]).then(([seedsRes, dismissedRes]) => {
        const hasSeeds = seedsRes?.success && seedsRes.data.length > 0;
        const dismissed = dismissedRes?.success && dismissedRes.data === true;
        if (!hasSeeds && !dismissed) {
          setTasteSetupFirstRun(true);
          setTasteSetupOpen(true);
        }
      });
      void api.listCrates().then((res) => {
        if (res.success) setCrates(res.data);
      });
      void api.getSetting?.<string>('automixSourceMode', 'youtube').then((res) => {
        const mode = res?.success ? res.data : 'youtube';
        if (mode === 'local' || mode === 'youtube' || mode === 'autopilot') {
          useLibraryStore.setState({ automixSourceMode: mode });
        }
      });
      void api.getSetting?.<boolean>('avoidSlowYouTube', false).then((res) => {
        if (res?.success && typeof res.data === 'boolean') {
          useSettingsStore.setState({ avoidSlowYouTube: res.data });
        }
      });
      const refreshCached = (): void => {
        void api.getCachedTracks?.().then((res) => {
          if (res?.success) useLibraryStore.getState().setCachedTracks(res.data);
        });
      };
      refreshCached();
      api.onMediaCacheChanged?.(refreshCached);
      // Frames, logo, marquee and OSD survive restarts (the webcam always starts off).
      void api.getSetting?.<Partial<OverlayConfig> | null>(OVERLAY_SETTING_KEY, null).then((res) => {
        if (!res?.success || !res.data) return;
        const restored = mergeOverlayConfig(res.data);
        useSettingsStore.getState().setOverlayConfig(restored);
        overlayCompRef.current.updateConfig(restored);
      });
      void api.listMidiMappings().then((res) => {
        if (res.success) {
          setMidiMappings(res.data);
          midiEngineRef.current.loadMappings(res.data);
        }
      });
      void api.listDisplays().then((res) => {
        if (res.success) {
          useSettingsStore.getState().setDisplays(res.data);
          const ext = res.data.find((d) => !d.isPrimary) ?? res.data[0] ?? null;
          useSettingsStore.getState().setSelectedDisplayId(ext ? ext.id : null);
        }
      });
      void api.getYtDlpStatus().then((res) => {
        if (res.success) useSettingsStore.getState().setYtDlpStatus(res.data);
      });
      void api.getUpdateStatus().then((res) => {
        if (res.success && res.data) useSettingsStore.getState().setUpdaterStatus(res.data);
      });
      void api.listLocalLibrary?.().then((res) => {
        if (res.success) {
          useLibraryStore.getState().setLocalLibrary(res.data.folders, res.data.tracks);
        }
      });
      void api.getHistoryTasteProfile?.().then((res) => {
        if (res.success) {
          useLibraryStore.getState().setTasteProfile(res.data);
        }
      });

      unsubDisplays = api.onDisplaysChanged((list) => {
        useSettingsStore.getState().setDisplays(list);
      });
      unsubClosed = api.onOutputClosed(() => {
        useSettingsStore.getState().setOutputOpen(false);
      });
      unsubUpdater = api.onUpdateStatus((status) => {
        useSettingsStore.getState().setUpdaterStatus(status);
      });
      unsubBatch =
        api.onBatchDownloadProgress?.((prog) => {
          useLibraryStore.getState().setBatchDownload(prog);
          if (prog.status === 'done') {
            void api.listLocalLibrary?.().then((res) => {
              if (res.success) {
                useLibraryStore.getState().setLocalLibrary(res.data.folders, res.data.tracks);
              }
            });
          }
        }) ?? (() => { });
    }

    if (masterCanvasRef.current && !compositorRef.current) {
      const comp = new WebGLVideoCompositor(masterCanvasRef.current);
      comp.setResolution(1920, 1080);
      comp.init();
      compositorRef.current = comp;

      if (api && typeof RTCPeerConnection !== 'undefined') {
        rtcHandle = startOutputRtcSender(
          () => compositorRef.current?.captureOutputStream(60) ?? null,
          (sig) => api.sendSignalToOutput(sig),
          (cb) => api.onSignalFromOutput(cb)
        );
      }
    }

    return () => {
      unsubDisplays();
      unsubClosed();
      unsubUpdater();
      unsubBatch();
      rtcHandle?.dispose();
      compositorRef.current?.dispose();
      compositorRef.current = null;
    };
  }, []);

  const handleDeckTrackFeedback = useCallback((deck: DeckId, signal: 'like' | 'dislike') => {
    const track = useDeckStore.getState().decks[deck].track;
    if (!track) return;
    sendFeedback(track, signal);
    if (signal === 'dislike') queueEngineRef.current.invalidateRadioPool();
    useLibraryStore
      .getState()
      .setAutomixStatusNote(
        signal === 'like'
          ? `Anotado: te gusta "${track.title}".`
          : `Anotado: no te gusta "${track.title}". La radio evitará canciones así.`
      );
  }, []);

  const loadTrackOntoDeck = useCallback(
    async (deck: DeckId, track: YouTubeTrack) => {
      const outgoing = useDeckStore.getState().decks[deck].track;
      const audibleSec = audibleMsRef.current[deck] / 1000;
      audibleMsRef.current[deck] = 0;
      if (outgoing && outgoing.source !== 'local' && outgoing.videoId !== track.videoId) {
        reportImplicitFeedback(outgoing, audibleSec);
      }
      const seq = (loadSeqRef.current[deck] += 1);
      stallEndedRef.current[deck] = false;
      videoHiddenRef.current[deck] = false;
      const isStale = (): boolean => loadSeqRef.current[deck] !== seq;
      const loadStartedMs = Date.now();
      let degradedThisLoad = false;
      liveRgbRef.current[deck] = [];
      autoGainEmaRef.current[deck] = 0.56;
      bpmGateRef.current[deck] = { lastTrackTimeSec: -1, lastWallMs: 0 };
      bpmManualRef.current[deck] = false;
      tempoReturnRef.current[deck] = null;
      gainReturnRef.current[deck] = null;
      deckLoudnessRef.current[deck] = { ema: null, samples: 0 };

      setDeckPatch(deck, {
        track,
        loading: true,
        error: null,
        playing: false,
        currentTimeSec: 0,
        hotCues: [],
        loop: null,
        bpm: null,
        bpmConfidence: null,
        waveformPeaks: null,
        mainCueSec: 0,
        autoGainDb: 0,
        pitchPercent: 0,
        synced: false,
        bufferRatio: 0,
        customOsdTitle: null,
        keyShiftSemitones: 0,
        musicalKey: null,
        beatAnchorSec: null
      });

      const { dsp, decks, cueCtrls } = await ensureAudioInitialized();
      if (isStale()) throw new DeckLoadSupersededError(deck);
      dsp.setDeckAutoGain(deck, 1);
      dsp.setKeyShift(deck, 0);
      cueCtrls[deck].setPitchPercent(0, useDeckStore.getState().decks[deck].keyLock);
      void setDeckPitch(deck, 0);
      // Sync channel EQ/filter/echo back to mixer/deck store so an interrupted transition cannot leave stuck cuts.
      const deckMixer = useMixerStore.getState().channels[deck];
      for (const band of ['low', 'mid', 'high'] as const) {
        dsp.setEq(deck, band, deckMixer.eq[band]);
        dsp.setEqKill(deck, band, deckMixer.eqKill[band]);
      }
      dsp.setColorFilter(deck, deckMixer.colorFilter);
      const deckEcho = useDeckStore.getState().decks[deck].audioFx.echo;
      dsp.setDeckFx(deck, 'echo', deckEcho.enabled, deckEcho.wet, null, deckEcho.beatDiv);

      const isLocal = track.source === 'local' && Boolean(track.localFilePath) && Boolean(window.tubedeckAPI.resolveLocalFile);
      const resolve = () =>
        isLocal ? window.tubedeckAPI.resolveLocalFile(track.localFilePath!) : window.tubedeckAPI.resolveStream(track.videoId, cacheMetaOf(track));

      const [firstRes, metaRes] = await Promise.all([resolve(), window.tubedeckAPI.getTrackMeta(track.videoId)]);
      if (isStale()) throw new DeckLoadSupersededError(deck);

      const preferredQuality = useSettingsStore.getState().videoQuality;
      const loadEndpoints = (endpoints: Extract<typeof firstRes, { success: true }>['data']) =>
        decks[deck].load({
          ...endpoints,
          preferredQuality,
          mediaKind: track.mediaKind ?? endpoints.mediaKind ?? 'video',
          onQualityDowngraded: (tier, reason) => {
            const st = useSettingsStore.getState();
            st.setActiveDeckQuality(deck, tier);
            st.setQualityNotice(`Deck ${deck}: ${reason}`);
          },
          onMuxedFallback: (reason) => {
            degradedThisLoad = true;
            const st = useSettingsStore.getState();
            st.setActiveDeckQuality(deck, null);
            st.setQualityNotice(`Deck ${deck}: ${reason}`);
            st.setSlowNetworkDetected(true);
            st.addSyncDegradation({
              videoId: track.videoId,
              title: track.title,
              reason: 'muxed-fallback',
              detail: `Deck ${deck}: ${reason}`
            });
          },
          onSyncDegraded: (kind, detail) => {
            const st = useSettingsStore.getState();
            st.setSlowNetworkDetected(true);
            st.addSyncDegradation({
              videoId: track.videoId,
              title: track.title,
              reason: kind === 'hide-video' ? 'video-hidden' : 'slow-network',
              detail: `Deck ${deck}: ${detail}`
            });
          }
        });

      // A song that does not load is retried on its own (fresh URL each time, short pauses)
      // before the DJ sees an error: YouTube links expire and the first try sometimes gets
      // no data and stays at 00:00.
      let res = firstRes;
      let ready = false;
      let lastError = 'La canción no respondió a tiempo.';
      for (let attempt = 1; attempt <= LOAD_ATTEMPTS; attempt += 1) {
        if (attempt > 1) {
          if (!isLocal) {
            degradedThisLoad = true;
            const st = useSettingsStore.getState();
            st.setSlowNetworkDetected(true);
            st.addSyncDegradation({
              videoId: track.videoId,
              title: track.title,
              reason: 'slow-network',
              detail: `Deck ${deck}: reintento ${attempt}/${LOAD_ATTEMPTS} por respuesta lenta`
            });
          }
          useSettingsStore.getState().setQualityNotice(`Deck ${deck}: reintentando la canción (${attempt}/${LOAD_ATTEMPTS})`);
          await new Promise((r) => window.setTimeout(r, LOAD_RETRY_PAUSE_MS * (attempt - 1)));
          if (isStale()) throw new DeckLoadSupersededError(deck);
          if (!isLocal) await window.tubedeckAPI.invalidateStream(track.videoId);
          res = await resolve();
          if (isStale()) throw new DeckLoadSupersededError(deck);
        }
        if (!res.success) {
          lastError = res.error;
          if (isLocal) break; // a missing local file will not appear by retrying
          continue;
        }
        try {
          await loadEndpoints(res.data);
        } catch (err) {
          if (isStale()) throw new DeckLoadSupersededError(deck);
          lastError = err instanceof Error ? err.message : String(err);
          continue;
        }
        if (isStale()) throw new DeckLoadSupersededError(deck);
        ready = await decks[deck].waitUntilReady(LOAD_DATA_WAIT_MS);
        if (isStale()) throw new DeckLoadSupersededError(deck);
        if (ready) break;
        if (isLocal) break;
      }
      if (!ready) {
        const message = `${lastError} Se intentó ${isLocal ? 'abrir' : `${LOAD_ATTEMPTS} veces`}: carga otra canción o toca Reintentar.`;
        setDeckPatch(deck, { loading: false, error: message });
        // Without a DJ in the booth, the register hears about it (Lantify POS)
        if (!useSongRequestStore.getState().snapshot.desk.djPresent) {
          void window.tubedeckAPI.sendRequestAlert?.({ kind: 'load_failed', text: `«${track.title.slice(0, 80)}» no cargó en el deck ${deck}.` });
        }
        throw new Error(message);
      }
      if (useSettingsStore.getState().qualityNotice?.includes('reintentando')) useSettingsStore.getState().setQualityNotice(null);
      if (
        !isLocal &&
        !degradedThisLoad &&
        Date.now() - loadStartedMs < 3500 &&
        decks[deck].getMode() === 'dash-split' &&
        !videoHiddenRef.current.A &&
        !videoHiddenRef.current.B
      ) {
        useSettingsStore.getState().setSlowNetworkDetected(false);
      }
      if (isStale()) throw new DeckLoadSupersededError(deck);
      queueEngineRef.current.recordPlayed(track.videoId, track.title);
      useLibraryStore.getState().markTrackPlayed(track.videoId);

      useSettingsStore.getState().setActiveDeckQuality(deck, decks[deck].getActiveQuality());

      const savedMeta = metaRes.success ? metaRes.data : null;
      const cues = savedMeta?.hotCues ?? [];
      const loop = savedMeta?.loop ?? null;
      const trackDuration = decks[deck].getDuration() || track.durationSec;
      cueCtrls[deck].loadTrackState(track.videoId, cues, loop);
      cueCtrls[deck].setTrackGrid(
        savedMeta?.bpm ?? null,
        savedMeta?.beatOffsetSec ?? null,
        trackDuration
      );
      energySamplesRef.current[deck] = [];
      energySampleTimesRef.current[deck] = [];
      onsetRef.current[deck] = [];
      chromaRef.current[deck].reset();

      const st = useDeckStore.getState().decks[deck];
      decks[deck].setPlaybackRate(1 + st.pitchPercent / 100, st.keyLock);

      const savedCueIn = savedMeta?.cueInSec ?? null;
      const pulsoConfig = usePulsoStore.getState();
      const trimState = createSilenceTrimState(savedCueIn, pulsoConfig.maxCueInSec);
      let startSec = 0;
      if (
        pulsoConfig.enabled && pulsoConfig.smartCueInEnabled &&
        savedCueIn &&
        savedCueIn > 0 &&
        !isSilenceTrimInhibited({
          title: track.title,
          channel: track.channel,
          isManualDeck: queueEngineRef.current.isManualDeck(deck),
          hotCues: cues,
          eq: useMixerStore.getState().channels[deck].eq,
          eqKill: useMixerStore.getState().channels[deck].eqKill,
          colorFilter: useMixerStore.getState().channels[deck].colorFilter,
          mainCueSec: cueCtrls[deck].getMainCueSec()
        })
      ) {
        const jumpSec = Math.min(pulsoConfig.maxCueInSec, savedCueIn);
        await decks[deck].seek(jumpSec);
        trimState.appliedSavedCue = true;
        trimState.cueInDone = true;
        startSec = decks[deck].getCurrentTime();
      }
      pulsoTrimRef.current[deck] = trimState;

      setDeckPatch(deck, {
        loading: false,
        durationSec: decks[deck].getDuration() || track.durationSec,
        currentTimeSec: startSec,
        bufferRatio: decks[deck].getBufferedRatio(),
        hotCues: cues,
        loop,
        bpm: savedMeta?.bpm ?? null,
        bpmConfidence: null,
        waveformPeaks: savedMeta?.waveformPeaks ?? null,
        musicalKey: savedMeta?.musicalKey ?? null,
        beatAnchorSec: savedMeta?.beatOffsetSec ?? null,
        mainCueSec: cueCtrls[deck].getMainCueSec()
      });
    },
    [ensureAudioInitialized, setDeckPatch]
  );

  // Songs waiting in the queue start resolving in the background, in queue order, so loading
  // one onto a deck finds its URL ready (the main process runs at most two at a time).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = '';
    const warm = () => {
      const slow = useSettingsStore.getState().slowNetworkDetected;
      const ids = useLibraryStore
        .getState()
        .queue.filter((q) => q.status === 'pending' && q.track.source !== 'local')
        .slice(0, slow ? 3 : 6)
        .map((q) => q.track.videoId);
      const key = ids.join(',');
      if (key === last) return;
      last = key;
      window.tubedeckAPI?.warmStreams?.(ids, 'replace');
    };
    warm();
    const unsub = useLibraryStore.subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(warm, 250);
    });
    let prevSlow = useSettingsStore.getState().slowNetworkDetected;
    const unsubSlow = useSettingsStore.subscribe((st) => {
      if (st.slowNetworkDetected && !prevSlow) {
        const ids = useLibraryStore
          .getState()
          .queue.filter((q) => q.status === 'pending' && q.track.source !== 'local')
          .slice(0, 3)
          .map((q) => q.track.videoId);
        if (ids.length > 0) {
          window.tubedeckAPI?.warmStreams?.(ids, 'front');
        }
      }
      prevSlow = st.slowNetworkDetected;
    });
    return () => {
      unsub();
      unsubSlow();
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Main 60fps engine: Audio+Video fade, anti-freeze watchdog, waveforms, buffer health, Automix, WebGL master & Audio Visualizer
  useEffect(() => {
    let rafId = 0;
    let lastUiUpdate = 0;
    let lastEnergySample = 0;
    let lastWaveSample = 0;
    let lastAutomixTick = 0;
    let lastUpNextCheck = 0;

    const tick = (now: number) => {
      const syncs = decksSyncRef.current;
      const cueCtrls = cueCtrlsRef.current;
      const dsp = dspRef.current;
      const stSettings = useSettingsStore.getState();
      const stMixer = useMixerStore.getState();
      const stDecks = useDeckStore.getState().decks;

      let effectiveVideoMix =
        stSettings.videoMode === 'linked' ? stMixer.crossfader : stSettings.videoMix;

      const cAnim = crossfadeAnimRef.current;
      if (cAnim?.active) {
        const rawP = Math.min(1, (now - cAnim.startMs) / cAnim.durationMs);
        let eased = rawP;
        if (cAnim.pulsoStrategy) {
          const curve = evaluatePulsoTransitionCurve(cAnim.pulsoStrategy, rawP);
          eased = curve.crossfader;
          if (dsp && !cAnim.pulsoDspReleased) {
            if (cAnim.pulsoStrategy === 'eq-swap') {
              dsp.setEq(cAnim.fromDeck, 'low', curve.outLowDb);
              dsp.setEq(cAnim.toDeck, 'low', curve.inLowDb);
            } else if (cAnim.pulsoStrategy === 'reg-bass-swap') {
              dsp.setEq(cAnim.fromDeck, 'low', curve.outLowDb);
              dsp.setEq(cAnim.toDeck, 'low', curve.inLowDb);
              dsp.setColorFilter(cAnim.fromDeck, curve.outFilter);
            } else if (cAnim.pulsoStrategy === 'filter-sweep') {
              dsp.setColorFilter(cAnim.fromDeck, curve.outFilter);
            } else if (cAnim.pulsoStrategy === 'echo-cut') {
              const wantEcho = curve.outEchoWet > 0;
              cAnim.pulsoEchoActive = wantEcho;
              dsp.setDeckFx(cAnim.fromDeck, 'echo', wantEcho, curve.outEchoWet,
                stDecks[cAnim.fromDeck].bpm, '3/4');
            }
          }
        } else if (cAnim.fadeType === 'smart-crossfade') {
          eased = rawP * rawP * (3 - 2 * rawP);
        } else if (cAnim.fadeType === 'cut') {
          eased = rawP >= 0.99 ? 1 : 0;
        } else if (cAnim.fadeType === 'backspin') {
          eased = rawP * rawP * (3 - 2 * rawP);
          syncs?.[cAnim.fromDeck].setTemporaryBend(Math.max(0.5, 1 - rawP * 0.5));
        }

        const pos = Math.min(
          1,
          Math.max(0, cAnim.fromPos + (cAnim.toPos - cAnim.fromPos) * eased)
        );
        dsp?.setCrossfader(pos, stMixer.crossfaderCurve);
        if (Math.abs(pos - stMixer.crossfader) > 0.004 || rawP >= 1) {
          useMixerStore.getState().setCrossfader(pos);
        }
        if (stSettings.videoMode === 'linked') {
          effectiveVideoMix = pos;
        } else {
          effectiveVideoMix = pos;
          useSettingsStore.getState().setVideoMix(pos);
        }

        if (dsp && !stMixer.autoGainEnabled && cAnim.transitionGainMatch?.targetLoudness) {
          const gm = cAnim.transitionGainMatch;
          const vuIn = dsp.readVuLevel(cAnim.toDeck);
          if (vuIn > 0.04) {
            gm.ema = gm.samples === 0 ? vuIn : gm.ema * 0.85 + vuIn * 0.15;
            gm.samples += 1;
            if (gm.samples >= 4) {
              const targetGain = computeTransitionGainMatch(gm.targetLoudness, gm.ema);
              gm.appliedGain = targetGain;
              dsp.setDeckAutoGain(cAnim.toDeck, targetGain);
              const db = Number((20 * Math.log10(targetGain)).toFixed(1));
              const prevDb = stDecks[cAnim.toDeck].autoGainDb;
              if (Math.abs(db - prevDb) >= 0.3) {
                setDeckPatch(cAnim.toDeck, { autoGainDb: db });
              }
            }
          }
        }

        if (rawP >= 1) {
          syncs?.[cAnim.fromDeck].setTemporaryBend(1);
          resetActivePulsoTransitionDsp(dsp);
          if (!stMixer.autoGainEnabled) {
            const applied = cAnim.transitionGainMatch?.appliedGain ?? 1;
            if (Math.abs(applied - 1) >= 0.005) {
              gainReturnRef.current[cAnim.toDeck] = {
                startGain: applied,
                startMs: now,
                durationMs: 3000
              };
            } else {
              dsp?.setDeckAutoGain(cAnim.toDeck, 1);
              if (stDecks[cAnim.toDeck].autoGainDb !== 0) {
                setDeckPatch(cAnim.toDeck, { autoGainDb: 0 });
              }
            }
          }
          if (
            cAnim.autoTempoDeck &&
            !cAnim.autoTempoOverridden &&
            Math.abs(useDeckStore.getState().decks[cAnim.autoTempoDeck].pitchPercent) >= 0.05
          ) {
            tempoReturnRef.current[cAnim.autoTempoDeck] = {
              startPitch: useDeckStore.getState().decks[cAnim.autoTempoDeck].pitchPercent,
              startMs: now,
              durationMs: 4000
            };
          }
          if (cAnim.pauseOutgoingOnComplete && syncs) {
            syncs[cAnim.fromDeck].pause();
            setDeckPatch(cAnim.fromDeck, { playing: false });
          }
          queueEngineRef.current.clearDeckClaim(cAnim.fromDeck);
          queueEngineRef.current.clearDeckClaim(cAnim.toDeck);
          crossfadeAnimRef.current = null;
          useMixerStore.getState().setAutoFadeState(false, null);
        }
      } else if (videoAutoAnimRef.current?.active && compositorRef.current) {
        const vAnim = videoAutoAnimRef.current;
        const progress = Math.min(1, (now - vAnim.startMs) / vAnim.durationMs);
        effectiveVideoMix = compositorRef.current.stepAutoTransition(progress, vAnim.fromSide);
        useSettingsStore.getState().setVideoMix(effectiveVideoMix);
        if (progress >= 1) {
          videoAutoAnimRef.current.active = false;
        }
      }

      const nextDom: DeckId = effectiveVideoMix < 0.5 ? 'A' : 'B';
      if (nextDom !== activeDominantDeckRef.current) {
        activeDominantDeckRef.current = nextDom;
        const domDeckState = stDecks[nextDom];
        if (domDeckState.track) {
          overlayCompRef.current.triggerTrackOsd(
            domDeckState.customOsdTitle ?? domDeckState.track.title,
            domDeckState.track.channel,
            now,
            Boolean(domDeckState.customOsdTitle)
          );
        }
      }

      if (syncs) {
        (['A', 'B'] as DeckId[]).forEach((id) => {
          const s = syncs[id];
          if (!s.isPaused()) {
            s.syncDrift(now);
            const health = s.checkVideoHealth(now);
            if (health === 'hide-video' && !videoHiddenRef.current[id]) {
              videoHiddenRef.current[id] = true;
              const st = useSettingsStore.getState();
              st.setQualityNotice(`Deck ${id}: Video pausado por red lenta (audio estable)`);
              st.setSlowNetworkDetected(true);
            }
            void cueCtrls?.[id].checkLoopBoundary(s.getCurrentTime());
          } else if (s.isEnded()) {
            s.checkVideoHealth(now); // stops a picture that would otherwise keep running alone
          }
        });

        if (dsp && now - lastWaveSample >= 45) {
          lastWaveSample = now;
          (['A', 'B'] as DeckId[]).forEach((id) => {
            if (!syncs[id].isPaused()) {
              const bands = dsp.readDeckFrequencyBands(id);
              const arr = liveRgbRef.current[id];
              arr.push(bands);
              if (arr.length > 140) arr.shift();

              if (stMixer.autoGainEnabled) {
                const vu = dsp.readVuLevel(id);
                if (vu > 0.03) {
                  const ema = autoGainEmaRef.current[id] * 0.97 + vu * 0.03;
                  autoGainEmaRef.current[id] = ema;
                  const targetGain = Math.min(1.25, Math.max(0.82, 0.56 / Math.max(0.24, ema)));
                  dsp.setDeckAutoGain(id, targetGain);
                  const db = Number((20 * Math.log10(targetGain)).toFixed(1));
                  const prevDb = useDeckStore.getState().decks[id].autoGainDb;
                  if (Math.abs(db - prevDb) >= 0.4) {
                    setDeckPatch(id, { autoGainDb: db });
                  }
                }
              }
            }
          });
        }

        if (dsp && now - lastEnergySample >= 40) {
          lastEnergySample = now;
          (['A', 'B'] as DeckId[]).forEach((id) => {
            const gRet = gainReturnRef.current[id];
            if (gRet) {
              if (stMixer.autoGainEnabled) {
                gainReturnRef.current[id] = null;
              } else {
                const stepped = stepGainReturn(gRet.startGain, now - gRet.startMs, gRet.durationMs);
                dsp.setDeckAutoGain(id, stepped.gain);
                const db = stepped.done ? 0 : Number((20 * Math.log10(stepped.gain)).toFixed(1));
                const prevDb = useDeckStore.getState().decks[id].autoGainDb;
                if (stepped.done || Math.abs(db - prevDb) >= 0.2) {
                  setDeckPatch(id, { autoGainDb: db });
                }
                if (stepped.done) gainReturnRef.current[id] = null;
              }
            }
            if (!syncs[id].isPaused()) {
              const ret = tempoReturnRef.current[id];
              if (ret) {
                const stepped = stepTempoReturnPitch(ret.startPitch, now - ret.startMs, ret.durationMs);
                const deckCur = useDeckStore.getState().decks[id];
                cueCtrls?.[id].setPitchPercent(stepped.pitchPercent, deckCur.keyLock);
                if (deckCur.pitchPercent !== stepped.pitchPercent || deckCur.synced) {
                  setDeckPatch(id, { pitchPercent: stepped.pitchPercent, synced: false });
                }
                if (stepped.done) tempoReturnRef.current[id] = null;
              }

              if (!cAnim?.active) {
                const soloVu = dsp.readVuLevel(id);
                if (soloVu > 0.04) {
                  const dl = deckLoudnessRef.current[id];
                  dl.ema = dl.ema === null ? soloVu : dl.ema * 0.96 + soloVu * 0.04;
                  dl.samples += 1;
                }
              }

              const trackTimeSec = syncs[id].getCurrentTime();
              const analyser = dsp.getDeckAnalyser(id);
              const bands = fxPipelineRef.current.extractAudioBands(analyser);
              const gate = evaluateBpmSampleGate(bpmGateRef.current[id], trackTimeSec, now);
              const hist = energySamplesRef.current[id];
              const timeHist = energySampleTimesRef.current[id];
              if (gate.accept) {
                if (gate.reset) {
                  hist.length = 0;
                  timeHist.length = 0;
                }
                hist.push(bands.low * 0.65 + bands.mid * 0.35);
                timeHist.push(trackTimeSec);
                bpmGateRef.current[id] = { lastTrackTimeSec: trackTimeSec, lastWallMs: now };
              }
              const deckNow = useDeckStore.getState().decks[id];
              const vidNow = deckNow.track?.videoId;
              if (deckNow.beatAnchorSec === null && gate.accept) {
                const onsets = onsetRef.current[id];
                onsets.push({ trackTimeSec, lowEnergy: bands.low });
                if (onsets.length > 600) onsets.shift();
                if (deckNow.bpm && onsets.length >= 250 && analysisTickRef.current[id] % 50 === 0) {
                  const anchor = estimateBeatAnchor(onsets, deckNow.bpm);
                  if (anchor !== null) {
                    setDeckPatch(id, { beatAnchorSec: anchor });
                    cueCtrls?.[id].setTrackGrid(deckNow.bpm, anchor, syncs[id].getDuration());
                    if (vidNow) void window.tubedeckAPI?.upsertTrackMeta({ videoId: vidNow, beatOffsetSec: anchor });
                  }
                }
              }
              analysisTickRef.current[id] += 1;
              if (deckNow.musicalKey === null && analysisTickRef.current[id] % 6 === 0) {
                const keyAnalyser = dsp.getDeckKeyAnalyser(id);
                if (keyAnalyser) {
                  if (!keyFrameBufRef.current || keyFrameBufRef.current.length !== keyAnalyser.frequencyBinCount) {
                    keyFrameBufRef.current = new Float32Array(new ArrayBuffer(keyAnalyser.frequencyBinCount * 4));
                  }
                  keyAnalyser.getFloatFrequencyData(keyFrameBufRef.current);
                  const acc = chromaRef.current[id];
                  acc.addFrame(keyFrameBufRef.current, dsp.getSampleRate());
                  if (acc.frames >= 80 && acc.frames % 20 === 0) {
                    const est = acc.estimate();
                    if (est && est.confidence >= 0.04) {
                      setDeckPatch(id, { musicalKey: est.camelot });
                      if (vidNow) void window.tubedeckAPI?.upsertTrackMeta({ videoId: vidNow, musicalKey: est.camelot });
                    }
                  }
                }
              }
              if (hist.length > 250) hist.shift();
              if (timeHist.length > 250) timeHist.shift();
              const shouldReestimateBpm =
                !bpmManualRef.current[id] &&
                gate.accept &&
                hist.length >= 150 &&
                ((hist.length === 150 && useDeckStore.getState().decks[id].bpmConfidence == null) ||
                  analysisTickRef.current[id] % 600 === 0);
              if (shouldReestimateBpm) {
                const spanTrackSec =
                  timeHist.length >= 2 ? timeHist[timeHist.length - 1] - timeHist[0] : 0;
                const dtSec =
                  timeHist.length >= 2 && spanTrackSec > 1
                    ? Math.max(0.025, Math.min(0.12, spanTrackSec / (timeHist.length - 1)))
                    : 0.045;
                const detected = bpmEnginesRef.current[id].estimateBpmFromEnergyHistory(hist, dtSec);
                if (detected && detected.confidence >= 0.25) {
                  const deckLatest = useDeckStore.getState().decks[id];
                  const prevConf = deckLatest.bpmConfidence ?? 0;
                  const nextConf =
                    deckLatest.bpm != null
                      ? bpmConfidenceForEstimate(deckLatest.bpm, detected)
                      : detected.confidence;
                  if (deckLatest.bpm == null || nextConf > prevConf + 0.05) {
                    const bpm = deckLatest.bpm ?? detected.bpm;
                    setDeckPatch(id, {
                      bpm,
                      bpmConfidence: deckLatest.bpm != null ? nextConf : detected.confidence
                    });
                    cueCtrls?.[id].setTrackGrid(bpm, deckLatest.beatAnchorSec, syncs[id].getDuration());
                    const vid = deckLatest.track?.videoId;
                    if (vid) void window.tubedeckAPI?.upsertTrackMeta({ videoId: vid, bpm });
                  }
                }
              }
            }
          });
        }

        // Watchdog: a deck that says it is playing but whose clock has not moved for 7 s is stuck
        // (expired stream URL, upstream cut). Recover once in place; if it sticks again, give up.
        (['A', 'B'] as DeckId[]).forEach((id) => {
          const st = stDecks[id];
          const w = stallRef.current[id];
          const vid = st.track?.videoId ?? '';
          if (w.videoId !== vid) {
            stallRef.current[id] = { lastT: -1, lastMoveMs: now, videoId: vid, attempts: 0 };
            return;
          }
          if (!st.track || st.loading || st.error || syncs[id].isPaused() || syncs[id].isEnded()) {
            w.lastMoveMs = now;
            return;
          }
          const t = syncs[id].getCurrentTime();
          if (Math.abs(t - w.lastT) > 0.02) {
            w.lastT = t;
            w.lastMoveMs = now;
          } else if (now - w.lastMoveMs > 7000) {
            w.lastMoveMs = now;
            const dur = syncs[id].getDuration() || st.durationSec;
            if (dur > 0 && dur - t < 5) {
              // Stuck in the last seconds: the song is over. Reloading would replay it.
              stallEndedRef.current[id] = true;
              syncs[id].pause();
              return;
            }
            w.attempts += 1;
            recoverStallRef.current(id, t);
          }
        });

        if (now - lastUiUpdate >= 100) {
          const dtMs = lastUiUpdate === 0 ? 100 : now - lastUiUpdate;
          lastUiUpdate = now;
          (['A', 'B'] as DeckId[]).forEach((id) => {
            const s = syncs[id];
            const currentTimeSec = s.getCurrentTime();
            const durationSec = s.getDuration();
            // A deck whose stream failed is never "playing", whatever the media element reports.
            const playing = !s.isPaused() && !useDeckStore.getState().decks[id].error;
            const bufferRatio = s.getBufferedRatio();
            const prev = useDeckStore.getState().decks[id];
            if (
              Math.abs(prev.currentTimeSec - currentTimeSec) > 0.08 ||
              Math.abs(prev.durationSec - durationSec) > 0.2 ||
              Math.abs(prev.bufferRatio - bufferRatio) > 0.03 ||
              prev.playing !== playing
            ) {
              setDeckPatch(id, { currentTimeSec, durationSec, playing, bufferRatio });
            }

            const chFader = stMixer.channels[id].fader;
            const crossGain = id === 'A' ? 1 - stMixer.crossfader : stMixer.crossfader;
            if (playing && chFader > 0.05 && crossGain > 0.1 && prev.track) {
              onAirMsRef.current[id] += dtMs;
              audibleMsRef.current[id] += dtMs;
              const playKey = `${activeSessionIdRef.current}:${prev.track.videoId}`;
              if (onAirMsRef.current[id] >= 10_000 && recentLoggedRef.current[id] !== prev.track.videoId) {
                recentLoggedRef.current[id] = prev.track.videoId;
                useLibraryStore.getState().pushRecentOnAir(prev.track);
              }
              if (
                onAirMsRef.current[id] >= 10_000 &&
                lastLoggedTrackRef.current[id] !== playKey &&
                activeSessionIdRef.current
              ) {
                lastLoggedTrackRef.current[id] = playKey;
                useLibraryStore.getState().markTrackPlayed(prev.track.videoId);
                void window.tubedeckAPI
                  ?.logTrackPlay({
                    sessionId: activeSessionIdRef.current,
                    deck: id,
                    videoId: prev.track.videoId,
                    title: prev.track.title,
                    channel: prev.track.channel,
                    durationSec: prev.track.durationSec,
                    playedAt: Date.now(),
                    endedAt: null,
                    bpm: prev.bpm,
                    transitionUsed: stSettings.transition
                  })
                  .then(() => {
                    void window.tubedeckAPI?.getHistoryTasteProfile?.().then((res) => {
                      if (res.success) {
                        useLibraryStore.getState().setTasteProfile(res.data);
                      }
                    });
                  });
              }
            } else if (!playing) {
              onAirMsRef.current[id] = 0;
            }
          });

          // Song requests: the loudest audible deck is "on air" (now-playing, PLAYING / PLAYED).
          let loudest: YouTubeTrack | null = null;
          let loudestDeck: DeckId | null = null;
          let loudestGain = 0;
          const gains: Record<DeckId, number> = { A: 0, B: 0 };
          for (const id of ['A', 'B'] as DeckId[]) {
            const d = useDeckStore.getState().decks[id];
            const gain = stMixer.channels[id].fader * (id === 'A' ? 1 - stMixer.crossfader : stMixer.crossfader);
            gains[id] = d.track && d.playing && gain > 0.1 ? gain : 0;
            if (gains[id] > loudestGain) {
              loudestGain = gains[id];
              loudest = d.track;
              loudestDeck = id;
            }
          }
          const requestStarted = requestBridge.observeOnAir(loudest, Date.now());
          {
            const karaokeCtl = getKaraokeController();
            const prevKDeck = karaokeCtl.getOnAirDeck();
            let kDeck = loudestDeck;
            if (
              prevKDeck &&
              kDeck &&
              prevKDeck !== kDeck &&
              gains[prevKDeck] > 0.1 &&
              gains[kDeck] <= gains[prevKDeck] + 0.08
            ) {
              kDeck = prevKDeck;
            }
            const kd = kDeck ? useDeckStore.getState().decks[kDeck] : null;
            const kTrack = kd?.track ?? null;
            const dspWithLatency = dsp as (AudioDspEngine & { getOutputLatencyMs?: () => number }) | null;
            let outputLatencyMs = dspWithLatency?.getOutputLatencyMs?.() ?? 0;
            let baseLatencyMs = 0;
            if (outputLatencyMs === 0 && dsp) {
              try {
                const actx = dsp.getOutputDestinations().context;
                if (Number.isFinite(actx.outputLatency)) outputLatencyMs = Math.max(0, actx.outputLatency * 1000);
                if (Number.isFinite(actx.baseLatency)) baseLatencyMs = Math.max(0, actx.baseLatency * 1000);
              } catch {
                // DSP not initialized yet
              }
            }
            const pitchLatencyMs =
              kd && kd.keyShiftSemitones !== 0 ? Math.round((1024 / (dsp?.getSampleRate() || 48000)) * 1000) : 0;
            const directTimeSec = kDeck ? syncs[kDeck].getCurrentTime() : 0;
            karaokeCtl.tick(
              now,
              kTrack && kDeck && kd
                ? {
                  videoId: kTrack.videoId,
                  title: kTrack.title,
                  artist: kTrack.artists?.[0] ?? kTrack.channel,
                  deck: kDeck,
                  timeSec: Number.isFinite(directTimeSec) && directTimeSec >= 0 ? directTimeSec : kd.currentTimeSec,
                  durationSec: kd.durationSec,
                  outputLatencyMs,
                  baseLatencyMs,
                  pitchLatencyMs
                }
                : null
            );
          }
          // What follows: re-read twice a second (queue edits, a new song on air, a hand-loaded deck)
          if (now - lastUpNextCheck >= 500) {
            lastUpNextCheck = now;
            const idleDeck: DeckId | null = loudestDeck ? (loudestDeck === 'A' ? 'B' : 'A') : null;
            const idle = idleDeck ? useDeckStore.getState().decks[idleDeck] : null;
            const manualIdle =
              idleDeck && idle?.track && !idle.playing && queueEngineRef.current.isManualDeck(idleDeck) ? idle.track : null;
            const next = pickUpNext(
              queueEngineRef.current.getQueue(),
              loudest?.videoId ?? requestBridge.getOnAirId(),
              manualIdle
            );
            upNextSongRef.current = next;
            requestBridge.observeUpNext(next);
            requestBridge.observeQueueOrder(queueRequestOrder(queueEngineRef.current.getQueue()));
            const nowMs = Date.now();
            const qVersion = queueEngineRef.current.getQueueVersion();
            const activeDeckForCloud: DeckId =
              loudestDeck ?? (stMixer.crossfader <= 0.5 ? 'A' : 'B');
            const cloudDeck = stDecks[activeDeckForCloud];
            const activeTrackForCloud = cloudDeck.track;
            if (activeTrackForCloud?.videoId !== cloudTrackStartedAtRef.current.videoId) {
              cloudTrackStartedAtRef.current = {
                videoId: activeTrackForCloud?.videoId ?? null,
                atMs: nowMs
              };
            }
            const cloudPaused = activeTrackForCloud ? !cloudDeck.playing : true;
            const cloudVol = Math.max(0, Math.min(100, Math.round(stMixer.masterGain * 100)));
            const cloudSig = `${qVersion}|${cloudPaused ? 1 : 0}|${cloudVol}|${activeTrackForCloud?.videoId ?? ''}`;
            if (cloudSig !== lastCloudQueueSigRef.current) {
              lastCloudQueueSigRef.current = cloudSig;
              void window.tubedeckAPI?.reportCloudQueueState?.(
                buildCloudQueueSnapshot({
                  version: qVersion,
                  nowMs,
                  paused: cloudPaused,
                  masterGain: stMixer.masterGain,
                  activeTrack: activeTrackForCloud,
                  currentTimeSec: syncs[activeDeckForCloud]?.getCurrentTime() ?? cloudDeck.currentTimeSec,
                  trackStartedAtMs: cloudTrackStartedAtRef.current.atMs,
                  queue: queueEngineRef.current.getQueue()
                })
              );
            }
          }
          if (requestStarted && useSongRequestStore.getState().snapshot.prefs.overlayEnabled) {
            // The guest's name first; the table only when they did not give a name
            const t = requestStarted.table;
            const table = /^\d+$/.test(t) ? `Mesa ${t}` : t;
            const guest = requestStarted.guest.trim();
            const who = guest || (table ? (/^\d+$/.test(t) ? `la mesa ${t}` : table) : 'el público');
            overlayCompRef.current.triggerRequestBanner(who, now, 10_000, guest ? table : '');
          }
        }

        if (now - lastAutomixTick >= 250) {
          lastAutomixTick = now;
          const isTransitioning = Boolean(crossfadeAnimRef.current?.active);
          const activeDeck: DeckId = isTransitioning
            ? crossfadeAnimRef.current!.toDeck
            : stMixer.crossfader <= 0.5
              ? 'A'
              : 'B';
          const otherDeck: DeckId = activeDeck === 'A' ? 'B' : 'A';
          const deckState = useDeckStore.getState().decks[activeDeck];
          const otherState = useDeckStore.getState().decks[otherDeck];
          // A deck whose stream died mid-song counts as ended so Automix moves on instead of waiting.
          const isEnded =
            syncs[activeDeck].isEnded() ||
            stallEndedRef.current[activeDeck] ||
            Boolean(deckState.error && !deckState.loading && deckState.currentTimeSec > 0);
          const remainingSec = isEnded
            ? 0
            : Math.max(0, deckState.durationSec - deckState.currentTimeSec);
          const lib = useLibraryStore.getState();

          // Screen 2: "A continuación" in the last UP_NEXT_LEAD_SEC of a song (not during a mix)
          const upNext = upNextSongRef.current;
          const showUpNext =
            Boolean(upNext) &&
            stSettings.overlayConfig.osd.enabled &&
            deckState.playing &&
            !isTransitioning &&
            deckState.durationSec >= UP_NEXT_MIN_SONG_SEC &&
            remainingSec <= UP_NEXT_LEAD_SEC &&
            remainingSec > UP_NEXT_HIDE_SEC;
          overlayCompRef.current.setUpNextCue(showUpNext ? upNext : null, now);
          const promoSt = usePromoStore.getState();
          promoDriverRef.current.update(
            overlayCompRef.current,
            now,
            promoSt.config,
            {
              remainingSec: deckState.playing && deckState.durationSec > 0 ? remainingSec : null,
              transitioning: isTransitioning
            },
            new Date(),
            promoSt.cloudFlyers
          );

          const target = automixTargetRef.current;
          if (target && !isTransitioning) {
            if (target.deck !== activeDeck || deckState.playing || isEnded) {
              automixTargetRef.current = null;
            } else if (!deckState.loading && now - target.atMs > 25_000) {
              automixTargetRef.current = null;
              stallEndedRef.current[activeDeck] = true;
              lib.setAutomixStatusNote(`Deck ${activeDeck} no arrancó: pasando a la siguiente.`);
              if (!useSongRequestStore.getState().snapshot.desk.djPresent && deckState.track) {
                void window.tubedeckAPI.sendRequestAlert?.({
                  kind: 'skipped',
                  text: `«${deckState.track.title.slice(0, 80)}» no arrancó: Proyecta pasó a la siguiente.`
                });
              }
            } else if (!deckState.loading && now - target.lastTryMs > 2500) {
              target.lastTryMs = now;
              void syncs[activeDeck]
                .play()
                .then(() => setDeckPatch(activeDeck, { playing: true }))
                .catch(() => { });
            }
          }

          // Guest requests play on their own even with Automix off (Ajustes → Pedidos).
          const requestsOnly =
            !lib.automixEnabled &&
            useSongRequestStore.getState().snapshot.prefs.autoPlay &&
            queueEngineRef.current.nextIsRequest();
          const pulsoSt = usePulsoStore.getState();
          let forceOutro = false;
          if (!pulsoSt.enabled || !pulsoSt.smartOutroEnabled) {
            resetSmartOutro(pulsoTrimRef.current.A);
            resetSmartOutro(pulsoTrimRef.current.B);
            queueEngineRef.current.clearPendingOutro();
          }
          if (
            shouldRunPulsoSilenceTrim({
              pulsoEnabled: pulsoSt.enabled,
              requestsOnly,
              hasTrack: Boolean(deckState.track),
              isPlaying: deckState.playing,
              isTransitioning,
              hasDsp: Boolean(dsp)
            }) &&
            dsp &&
            deckState.track
          ) {
            const vu = dsp.readVuLevel(activeDeck);
            const chMixer = stMixer.channels[activeDeck];
            const inhibited = isSilenceTrimInhibited({
              title: deckState.track.title,
              channel: deckState.track.channel,
              isManualDeck: queueEngineRef.current.isManualDeck(activeDeck),
              hotCues: deckState.hotCues,
              mainCueSec: deckState.mainCueSec,
              eq: chMixer.eq,
              eqKill: chMixer.eqKill,
              colorFilter: chMixer.colorFilter
            });
            const trimSt = pulsoTrimRef.current[activeDeck];
            const cueInRes = stepSmartCueIn(trimSt, {
              timeSec: deckState.currentTimeSec,
              vu,
              inhibited,
              enabled: pulsoSt.smartCueInEnabled,
              maxCueInSec: pulsoSt.maxCueInSec
            });
            if (cueInRes.seekToSec !== null) {
              void syncs[activeDeck].seek(cueInRes.seekToSec);
            }
            if (cueInRes.persistCueInSec !== null) {
              void window.tubedeckAPI?.upsertTrackMeta({
                videoId: deckState.track.videoId,
                cueInSec: cueInRes.persistCueInSec
              });
            }
            const outroRes = stepSmartOutro(trimSt, {
              remainingSec,
              elapsedSec: deckState.currentTimeSec,
              durationSec: deckState.durationSec,
              vu,
              nowMs: Date.now(),
              inhibited,
              enabled: pulsoSt.smartOutroEnabled,
              timeSec: deckState.currentTimeSec
            });
            forceOutro = outroRes.shouldExitEarly;
          }
          if ((lib.automixEnabled || pulsoSt.enabled || requestsOnly) && deckState.track && deckState.durationSec > 0) {
            void queueEngineRef.current
              .tick(
                {
                  activeDeck,
                  activeVideoId: deckState.track.videoId,
                  otherDeckVideoId: otherState.track?.videoId ?? null,
                  elapsedSec: deckState.currentTimeSec,
                  remainingSec,
                  isActivePlaying: deckState.playing,
                  isActiveEnded: isEnded,
                  isTransitioning,
                  activeTitle: deckState.track.title,
                  activeChannel: deckState.track.channel,
                  activeBpm: deckState.bpm,
                  activeMusicalKey: deckState.musicalKey,
                  forceOutro
                },
                {
                  enabled: true,
                  preloadLeadSec: 30,
                  preloadMode: lib.preloadMode,
                  crossfadeDurationSec: lib.automixFadeDurationSec,
                  outroTriggerSec: Math.min(lib.automixFadeDurationSec, 12),
                  autoRadioEnabled: requestsOnly ? false : lib.autoRadioEnabled,
                  fadeType: lib.automixFadeType,
                  sourceMode: useSettingsStore.getState().avoidSlowYouTube ? 'local' : lib.automixSourceMode,
                  onlyRequests: requestsOnly,
                  pulsoEnabled: pulsoSt.enabled,
                  energyProfile: pulsoSt.energyProfile,
                  tandaSize: pulsoSt.tandaSize,
                  scheduleSlots: pulsoSt.scheduleSlots,
                  plannedTransitionSec: pulsoSt.enabled ? planDeckTransition(activeDeck, otherDeck).durationSec : undefined
                },
                {
                  planTransitionSec: (from, to) => planDeckTransition(from, to).durationSec,
                  onTransitionStarted: (from) => clearOutroPending(pulsoTrimRef.current[from]),
                  loadDeck: async (targetDeck, track) => {
                    if (usePulsoStore.getState().enabled) usePulsoStore.getState().setOperatorNote('Preparando siguiente');
                    try {
                      await loadTrackOntoDeck(targetDeck, track);
                    } finally {
                      const p = usePulsoStore.getState();
                      if (p.operatorNote === 'Preparando siguiente') p.setOperatorNote(null);
                    }
                    useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
                  },
                  startTransition: async (_fromDeck, toDeck, durationSec, fadeType) => {
                    await startUnifiedCrossfade(toDeck, durationSec, fadeType, true);
                    const t0 = performance.now();
                    automixTargetRef.current = { deck: toDeck, atMs: t0, lastTryMs: t0 };
                    if (fadeType !== 'cut' && fadeType !== 'backspin') {
                      void beatMatchRef.current(toDeck);
                    }
                    useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
                  },
                  onTrackSkipped: (item, reason) => {
                    useLibraryStore
                      .getState()
                      .setAutomixStatusNote(`Saltado "${item.track.title}": ${reason}`);
                    useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
                  },
                  fetchSuggestedTracks: async (seedVideoId, excludeIds) => {
                    const decksNow = useDeckStore.getState().decks;
                    const seedTitle = [decksNow.A.track, decksNow.B.track].find(
                      (t) => t?.videoId === seedVideoId
                    )?.title;
                    const res = await (window.tubedeckAPI?.getRecommendedTracks
                      ? window.tubedeckAPI.getRecommendedTracks(seedVideoId, excludeIds, seedTitle)
                      : window.tubedeckAPI?.getRelatedTracks(seedVideoId, excludeIds));
                    return res?.success ? res.data : [];
                  },
                  getAutomixInsights: async () => {
                    const res = await window.tubedeckAPI?.getAutomixInsights?.();
                    return res?.success ? res.data : null;
                  },
                  isOffline: () => offlineRef.current,
                  getFallbackTracks: () => {
                    const l = useLibraryStore.getState();
                    return [...l.localTracks, ...l.cachedTracks];
                  },
                  canPlayOffline: (t) =>
                    useLibraryStore.getState().cachedTracks.some((c) => c.videoId === t.videoId),
                  onFallbackQueued: (track, reason) => {
                    const why =
                      reason === 'offline'
                        ? 'Sin internet'
                        : reason === 'empty'
                          ? 'Cola vacía'
                          : reason === 'failed'
                            ? 'Falló la canción'
                            : reason === 'local-mode'
                              ? 'Modo local'
                              : 'Autopilot';
                    useLibraryStore
                      .getState()
                      .setAutomixStatusNote(`${why}: sigue "${track.title}" (${track.source === 'local' ? 'local' : 'guardada'})`);
                    useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
                  },
                  onRadioEmpty: () => {
                    useLibraryStore
                      .getState()
                      .setAutomixStatusNote(
                        'La radio no encontró canciones nuevas: probando con otras canciones de la sesión…'
                      );
                  },
                  onRadioQueued: (track) => {
                    useLibraryStore
                      .getState()
                      .setAutomixStatusNote(`Radio YT sugirió "${track.title}"`);
                    useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
                  },
                  searchGenreTracks: async (genre, excludeIds) => {
                    if (genre === 'otros') return [];
                    const query = pickGenreSearchQuery(genre);
                    const res = await window.tubedeckAPI?.searchYouTube?.(query);
                    if (!res?.success) return [];
                    const excluded = new Set(excludeIds);
                    return res.data.items.filter((t) => !excluded.has(t.videoId) && passesQuality(t));
                  }
                }
              )
              .then(() => {
                useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
                const p = usePulsoStore.getState();
                const status = queueEngineRef.current.getPulsoStatus();
                p.setTandaStatus(p.enabled ? status.tanda : null);
                p.setActiveScheduleLabel(p.enabled ? status.activeScheduleSlot?.label ?? null : null);
                const moment = p.enabled ? buildGuestMomentFromSlot(status.activeScheduleSlot) : null;
                const momentKey = moment ? JSON.stringify(moment) : '';
                if (momentKey !== lastMomentKeyRef.current) {
                  lastMomentKeyRef.current = momentKey;
                  void window.tubedeckAPI?.setRequestsMoment?.(moment);
                }
              });
          } else if (pulsoSt.tandaStatus || pulsoSt.activeScheduleLabel || lastMomentKeyRef.current !== '') {
            pulsoSt.setTandaStatus(null);
            pulsoSt.setActiveScheduleLabel(null);
            if (lastMomentKeyRef.current !== '') {
              lastMomentKeyRef.current = '';
              void window.tubedeckAPI?.setRequestsMoment?.(null);
            }
          }
        }
      }

      if (compositorRef.current) {
        const domDeck: DeckId = effectiveVideoMix < 0.5 ? 'A' : 'B';
        const domSt = stDecks[domDeck];
        const domBpm = domSt.bpm ?? 120;
        const bands = fxPipelineRef.current.extractAudioBands(dsp?.getMasterAnalyser() ?? null);
        const hideA = videoHiddenRef.current.A;
        const hideB = videoHiddenRef.current.B;
        const domVideoEl = (domDeck === 'A' ? hideA : hideB) ? null : (syncs?.[domDeck].getVideoElement() ?? null);
        const isAudioOnlyActive = Boolean(
          domSt.track &&
          (domSt.track.mediaKind === 'audio' ||
            (domSt.playing && (!domVideoEl || domVideoEl.videoWidth === 0)))
        );

        const audioVis =
          isAudioOnlyActive && domSt.track
            ? {
              active: true,
              bands,
              spectrum: dsp?.readMasterSpectrum() ?? null,
              accentColor: domDeck === 'A' ? '#22E1F0' : '#FF4FA8',
              title: domSt.customOsdTitle ?? domSt.track.title,
              channel: domSt.track.channel
            }
            : null;

        overlayCompRef.current.setMotionInput(bands.low, !stDecks.A.track && !stDecks.B.track);
        publishBass(bands.low);
        const ovCanvas = overlayCompRef.current.getCanvas();
        const ovCtx = ovCanvas.getContext('2d');
        if (ovCtx) {
          overlayCompRef.current.render(ovCtx, now, webcamVideoRef.current, audioVis);
        }

        const rawUniforms = fxPipelineRef.current.getFxUniforms(
          stSettings.masterFx,
          bands,
          now / 1000,
          domBpm
        );
        const fxScale = Math.max(0.1, Math.min(1, stSettings.videoFxIntensity ?? 0.7));
        const scaledUniforms = {
          ...rawUniforms,
          u_fxBlur: (rawUniforms.u_fxBlur ?? 0) * fxScale,
          u_fxHue: (rawUniforms.u_fxHue ?? 0) * fxScale,
          u_fxBw: (rawUniforms.u_fxBw ?? 0) * fxScale,
          u_fxPixelate: (rawUniforms.u_fxPixelate ?? 0) * fxScale,
          u_fxAudioShader: (rawUniforms.u_fxAudioShader ?? 0) * fxScale
        };

        compositorRef.current.renderFrame({
          mix: effectiveVideoMix,
          transition: stSettings.transition,
          videoA: hideA ? null : (syncs?.A.getVideoElement() ?? null),
          videoB: hideB ? null : (syncs?.B.getVideoElement() ?? null),
          overlayCanvas: ovCanvas,
          videoRect: overlayCompRef.current.getVideoInsetRect(),
          timeSec: now / 1000,
          audioBands: bands,
          fxUniforms: scaledUniforms
        });
      }

    };

    // rAF stops completely while the window is minimized or covered, which used to freeze
    // crossfades and Automix (music stopped with songs still queued). A timer keeps the same
    // loop running whenever frames stop arriving; the main process disables background
    // throttling so this timer keeps its pace.
    let lastFrameMs = 0;
    const frame = (now: number) => {
      lastFrameMs = performance.now();
      tick(now);
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);
    const backgroundTimer = window.setInterval(() => {
      const t = performance.now();
      if (t - lastFrameMs > 200) tick(t);
    }, 40);
    return () => {
      window.clearInterval(backgroundTimer);
      cancelAnimationFrame(rafId);
      routerRef.current?.dispose();
      decksSyncRef.current?.A.dispose();
      decksSyncRef.current?.B.dispose();
      void dspRef.current?.dispose();
    };
  }, [loadTrackOntoDeck, resetActivePulsoTransitionDsp, setDeckPatch, startUnifiedCrossfade, planDeckTransition]);

  const handleLoadToDeck = async (deck: DeckId, track: YouTubeTrack) => {
    try {
      queueEngineRef.current.claimDeckForManualLoad(deck, track);
      libraryStore.setQueue(queueEngineRef.current.getQueue());
      await loadTrackOntoDeck(deck, track);
      if (deck === (useMixerStore.getState().crossfader <= 0.5 ? 'A' : 'B')) {
        overlayCompRef.current.triggerTrackOsd(track.title, track.channel, performance.now());
      }
    } catch {
      // error already stored in deck state
    }
  };

  recoverStallRef.current = (deck: DeckId, atSec: number) => {
    const st = useDeckStore.getState().decks[deck];
    const track = st.track;
    if (!track) return;
    const attempts = stallRef.current[deck].attempts;
    if (attempts > 2) return; // already gave up on this track
    const clock = `${Math.floor(atSec / 60)}:${String(Math.floor(atSec % 60)).padStart(2, '0')}`;
    const lib = useLibraryStore.getState();
    if (attempts <= 1) {
      lib.setAutomixStatusNote(`Deck ${deck} se trabó en ${clock}: recargando el video…`);
      void (async () => {
        try {
          if (track.source !== 'local') await window.tubedeckAPI?.invalidateStream(track.videoId);
          await loadTrackOntoDeck(deck, track);
          const syncs = decksSyncRef.current;
          if (!syncs) return;
          await syncs[deck].seek(atSec);
          await syncs[deck].play();
          setDeckPatch(deck, { playing: true, currentTimeSec: atSec });
          lib.setAutomixStatusNote(`Deck ${deck} recuperado en ${clock}.`);
        } catch {
          // a failed reload shows the deck error; the next stall check gives up
          stallEndedRef.current[deck] = true;
        }
      })();
      return;
    }
    stallEndedRef.current[deck] = true;
    if (lib.automixEnabled) {
      lib.setAutomixStatusNote(`"${track.title}" se volvió a trabar: pasando a la siguiente.`);
    } else {
      void decksSyncRef.current?.[deck].pause();
      setDeckPatch(deck, {
        playing: false,
        error: 'La reproducción se trabó dos veces. Reintenta o carga otra canción.'
      });
    }
  };

  const handleEjectDeck = (deck: DeckId) => {
    const st = useDeckStore.getState().decks[deck];
    if (!st.track && !st.loading) return;
    const outgoing = st.track;
    const audibleSec = audibleMsRef.current[deck] / 1000;
    audibleMsRef.current[deck] = 0;
    if (outgoing && outgoing.source !== 'local') reportImplicitFeedback(outgoing, audibleSec);
    loadSeqRef.current[deck] += 1; // cancels any load still in flight on this deck
    decksSyncRef.current?.[deck].unload();
    bpmGateRef.current[deck] = { lastTrackTimeSec: -1, lastWallMs: 0 };
    bpmManualRef.current[deck] = false;
    tempoReturnRef.current[deck] = null;
    gainReturnRef.current[deck] = null;
    deckLoudnessRef.current[deck] = { ema: null, samples: 0 };
    if (!useMixerStore.getState().autoGainEnabled) {
      dspRef.current?.setDeckAutoGain(deck, 1);
    }
    liveRgbRef.current[deck] = [];
    queueEngineRef.current.releaseDeck(deck);
    if (outgoing) queueEngineRef.current.dismissSong(outgoing);
    libraryStore.setQueue(queueEngineRef.current.getQueue());
    setDeckPatch(deck, {
      track: null,
      loading: false,
      error: null,
      playing: false,
      currentTimeSec: 0,
      durationSec: 0,
      hotCues: [],
      loop: null,
      bpm: null,
      bpmConfidence: null,
      waveformPeaks: null,
      mainCueSec: 0,
      autoGainDb: 0,
      synced: false,
      bufferRatio: 0,
      customOsdTitle: null,
      keyShiftSemitones: 0,
      musicalKey: null,
      beatAnchorSec: null
    });
    void setDeckPitch(deck, 0);
    if (outgoing) {
      libraryStore.setAutomixStatusNote(`Deck ${deck} vacío: "${outgoing.title}" no volverá a sugerirse en esta sesión.`);
    }
  };

  const promoteQueueItemToNext = useCallback(
    (queueId: string): void => {
      const decksNow = useDeckStore.getState().decks;
      const activeDeck: DeckId = useMixerStore.getState().crossfader <= 0.5 ? 'A' : 'B';
      const inactiveDeck: DeckId = activeDeck === 'A' ? 'B' : 'A';
      const canEvictInactive = !decksNow[inactiveDeck].playing && !crossfadeAnimRef.current;
      const { evictedDeck } = queueEngineRef.current.promoteToNext(
        queueId,
        canEvictInactive ? inactiveDeck : undefined
      );
      if (evictedDeck && !decksNow[evictedDeck].playing && !crossfadeAnimRef.current) {
        loadSeqRef.current[evictedDeck] += 1;
        setDeckPatch(evictedDeck, {
          track: null,
          playing: false,
          loading: false,
          error: null,
          currentTimeSec: 0,
          durationSec: 0
        });
      }
      libraryStore.setQueue(queueEngineRef.current.getQueue());
    },
    [libraryStore, setDeckPatch]
  );

  const handlePlayNextInQueue = (track: YouTubeTrack) => {
    const item = queueEngineRef.current.enqueue(track);
    promoteQueueItemToNext(item.queueId);
    libraryStore.setAutomixStatusNote(`"${track.title}" movido a Siguiente.`);
  };

  const handleTogglePlay = useCallback(
    async (deck: DeckId) => {
      const { decks, cueCtrls } = await ensureAudioInitialized();
      const sync = decks[deck];
      if (sync.isPaused()) {
        cueCtrls[deck].cancelCuePreview();
        await sync.play();
        setDeckPatch(deck, { playing: true });
      } else {
        sync.pause();
        setDeckPatch(deck, { playing: false });
      }
    },
    [ensureAudioInitialized, setDeckPatch]
  );

  const handleSeek = useCallback(
    async (deck: DeckId, timeSec: number) => {
      const sync = decksSyncRef.current?.[deck];
      if (!sync) return;
      resetSmartOutro(pulsoTrimRef.current[deck]);
      queueEngineRef.current.clearPendingOutro();
      await sync.seek(timeSec);
      setDeckPatch(deck, { currentTimeSec: timeSec });
    },
    [setDeckPatch]
  );

  const handlePitchChange = useCallback(
    async (deck: DeckId, pitchPercent: number, keyLock: boolean) => {
      tempoReturnRef.current[deck] = null;
      if (crossfadeAnimRef.current?.autoTempoDeck === deck) {
        crossfadeAnimRef.current.autoTempoOverridden = true;
      }
      const { cueCtrls } = await ensureAudioInitialized();
      cueCtrls[deck].setPitchPercent(pitchPercent, keyLock);
      setDeckPatch(deck, { pitchPercent, keyLock, synced: false });
    },
    [ensureAudioInitialized, setDeckPatch]
  );

  const handleNormalizeTempo = useCallback(
    async (deck: DeckId) => {
      tempoReturnRef.current[deck] = null;
      if (crossfadeAnimRef.current?.autoTempoDeck === deck) {
        crossfadeAnimRef.current.autoTempoOverridden = true;
      }
      const { cueCtrls } = await ensureAudioInitialized();
      const keyLock = useDeckStore.getState().decks[deck].keyLock;
      cueCtrls[deck].setPitchPercent(0, keyLock);
      setDeckPatch(deck, { pitchPercent: 0, synced: false });
    },
    [ensureAudioInitialized, setDeckPatch]
  );

  const handleKeyShiftChange = useCallback(
    async (deck: DeckId, semitones: number) => {
      const { dsp } = await ensureAudioInitialized();
      dsp.setKeyShift(deck, 0);
      await setDeckPitch(deck, semitones);
    },
    [ensureAudioInitialized]
  );

  const ytAccess = useYouTubeAccess();

  /** Reloads decks whose stream failed (after reconnecting YouTube or the internet). */
  const reloadErroredDecks = (): void => {
    for (const d of ['A', 'B'] as DeckId[]) {
      const st = useDeckStore.getState().decks[d];
      if (st.track && st.error && !st.loading) {
        queueEngineRef.current.claimDeckForManualLoad(d, st.track);
        void loadTrackOntoDeck(d, st.track).catch(() => { });
      }
    }
  };

  const network = useNetworkStatus((online) => {
    offlineRef.current = !online;
    const lib = useLibraryStore.getState();
    if (online) {
      queueEngineRef.current.invalidateRadioPool();
      lib.setAutomixStatusNote('Internet de vuelta: retomando el automix.');
      reloadErroredDecks();
    } else {
      lib.setAutomixStatusNote('Sin internet: el automix sigue con canciones locales y guardadas.');
    }
  });
  const mixRecorderRef = useRef<MixRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingSavedPath, setRecordingSavedPath] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);

  const getMixRecorder = (): MixRecorder => {
    if (!mixRecorderRef.current) {
      mixRecorderRef.current = new MixRecorder({
        start: async (kind) => {
          const res = await window.tubedeckAPI.startMixRecording(kind);
          if (!res.success) throw new Error(res.error);
          return res.data;
        },
        append: async (id, chunk) => {
          const res = await window.tubedeckAPI.appendMixRecording(id, chunk);
          if (!res.success) throw new Error(res.error);
        },
        stop: async (id) => {
          const res = await window.tubedeckAPI.stopMixRecording(id);
          if (!res.success) throw new Error(res.error);
          return res.data;
        }
      });
    }
    return mixRecorderRef.current;
  };

  const handleStartRecording = async (kind: MixRecordingKind) => {
    setRecordingError(null);
    setRecordingSavedPath(null);
    try {
      const { dsp } = await ensureAudioInitialized();
      const audio = dsp.getRecordingStream();
      if (!audio) throw new Error('El audio aún no está listo.');
      const video = kind === 'video' ? (masterCanvasRef.current?.captureStream(30) ?? null) : null;
      await getMixRecorder().start(kind, audio, video);
      setRecording(true);
    } catch (err) {
      setRecordingError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopRecording = async () => {
    try {
      const res = await getMixRecorder().stop();
      setRecordingSavedPath(res.filePath);
    } catch (err) {
      setRecordingError(err instanceof Error ? err.message : String(err));
    } finally {
      setRecording(false);
    }
  };

  const getRecordingElapsed = useCallback(() => mixRecorderRef.current?.elapsedSec() ?? 0, []);

  const getDeckTrackTime = useCallback(
    (deck: DeckId): number | null => decksSyncRef.current?.[deck].getCurrentTime() ?? null,
    []
  );

  const handleSync = useCallback(
    async (deck: DeckId) => {
      const selfSt = useDeckStore.getState().decks[deck];
      if (selfSt.synced) {
        await handleNormalizeTempo(deck);
        return;
      }
      const other: DeckId = deck === 'A' ? 'B' : 'A';
      const otherSt = useDeckStore.getState().decks[other];
      if (!selfSt.bpm || !otherSt.bpm) return;
      tempoReturnRef.current[deck] = null;
      if (crossfadeAnimRef.current?.autoTempoDeck === deck) {
        crossfadeAnimRef.current.autoTempoOverridden = true;
      }
      const targetBpm = otherSt.bpm * (1 + otherSt.pitchPercent / 100);
      const syncPlan = computeSmartSync(selfSt.bpm, targetBpm);
      const { cueCtrls, decks } = await ensureAudioInitialized();
      if (syncPlan.octaveAdjusted) {
        bpmManualRef.current[deck] = true;
        cueCtrls[deck].setTrackGrid(syncPlan.effectiveBaseBpm, selfSt.beatAnchorSec, decks[deck].getDuration() || selfSt.durationSec);
        if (selfSt.track?.videoId) {
          void window.tubedeckAPI?.upsertTrackMeta({ videoId: selfSt.track.videoId, bpm: syncPlan.effectiveBaseBpm });
        }
      }
      cueCtrls[deck].setPitchPercent(syncPlan.pitchPercent, selfSt.keyLock);
      setDeckPatch(deck, {
        ...(syncPlan.octaveAdjusted ? { bpm: syncPlan.effectiveBaseBpm, bpmConfidence: 1 } : {}),
        pitchPercent: syncPlan.pitchPercent,
        keyLock: selfSt.keyLock,
        synced: true
      });

      // Phase: land this deck's beats on the other deck's beats (both grids known, both playing).
      if (
        selfSt.beatAnchorSec !== null &&
        otherSt.beatAnchorSec !== null &&
        !decks[deck].isPaused() &&
        !decks[other].isPaused()
      ) {
        const tSelf = decks[deck].getCurrentTime();
        const offset = phaseOffsetBeats(
          beatPhase(decks[other].getCurrentTime(), otherSt.bpm, otherSt.beatAnchorSec),
          beatPhase(tSelf, syncPlan.effectiveBaseBpm, selfSt.beatAnchorSec)
        );
        if (Math.abs(offset) > 0.03) {
          const target = Math.max(0, tSelf + phaseCorrectionSec(offset, syncPlan.effectiveBaseBpm));
          await decks[deck].seek(target);
          cueCtrls[deck].setPitchPercent(syncPlan.pitchPercent, selfSt.keyLock);
          setDeckPatch(deck, { currentTimeSec: target });
        }
      }
    },
    [ensureAudioInitialized, handleNormalizeTempo, setDeckPatch]
  );

  /** Automix beat-match: temporary blend only while mixing (never leaves SYNC stuck ON). */
  beatMatchRef.current = async (deck: DeckId) => {
    const other: DeckId = deck === 'A' ? 'B' : 'A';
    const dIn = useDeckStore.getState().decks[deck];
    const dOut = useDeckStore.getState().decks[other];
    const check = shouldAutoBeatMatchTransition(
      { bpm: dOut.bpm, bpmConfidence: dOut.bpmConfidence, pitchPercent: dOut.pitchPercent },
      { bpm: dIn.bpm, bpmConfidence: dIn.bpmConfidence }
    );
    if (!check.shouldMatch) return;
    tempoReturnRef.current[deck] = null;
    const { cueCtrls } = await ensureAudioInitialized();
    cueCtrls[deck].setPitchPercent(check.targetPitchPercent, dIn.keyLock);
    setDeckPatch(deck, { pitchPercent: check.targetPitchPercent, synced: false });
    if (crossfadeAnimRef.current?.active && crossfadeAnimRef.current.toDeck === deck) {
      crossfadeAnimRef.current.autoTempoDeck = deck;
      crossfadeAnimRef.current.autoTempoStartPitch = check.targetPitchPercent;
      crossfadeAnimRef.current.autoTempoOverridden = false;
    }
  };

  const handleCueDown = useCallback(
    async (deck: DeckId) => {
      const { decks, cueCtrls } = await ensureAudioInitialized();
      const sync = decks[deck];
      const res = await cueCtrls[deck].handleCueDown(sync.getCurrentTime(), !sync.isPaused());
      setDeckPatch(deck, {
        mainCueSec: cueCtrls[deck].getMainCueSec(),
        currentTimeSec: sync.getCurrentTime(),
        playing: res.action === 'preview'
      });
    },
    [ensureAudioInitialized, setDeckPatch]
  );

  const handleCueUp = useCallback(
    async (deck: DeckId) => {
      const cueCtrl = cueCtrlsRef.current?.[deck];
      const sync = decksSyncRef.current?.[deck];
      if (!cueCtrl || !sync) return;
      const reverted = await cueCtrl.handleCueUp();
      if (reverted) {
        setDeckPatch(deck, { playing: false, currentTimeSec: sync.getCurrentTime() });
      }
    },
    [setDeckPatch]
  );

  const handleBrake = useCallback(
    (deck: DeckId) => {
      const sync = decksSyncRef.current?.[deck];
      if (!sync || sync.isPaused()) return;
      if (brakeTimersRef.current[deck]) {
        window.clearInterval(brakeTimersRef.current[deck]!);
      }
      const start = performance.now();
      const durationMs = 550;
      const timerId = window.setInterval(() => {
        const p = Math.min(1, (performance.now() - start) / durationMs);
        sync.setTemporaryBend(Math.max(0.45, 1 - p * 0.55));
        if (p >= 1) {
          window.clearInterval(timerId);
          brakeTimersRef.current[deck] = null;
          sync.pause();
          sync.setTemporaryBend(1);
          setDeckPatch(deck, { playing: false });
        }
      }, 30);
      brakeTimersRef.current[deck] = timerId;
    },
    [setDeckPatch]
  );

  const handleDeckFxChange = useCallback(
    async (
      d: DeckId,
      fx: AudioFxId,
      enabled: boolean,
      wet: number,
      beatDiv?: FxBeatDivision
    ) => {
      const { dsp } = await ensureAudioInitialized();
      if (fx === 'echo') {
        resetActivePulsoTransitionDsp(dsp, true);
      }
      const st = useDeckStore.getState().decks[d];
      const resolvedDiv = beatDiv ?? st.audioFx[fx].beatDiv;
      dsp.setDeckFx(d, fx, enabled, wet, st.bpm, resolvedDiv);
      setDeckPatch(d, {
        audioFx: {
          ...st.audioFx,
          [fx]: { enabled, wet, beatDiv: resolvedDiv }
        }
      });
    },
    [ensureAudioInitialized, resetActivePulsoTransitionDsp, setDeckPatch]
  );

  const handleTriggerSample = useCallback(
    async (pad: SamplerPadId) => {
      const { dsp } = await ensureAudioInitialized();
      dsp.triggerSample(pad, 0.85);
    },
    [ensureAudioInitialized]
  );

  const handleTriggerAutoVideo = useCallback(() => {
    const st = useSettingsStore.getState();
    const curMix = st.videoMode === 'linked' ? useMixerStore.getState().crossfader : st.videoMix;
    const toDeck: DeckId = curMix < 0.5 ? 'B' : 'A';
    if (st.videoMode === 'linked') {
      void startUnifiedCrossfade(toDeck, st.autoDurationSec, 'smart-crossfade', false);
      return;
    }
    videoAutoAnimRef.current = {
      active: true,
      startMs: performance.now(),
      durationMs: st.autoDurationSec * 1000,
      fromSide: curMix < 0.5 ? 'A' : 'B'
    };
  }, [startUnifiedCrossfade]);

  const handleMidiControl = useCallback(
    (controlKey: string, val01: number) => {
      if (controlKey === 'mixer.crossfader') {
        cancelAutoCrossfade();
        const curve = useMixerStore.getState().crossfaderCurve;
        dspRef.current?.setCrossfader(val01, curve);
        useMixerStore.getState().setCrossfader(val01);
        return;
      }
      if (controlKey === 'deckA.fader') {
        dspRef.current?.setChannelFader('A', val01);
        useMixerStore.getState().setChannelPatch('A', { fader: val01 });
        return;
      }
      if (controlKey === 'deckB.fader') {
        dspRef.current?.setChannelFader('B', val01);
        useMixerStore.getState().setChannelPatch('B', { fader: val01 });
        return;
      }
      if (controlKey === 'deckA.playPause') {
        void handleTogglePlay('A');
        return;
      }
      if (controlKey === 'deckB.playPause') {
        void handleTogglePlay('B');
        return;
      }
      if (controlKey === 'video.autoTransition') {
        handleTriggerAutoVideo();
      }
    },
    [cancelAutoCrossfade, handleTogglePlay, handleTriggerAutoVideo]
  );

  useEffect(() => {
    const dispatchHotkey = (action: HotkeyAction) => {
      if (action === 'deckA.playPause') void handleTogglePlay('A');
      else if (action === 'deckB.playPause') void handleTogglePlay('B');
      else if (action === 'deckA.cue') void handleCueDown('A');
      else if (action === 'deckB.cue') void handleCueDown('B');
      else if (action === 'deckA.sync') void handleSync('A');
      else if (action === 'deckB.sync') void handleSync('B');
      else if (action === 'video.autoTransition') handleTriggerAutoVideo();
      else if (
        action === 'crossfader.left' ||
        action === 'crossfader.right' ||
        action === 'crossfader.center'
      ) {
        cancelAutoCrossfade();
        const cur = useMixerStore.getState().crossfader;
        const next =
          action === 'crossfader.center'
            ? 0.5
            : Math.min(1, Math.max(0, cur + (action === 'crossfader.right' ? 0.05 : -0.05)));
        dspRef.current?.setCrossfader(next, useMixerStore.getState().crossfaderCurve);
        useMixerStore.getState().setCrossfader(next);
      } else if (action.startsWith('deckA.hotCue.') || action.startsWith('deckB.hotCue.')) {
        const deck: DeckId = action.startsWith('deckA') ? 'A' : 'B';
        const slot = Number(action.split('.').pop());
        if (slot >= 1 && slot <= 8 && cueCtrlsRef.current && decksSyncRef.current) {
          const st = useDeckStore.getState().decks[deck];
          const sync = decksSyncRef.current[deck];
          void cueCtrlsRef.current[deck]
            .triggerHotCue(
              slot,
              sync.getCurrentTime(),
              st.bpm,
              sync.getDuration() || st.durationSec,
              Date.now(),
              1 + st.pitchPercent / 100,
              { slipTrigger: false, isPaused: sync.isPaused() }
            )
            .then(() => {
              setDeckPatch(deck, { hotCues: cueCtrlsRef.current![deck].getHotCues() });
            });
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        setGuideOpen(false);
        setFramesDrawerOpen(false);
        setSettingsDrawerOpen(false);
        return;
      }
      if (viewModeRef.current === 'simple') return;
      const action = hotkeyManagerRef.current.handleKeyEvent(e);
      if (action) {
        e.preventDefault();
        dispatchHotkey(action);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    void midiEngineRef.current.init(handleMidiControl).then((devs) => {
      setMidiDevices(devs);
    });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      midiEngineRef.current.dispose();
    };
  }, [
    cancelAutoCrossfade,
    handleCueDown,
    handleMidiControl,
    handleSync,
    handleTogglePlay,
    handleTriggerAutoVideo,
    setDeckPatch
  ]);

  useEffect(() => {
    if (!settingsDrawerOpen && !framesDrawerOpen) return;
    const dialog = document.querySelector<HTMLElement>(
      settingsDrawerOpen ? '[aria-label="Ajustes del Sistema"][role="dialog"]' : '[aria-label="Marcos y Visuales"][role="dialog"]'
    );
    if (!dialog) return;
    return activateDialogFocus(dialog, () => {
      setFramesDrawerOpen(false);
      setSettingsDrawerOpen(false);
    });
  }, [settingsDrawerOpen, framesDrawerOpen]);

  const handleToggleCueMonitor = async (deck: DeckId) => {
    const { dsp } = await ensureAudioInitialized();
    const next = !useDeckStore.getState().decks[deck].cueEnabled;
    dsp.setCueEnabled(deck, next);
    setDeckPatch(deck, { cueEnabled: next });
  };

  const handleOverlayConfigChange = async (next: OverlayConfig) => {
    settings.setOverlayConfig(next);
    overlayCompRef.current.updateConfig(next);
    persistOverlayConfig(next);

    if (next.webcam.enabled && !webcamStreamRef.current && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        webcamStreamRef.current = stream;
        const vid = document.createElement('video');
        vid.muted = true;
        vid.playsInline = true;
        vid.srcObject = stream;
        await vid.play();
        webcamVideoRef.current = vid;
      } catch {
        settings.setOverlayConfig({ ...next, webcam: { ...next.webcam, enabled: false } });
      }
    } else if (!next.webcam.enabled && webcamStreamRef.current) {
      webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      webcamStreamRef.current = null;
      webcamVideoRef.current = null;
    }
  };

  const handleVideoQualityChange = (q: VideoQualityPreference) => {
    settings.setVideoQuality(q);
    if (decksSyncRef.current) {
      (['A', 'B'] as DeckId[]).forEach((d) => {
        const tier = decksSyncRef.current![d].setPreferredQuality(q);
        settings.setActiveDeckQuality(d, tier);
      });
    }
  };

  const handleToggleOsdNow = () => {
    const nextEnabled = !settings.overlayConfig.osd.enabled;
    const nextCfg: OverlayConfig = {
      ...settings.overlayConfig,
      osd: { ...settings.overlayConfig.osd, enabled: nextEnabled }
    };
    void handleOverlayConfigChange(nextCfg);
    if (nextEnabled) {
      const domDeck = activeDominantDeckRef.current;
      const st = useDeckStore.getState().decks[domDeck];
      if (st.track) {
        overlayCompRef.current.triggerTrackOsd(
          st.customOsdTitle ?? st.track.title,
          st.track.channel,
          performance.now(),
          Boolean(st.customOsdTitle)
        );
      }
    } else {
      overlayCompRef.current.hideTrackOsd();
    }
  };

  const handleToggleOutputWindow = useCallback(async () => {
    if (!window.tubedeckAPI) return;
    if (settings.outputOpen) {
      await window.tubedeckAPI.closeOutputWindow();
      settings.setOutputOpen(false);
    } else {
      const res = await window.tubedeckAPI.openOutputWindow(settings.selectedDisplayId, true);
      if (res.success && res.data) {
        settings.setOutputOpen(true);
      }
    }
  }, [settings]);

  const handleMasterGainChange = useCallback(
    async (level: number) => {
      const { dsp } = await ensureAudioInitialized();
      dsp.setMasterGain(level);
      useMixerStore.getState().setMasterGain(level);
    },
    [ensureAudioInitialized]
  );

  const handleSimplePlayNow = useCallback(
    async (tracks: YouTubeTrack[]) => {
      const [first, ...rest] = tracks;
      if (!first) return;
      if (rest.length > 0) {
        queueEngineRef.current.enqueueMany(rest, 'user');
        libraryStore.setQueue(queueEngineRef.current.getQueue());
      }
      const activeDeck: DeckId = useMixerStore.getState().crossfader <= 0.5 ? 'A' : 'B';
      const otherDeck: DeckId = activeDeck === 'A' ? 'B' : 'A';
      const decksNow = useDeckStore.getState().decks;

      if (decksNow[activeDeck].playing) {
        queueEngineRef.current.claimDeckForManualLoad(otherDeck, first);
        libraryStore.setQueue(queueEngineRef.current.getQueue());
        await loadTrackOntoDeck(otherDeck, first).catch(() => { });
        if (!useDeckStore.getState().decks[otherDeck].error) {
          await startUnifiedCrossfade(otherDeck, 3, 'smart-crossfade', true);
        }
        return;
      }

      if (decksNow[otherDeck].playing) {
        queueEngineRef.current.claimDeckForManualLoad(activeDeck, first);
        libraryStore.setQueue(queueEngineRef.current.getQueue());
        await loadTrackOntoDeck(activeDeck, first).catch(() => { });
        if (!useDeckStore.getState().decks[activeDeck].error) {
          await startUnifiedCrossfade(activeDeck, 3, 'smart-crossfade', true);
        }
        return;
      }

      await ensureAudioInitialized();
      const pos = activeDeck === 'A' ? 0 : 1;
      dspRef.current?.setCrossfader(pos, useMixerStore.getState().crossfaderCurve);
      useMixerStore.getState().setCrossfader(pos);
      await handleLoadToDeck(activeDeck, first);
      if (!useDeckStore.getState().decks[activeDeck].error) {
        await handleTogglePlay(activeDeck);
      }
    },
    [ensureAudioInitialized, handleLoadToDeck, handleTogglePlay, libraryStore, loadTrackOntoDeck, startUnifiedCrossfade]
  );

  const handleSimpleNextSong = useCallback(async () => {
    const activeDeck: DeckId = useMixerStore.getState().crossfader <= 0.5 ? 'A' : 'B';
    const otherDeck: DeckId = activeDeck === 'A' ? 'B' : 'A';
    const decksNow = useDeckStore.getState().decks;

    const transitionToOther = async (): Promise<void> => {
      queueEngineRef.current.clearDeckClaim(activeDeck);
      if (decksNow[activeDeck].playing) {
        await startUnifiedCrossfade(otherDeck, 3, 'smart-crossfade', true);
      } else {
        await ensureAudioInitialized();
        const pos = otherDeck === 'A' ? 0 : 1;
        dspRef.current?.setCrossfader(pos, useMixerStore.getState().crossfaderCurve);
        useMixerStore.getState().setCrossfader(pos);
        if (!useDeckStore.getState().decks[otherDeck].playing) {
          await handleTogglePlay(otherDeck);
        }
      }
    };

    if (
      decksNow[otherDeck].track &&
      !decksNow[otherDeck].error &&
      queueEngineRef.current.hasReadyNextTrack(otherDeck)
    ) {
      queueEngineRef.current.consumeDeckClaim(otherDeck);
      libraryStore.setQueue(queueEngineRef.current.getQueue());
      await transitionToOther();
      return;
    }

    const nextItem = queueEngineRef.current.getQueue().find((q) => q.status !== 'failed');
    if (nextItem) {
      const dequeued = queueEngineRef.current.dequeueById(nextItem.queueId);
      libraryStore.setQueue(queueEngineRef.current.getQueue());
      if (!dequeued) return;
      await loadTrackOntoDeck(otherDeck, dequeued.track).catch(() => { });
      if (!useDeckStore.getState().decks[otherDeck].error) {
        await transitionToOther();
      }
      return;
    }

    const seedTrack = decksNow[activeDeck].track;
    if (seedTrack && window.tubedeckAPI) {
      const existingIds = [
        seedTrack.videoId,
        ...queueEngineRef.current.getQueue().map((q) => q.track.videoId),
        ...queueEngineRef.current.getDismissedVideoIds()
      ];
      const res = await (window.tubedeckAPI.getRecommendedTracks
        ? window.tubedeckAPI.getRecommendedTracks(seedTrack.videoId, existingIds, seedTrack.title)
        : window.tubedeckAPI.getRelatedTracks(seedTrack.videoId, existingIds));
      const fresh = res.success ? queueEngineRef.current.filterFreshSuggestions(res.data) : [];
      if (fresh.length > 0) {
        await loadTrackOntoDeck(otherDeck, fresh[0]).catch(() => { });
        if (!useDeckStore.getState().decks[otherDeck].error) {
          await transitionToOther();
        }
        return;
      }
    }

    libraryStore.setAutomixStatusNote('La cola está vacía: busca o agrega una canción.');
  }, [ensureAudioInitialized, handleTogglePlay, libraryStore, loadTrackOntoDeck, startUnifiedCrossfade]);

  useEffect(() => {
    const api = window.tubedeckAPI;
    if (!api?.onCloudCtlCommand || !api.replyCloudCtlCommand) return;
    return api.onCloudCtlCommand((payload) => {
      void (async () => {
        const getActive = (): { deck: DeckId; track: YouTubeTrack } | null => {
          const d = useDeckStore.getState().decks;
          const m = useMixerStore.getState();
          const pref: DeckId = m.crossfader <= 0.5 ? 'A' : 'B';
          const other: DeckId = pref === 'A' ? 'B' : 'A';
          if (d[pref].playing && d[pref].track) return { deck: pref, track: d[pref].track! };
          if (d[other].playing && d[other].track) return { deck: other, track: d[other].track! };
          if (d[pref].track) return { deck: pref, track: d[pref].track! };
          if (d[other].track) return { deck: other, track: d[other].track! };
          return null;
        };

        const res = await executeRemoteCtl(payload.command, payload.track, {
          getQueueVersion: () => queueEngineRef.current.getQueueVersion(),
          bumpQueueVersion: () => queueEngineRef.current.bumpQueueVersion(),
          getQueue: () => queueEngineRef.current.getQueue(),
          findTrackById: (trackId) => {
            const lib = useLibraryStore.getState();
            const d = useDeckStore.getState().decks;
            const inQueue = queueEngineRef.current.getQueue().find((q) => q.track.videoId === trackId)?.track;
            if (inQueue) return inQueue;
            if (d.A.track?.videoId === trackId) return d.A.track;
            if (d.B.track?.videoId === trackId) return d.B.track;
            return (
              lib.localTracks.find((t) => t.videoId === trackId) ??
              lib.cachedTracks.find((t) => t.videoId === trackId) ??
              lib.searchResults.find((t) => t.videoId === trackId) ??
              null
            );
          },
          getActiveTrack: getActive,
          skipToNext: async () => {
            const activeBefore = getActive();
            const queueBefore = queueEngineRef.current.getQueue();
            const versionBefore = queueEngineRef.current.getQueueVersion();
            const crossfadeActiveBefore = Boolean(crossfadeAnimRef.current?.active);
            const otherDeck: DeckId | null = activeBefore ? (activeBefore.deck === 'A' ? 'B' : 'A') : null;
            const standbyReady = otherDeck ? queueEngineRef.current.hasReadyNextTrack(otherDeck) : false;
            if (!activeBefore && queueBefore.length === 0 && !standbyReady) {
              return false;
            }
            await handleSimpleNextSong();
            // If `remove { now: true }` kicked the active song and nothing else could start, stop the kicked deck cleanly.
            if (
              payload.command.action === 'remove' &&
              payload.command.now &&
              activeBefore &&
              !crossfadeAnimRef.current?.active
            ) {
              const nowActive = useDeckStore.getState().decks[activeBefore.deck];
              if (nowActive.track?.videoId === activeBefore.track.videoId && nowActive.playing) {
                decksSyncRef.current?.[activeBefore.deck].pause();
                setDeckPatch(activeBefore.deck, { playing: false });
              }
              return true;
            }
            const activeAfter = getActive();
            return (
              Boolean(crossfadeAnimRef.current?.active && !crossfadeActiveBefore) ||
              queueEngineRef.current.getQueueVersion() !== versionBefore ||
              activeAfter?.deck !== activeBefore?.deck ||
              activeAfter?.track.videoId !== activeBefore?.track.videoId
            );
          },
          pauseActive: async () => {
            const active = getActive();
            if (!active) return false;
            const sync = decksSyncRef.current?.[active.deck];
            if (sync && !sync.isPaused()) {
              sync.pause();
              setDeckPatch(active.deck, { playing: false });
            }
            return true;
          },
          resumeActive: async () => {
            const active = getActive();
            if (!active) return false;
            const { decks, cueCtrls } = await ensureAudioInitialized();
            const sync = decks[active.deck];
            if (sync.isPaused()) {
              cueCtrls[active.deck].cancelCuePreview();
              await sync.play();
              setDeckPatch(active.deck, { playing: true });
            }
            return true;
          },
          setVolumePercent: (level) => {
            void handleMasterGainChange(Math.max(0, Math.min(1, level / 100)));
          },
          playTrackNow: async (track) => {
            await handleSimplePlayNow([track]);
          },
          enqueueTrack: (track, at) => {
            queueEngineRef.current.enqueueAt(track, 'lantify', at);
            useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
          },
          removeQueueItem: (queueId) => {
            const removed = queueEngineRef.current.dequeueById(queueId);
            if (removed) {
              useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
              return true;
            }
            return false;
          },
          moveQueueItem: (queueId, toIndex) => {
            const moved = queueEngineRef.current.moveById(queueId, toIndex);
            if (moved) {
              useLibraryStore.getState().setQueue(queueEngineRef.current.getQueue());
              return true;
            }
            return false;
          },
          dismissTrack: (track) => {
            queueEngineRef.current.dismissSong(track);
          }
        });

        await api.replyCloudCtlCommand({
          rpcId: payload.rpcId,
          status: res.status,
          ...(res.error ? { error: res.error } : {}),
          queueVersion: res.queueVersion
        });

        if (res.status === 'ok') {
          lastCloudQueueSigRef.current = '';
          const m = useMixerStore.getState();
          const d = useDeckStore.getState().decks;
          const active = getActive();
          const activeDeckId: DeckId = active?.deck ?? (m.crossfader <= 0.5 ? 'A' : 'B');
          const deckSt = d[activeDeckId];
          void api.reportCloudQueueState?.(
            buildCloudQueueSnapshot({
              version: queueEngineRef.current.getQueueVersion(),
              nowMs: Date.now(),
              paused: deckSt.track ? !deckSt.playing : true,
              masterGain: m.masterGain,
              activeTrack: deckSt.track,
              currentTimeSec: decksSyncRef.current?.[activeDeckId]?.getCurrentTime() ?? deckSt.currentTimeSec,
              trackStartedAtMs: cloudTrackStartedAtRef.current.atMs,
              queue: queueEngineRef.current.getQueue()
            })
          );
        }
      })();
    });
  }, [ensureAudioInitialized, handleMasterGainChange, handleSimpleNextSong, handleSimplePlayNow, setDeckPatch]);

  const handleSimpleRetryDeck = useCallback(
    async (deck: DeckId) => {
      const track = useDeckStore.getState().decks[deck].track;
      if (!track) return;
      let nextTrack = track;
      if (track.source !== 'local') {
        await window.tubedeckAPI?.invalidateStream?.(track.videoId);
        const altRes = await window.tubedeckAPI?.searchYouTube?.(track.title);
        const alt = altRes?.success
          ? altRes.data.items.find((item) => item.videoId !== track.videoId)
          : undefined;
        if (alt) nextTrack = alt;
      }
      queueEngineRef.current.claimDeckForManualLoad(deck, nextTrack);
      libraryStore.setQueue(queueEngineRef.current.getQueue());
      await loadTrackOntoDeck(deck, nextTrack).catch(() => { });
      const decksAfter = useDeckStore.getState().decks;
      if (!decksAfter[deck].error) {
        const other: DeckId = deck === 'A' ? 'B' : 'A';
        if (decksAfter[other].playing) {
          await startUnifiedCrossfade(deck, 3, 'smart-crossfade', true);
        } else if (!decksAfter[deck].playing) {
          await handleTogglePlay(deck);
        }
      }
    },
    [handleTogglePlay, libraryStore, loadTrackOntoDeck, startUnifiedCrossfade]
  );

  const handleSelectBarChip = useCallback(async (chip: SimpleBarChip) => {
    setSimpleBarChip(chip.id);
    const api = window.tubedeckAPI;
    if (chip.id === 'todos') {
      useLibraryStore.getState().setSearchInput('');
      useLibraryStore.getState().setSearchResults([]);
      if (api?.getDjSuggestions) {
        setSimpleChipBusy(true);
        try {
          const res = await api.getDjSuggestions({ excludeVideoIds: [] });
          if (res?.success && res.data.suggestions.length > 0) {
            useLibraryStore.getState().setSearchResults(res.data.suggestions);
          }
        } finally {
          setSimpleChipBusy(false);
        }
      }
      return;
    }
    if (!api) return;
    setSimpleChipBusy(true);
    try {
      if (chip.id === 'mas-tocadas') {
        const res = await api.getDjSuggestions?.({ excludeVideoIds: [] });
        if (res?.success && res.data.suggestions.length > 0) {
          const sorted = [...res.data.suggestions].sort((a, b) => b.playCount - a.playCount);
          useLibraryStore.getState().setSearchInput('');
          useLibraryStore.getState().setSearchResults(sorted);
          return;
        }
        const yt = await api.searchYouTube?.('exitos musica popular');
        if (yt?.success) {
          useLibraryStore.getState().setSearchInput('');
          useLibraryStore.getState().setSearchResults(yt.data.items);
        }
        return;
      }
      if (chip.query) {
        useLibraryStore.getState().setSearchInput(chip.query);
        const yt = await api.searchYouTube?.(chip.query);
        if (yt?.success) {
          useLibraryStore.getState().setSearchResults(yt.data.items);
        }
      }
    } finally {
      setSimpleChipBusy(false);
    }
  }, []);

  const renderVideoPanel = (part: 'stage' | 'controls', wings?: { left: ReactNode; right: ReactNode }) => (
    <VideoPreviewBar
      part={part}
      leftWing={wings?.left}
      rightWing={wings?.right}
      masterCanvasRef={masterCanvasRef}
      attachPreviewContainer={attachPreviewContainer}
      videoMode={settings.videoMode}
      autoDurationSec={settings.autoDurationSec}
      transition={settings.transition}
      activeFx={settings.masterFx.enabled}
      fxIntensity={settings.videoFxIntensity}
      osdEnabled={settings.overlayConfig.osd.enabled}
      displays={settings.displays}
      selectedDisplayId={settings.selectedDisplayId}
      outputOpen={settings.outputOpen}
      frameEnabled={frameEnabled}
      activeQualityA={settings.activeDeckQuality.A}
      activeQualityB={settings.activeDeckQuality.B}
      showHotkeys={settings.showHotkeys}
      onVideoMixChange={(m) => settings.setVideoMix(m)}
      onVideoModeChange={(mode: VideoCrossfaderMode) => settings.setVideoMode(mode)}
      onAutoDurationChange={(sec) => settings.setAutoDurationSec(sec)}
      onTriggerAutoTransition={handleTriggerAutoVideo}
      onTransitionChange={(id: VideoTransitionId) => settings.setTransition(id)}
      onToggleFx={(fxId: VideoFxId) => {
        const cur = settings.masterFx;
        settings.setMasterFx({
          ...cur,
          enabled: { ...cur.enabled, [fxId]: !cur.enabled[fxId] }
        });
      }}
      onFxIntensityChange={(val) => settings.setVideoFxIntensity(val)}
      onToggleOsdNow={handleToggleOsdNow}
      onSelectDisplay={(id) => {
        settings.setSelectedDisplayId(id);
        if (settings.outputOpen) {
          void window.tubedeckAPI?.moveOutputToDisplay(id, true);
        }
      }}
      onToggleOutputWindow={() => void handleToggleOutputWindow()}
      onOpenFramesDrawer={() => {
        setSettingsDrawerOpen(false);
        setFramesDrawerOpen(true);
      }}
    />
  );

  // Drag a song from the browser lists onto a deck (loads it) or onto Siguiente (queues it).
  const [trackDropTarget, setTrackDropTarget] = useState<DeckId | 'queue' | null>(null);
  const trackDropProps = (target: DeckId | 'queue') => ({
    onDragOver: (e: React.DragEvent) => {
      if (!isTrackDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setTrackDropTarget((cur) => (cur === target ? cur : target));
    },
    onDragLeave: (e: React.DragEvent) => {
      const next = e.relatedTarget as Node | null;
      if (!next || !(e.currentTarget as HTMLElement).contains(next)) {
        setTrackDropTarget((cur) => (cur === target ? null : cur));
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!isTrackDrag(e)) return;
      e.preventDefault();
      setTrackDropTarget(null);
      const track = readDraggedTrack(e);
      if (!track) return;
      if (target === 'queue') {
        queueEngineRef.current.enqueue(track, 'user');
        libraryStore.setQueue(queueEngineRef.current.getQueue());
      } else {
        void handleLoadToDeck(target, track);
      }
    }
  });

  const renderDeck = (deckId: DeckId, layout: 'full' | 'strip' | 'controls' = 'full') => (
    <div className="contents" {...trackDropProps(deckId)}>
      <DeckPanel
        layout={layout}
        onAir={decksPlayingKey.includes(deckId) && audibleKey.includes(deckId)}
        offAirDimmed={
          !(decksPlayingKey.includes(deckId) && audibleKey.includes(deckId)) &&
          (['A', 'B'] as const).some(
            (d) => d !== deckId && decksPlayingKey.includes(d) && audibleKey.includes(d)
          )
        }
        onRetryLoad={(d) => {
          const t = useDeckStore.getState().decks[d].track;
          if (!t) return;
          queueEngineRef.current.claimDeckForManualLoad(d, t);
          void loadTrackOntoDeck(d, t).catch(() => { });
        }}
        onEject={handleEjectDeck}
        onConnectYouTube={() => void ytAccess.connect().then(reloadErroredDecks)}
        onTrackFeedback={handleDeckTrackFeedback}
        key={`${deckId}-${layout}`}
        deckId={deckId}
        activeQuality={settings.activeDeckQuality[deckId]}
        showHotkeys={settings.showHotkeys}
        liveRgbRef={liveRgbRef}
        onTogglePlay={handleTogglePlay}
        onSeek={handleSeek}
        onToggleCueMonitor={handleToggleCueMonitor}
        onPitchChange={handlePitchChange}
        onKeyShiftChange={handleKeyShiftChange}
        onCustomOsdTitleChange={(d, customTitle) => {
          const st = useDeckStore.getState().decks[d];
          if (d === activeDominantDeckRef.current && st.track) {
            overlayCompRef.current.triggerTrackOsd(
              customTitle ?? st.track.title,
              st.track.channel,
              performance.now(),
              Boolean(customTitle)
            );
          }
        }}
        onCueDown={handleCueDown}
        onCueUp={handleCueUp}
        onJogNudge={(d, mult) => decksSyncRef.current?.[d].setTemporaryBend(mult)}
        onJogScrub={(d, deltaSec) => {
          const sync = decksSyncRef.current?.[d];
          if (!sync) return;
          const target = Math.max(
            0,
            Math.min(sync.getDuration() || 9999, sync.getCurrentTime() + deltaSec)
          );
          void handleSeek(d, target);
        }}
        onScratchStart={(d) => {
          const sync = decksSyncRef.current?.[d];
          if (!sync) return;
          const st = useDeckStore.getState().decks[d];
          const cueCtrl = cueCtrlsRef.current?.[d];
          if (cueCtrl?.isSlipEnabled() && !sync.isPaused()) {
            cueCtrl.startSlip(sync.getCurrentTime(), 1 + st.pitchPercent / 100, Date.now());
          }
          sync.pause();
        }}
        onScratchEnd={async (d) => {
          const sync = decksSyncRef.current?.[d];
          if (!sync) return;
          const st = useDeckStore.getState().decks[d];
          const cueCtrl = cueCtrlsRef.current?.[d];
          if (cueCtrl?.isSlipEnabled()) {
            await cueCtrl.endSlip(Date.now(), sync.getDuration() || st.durationSec);
          }
          await sync.play();
          setDeckPatch(d, { playing: true, currentTimeSec: sync.getCurrentTime() });
        }}
        onBrake={handleBrake}
        onHotCueTrigger={async (d, slot, slipTrigger = false) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          await cueCtrls[d].triggerHotCue(
            slot,
            decks[d].getCurrentTime(),
            st.bpm,
            decks[d].getDuration() || st.durationSec,
            Date.now(),
            1 + st.pitchPercent / 100,
            { slipTrigger: Boolean(slipTrigger), isPaused: decks[d].isPaused() }
          );
          setDeckPatch(d, { hotCues: cueCtrls[d].getHotCues() });
        }}
        onHotCueRelease={async (d) => {
          const cueCtrl = cueCtrlsRef.current?.[d];
          const sync = decksSyncRef.current?.[d];
          if (!cueCtrl?.isSlipEnabled() || !sync) return;
          const st = useDeckStore.getState().decks[d];
          const target = await cueCtrl.endSlip(Date.now(), sync.getDuration() || st.durationSec);
          if (target !== null) setDeckPatch(d, { currentTimeSec: target });
        }}
        onHotCueClear={async (d, slot) => {
          const { cueCtrls } = await ensureAudioInitialized();
          cueCtrls[d].clearHotCue(slot);
          setDeckPatch(d, { hotCues: cueCtrls[d].getHotCues() });
        }}
        onHotCueRename={async (d, slot, label) => {
          const { cueCtrls } = await ensureAudioInitialized();
          cueCtrls[d].renameHotCue(slot, label);
          setDeckPatch(d, { hotCues: cueCtrls[d].getHotCues() });
        }}
        onAutoLoop={async (d, beats) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          const loop = cueCtrls[d].triggerAutoLoop(
            beats,
            decks[d].getCurrentTime(),
            st.bpm,
            decks[d].getDuration() || st.durationSec
          );
          setDeckPatch(d, { loop });
        }}
        onToggleLoopExit={async (d) => {
          const { cueCtrls } = await ensureAudioInitialized();
          cueCtrls[d].toggleLoopExit();
          setDeckPatch(d, { loop: cueCtrls[d].getLoop() });
        }}
        onLoopIn={async (d) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          cueCtrls[d].setLoopIn(
            decks[d].getCurrentTime(),
            st.bpm,
            decks[d].getDuration() || st.durationSec
          );
          setDeckPatch(d, { loop: cueCtrls[d].getLoop() });
        }}
        onLoopOut={async (d) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          cueCtrls[d].setLoopOut(
            decks[d].getCurrentTime(),
            st.bpm,
            decks[d].getDuration() || st.durationSec
          );
          setDeckPatch(d, { loop: cueCtrls[d].getLoop() });
        }}
        onLoopHalve={async (d) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          const loop = cueCtrls[d].halveLoop(decks[d].getDuration() || st.durationSec);
          setDeckPatch(d, { loop });
        }}
        onLoopDouble={async (d) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          const loop = cueCtrls[d].doubleLoop(decks[d].getDuration() || st.durationSec);
          setDeckPatch(d, { loop });
        }}
        onReloop={async (d) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const loop = await cueCtrls[d].reloop(decks[d].getCurrentTime());
          setDeckPatch(d, { loop, currentTimeSec: decks[d].getCurrentTime() });
        }}
        onToggleQuantize={async (d) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          const next = !st.quantizeEnabled;
          cueCtrls[d].setTrackGrid(st.bpm, st.beatAnchorSec, decks[d].getDuration() || st.durationSec);
          cueCtrls[d].setQuantize(next);
          setDeckPatch(d, { quantizeEnabled: next });
        }}
        onToggleSlip={async (d) => {
          const { cueCtrls } = await ensureAudioInitialized();
          const next = !useDeckStore.getState().decks[d].slipEnabled;
          cueCtrls[d].setSlipEnabled(next);
          setDeckPatch(d, { slipEnabled: next });
        }}
        onBeatJump={async (d, beats) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          const nextT = await cueCtrls[d].beatJump(
            beats,
            decks[d].getCurrentTime(),
            st.bpm ?? 120,
            decks[d].getDuration()
          );
          setDeckPatch(d, { currentTimeSec: nextT });
        }}
        onLoopRollStart={async (d, beats) => {
          const { cueCtrls, decks } = await ensureAudioInitialized();
          const st = useDeckStore.getState().decks[d];
          const bpm = st.bpm ?? 120;
          const loop = cueCtrls[d].startLoopRoll(
            beats,
            decks[d].getCurrentTime(),
            bpm,
            Date.now(),
            1 + st.pitchPercent / 100
          );
          setDeckPatch(d, { loop });
        }}
        onLoopRollEnd={async (d) => {
          const cueCtrl = cueCtrlsRef.current?.[d];
          if (!cueCtrl) return;
          const st = useDeckStore.getState().decks[d];
          const restored = await cueCtrl.endLoopRoll(
            Date.now(),
            decksSyncRef.current?.[d].getDuration() || st.durationSec
          );
          setDeckPatch(d, { loop: restored });
        }}
        onTriggerSample={handleTriggerSample}
        onDeckFxChange={handleDeckFxChange}
        onTapBpm={(d) => {
          const tapped = bpmEnginesRef.current[d].recordTap(performance.now());
          if (tapped) {
            const st = useDeckStore.getState().decks[d];
            const originalBpm = computeOriginalBpmFromTap(tapped, st.pitchPercent);
            bpmManualRef.current[d] = true;
            setDeckPatch(d, { bpm: originalBpm, bpmConfidence: 1 });
            cueCtrlsRef.current?.[d].setTrackGrid(originalBpm, st.beatAnchorSec, st.durationSec);
            const vid = st.track?.videoId;
            if (vid) void window.tubedeckAPI?.upsertTrackMeta({ videoId: vid, bpm: originalBpm });
          }
        }}
        onAdjustBpmHalfDouble={(d, factor) => {
          const st = useDeckStore.getState().decks[d];
          if (!st.bpm) return;
          const nextBpm = bpmEnginesRef.current[d].adjustHalfDouble(st.bpm, factor);
          bpmManualRef.current[d] = true;
          const other: DeckId = d === 'A' ? 'B' : 'A';
          const otherSt = useDeckStore.getState().decks[other];
          if (st.synced && otherSt.bpm) {
            const targetBpm = otherSt.bpm * (1 + otherSt.pitchPercent / 100);
            const syncPlan = computeSmartSync(nextBpm, targetBpm);
            cueCtrlsRef.current?.[d].setPitchPercent(syncPlan.pitchPercent, st.keyLock);
            cueCtrlsRef.current?.[d].setTrackGrid(syncPlan.effectiveBaseBpm, st.beatAnchorSec, st.durationSec);
            setDeckPatch(d, { bpm: syncPlan.effectiveBaseBpm, bpmConfidence: 1, pitchPercent: syncPlan.pitchPercent });
            if (st.track?.videoId) {
              void window.tubedeckAPI?.upsertTrackMeta({ videoId: st.track.videoId, bpm: syncPlan.effectiveBaseBpm });
            }
          } else {
            setDeckPatch(d, { bpm: nextBpm, bpmConfidence: 1 });
            cueCtrlsRef.current?.[d].setTrackGrid(nextBpm, st.beatAnchorSec, st.durationSec);
            if (st.track?.videoId) {
              void window.tubedeckAPI?.upsertTrackMeta({ videoId: st.track.videoId, bpm: nextBpm });
            }
          }
        }}
        onSetManualBpm={(d, rawBpm) => {
          const clean = Number(Math.min(240, Math.max(40, rawBpm)).toFixed(1));
          if (!Number.isFinite(clean)) return;
          const st = useDeckStore.getState().decks[d];
          bpmManualRef.current[d] = true;
          const other: DeckId = d === 'A' ? 'B' : 'A';
          const otherSt = useDeckStore.getState().decks[other];
          if (st.synced && otherSt.bpm) {
            const targetBpm = otherSt.bpm * (1 + otherSt.pitchPercent / 100);
            const syncPlan = computeSmartSync(clean, targetBpm);
            cueCtrlsRef.current?.[d].setPitchPercent(syncPlan.pitchPercent, st.keyLock);
            cueCtrlsRef.current?.[d].setTrackGrid(syncPlan.effectiveBaseBpm, st.beatAnchorSec, st.durationSec);
            setDeckPatch(d, { bpm: syncPlan.effectiveBaseBpm, bpmConfidence: 1, pitchPercent: syncPlan.pitchPercent });
            if (st.track?.videoId) {
              void window.tubedeckAPI?.upsertTrackMeta({ videoId: st.track.videoId, bpm: syncPlan.effectiveBaseBpm });
            }
          } else {
            setDeckPatch(d, { bpm: clean, bpmConfidence: 1 });
            cueCtrlsRef.current?.[d].setTrackGrid(clean, st.beatAnchorSec, st.durationSec);
            if (st.track?.videoId) {
              void window.tubedeckAPI?.upsertTrackMeta({ videoId: st.track.videoId, bpm: clean });
            }
          }
        }}
        onReanalyzeBpm={(d) => {
          bpmManualRef.current[d] = false;
          energySamplesRef.current[d] = [];
          energySampleTimesRef.current[d] = [];
          onsetRef.current[d] = [];
          bpmGateRef.current[d] = { lastTrackTimeSec: -1, lastWallMs: 0 };
          bpmEnginesRef.current[d].resetTap();
          cueCtrlsRef.current?.[d].setTrackGrid(null, null);
          setDeckPatch(d, { bpm: null, bpmConfidence: null, beatAnchorSec: null, synced: false });
        }}
        onSync={handleSync}
        onNormalizeTempo={handleNormalizeTempo}
      />
    </div>
  );

  const renderSearchTab = (simpleMode = false): ReactElement => (
    <SearchBrowserTab
      simpleMode={simpleMode}
      onQueryChange={simpleMode ? () => setSimpleBarChip('todos') : undefined}
      onLoadToDeck={handleLoadToDeck}
      onAddToQueue={(tracks) => {
        queueEngineRef.current.enqueueMany(tracks, 'user');
        libraryStore.setQueue(queueEngineRef.current.getQueue());
      }}
      onPlayNow={(tracks) => {
        if (simpleMode) {
          void handleSimplePlayNow(tracks);
          return;
        }
        void (async () => {
          const [first, ...rest] = tracks;
          if (!first) return;
          const decksNow = useDeckStore.getState().decks;
          const deck: DeckId = !decksNow.A.playing ? 'A' : !decksNow.B.playing ? 'B' : 'A';
          if (rest.length > 0) queueEngineRef.current.enqueueMany(rest, 'user');
          libraryStore.setQueue(queueEngineRef.current.getQueue());
          await handleLoadToDeck(deck, first);
          if (!useDeckStore.getState().decks[deck].error) await handleTogglePlay(deck);
        })();
      }}
      onPlayNextInQueue={handlePlayNextInQueue}
      onCuePreview={handleCuePreview}
      crates={crates}
      onAddToCrate={async (crateId, track) => {
        await window.tubedeckAPI?.addTrackToCrate(crateId, track);
        const res = await window.tubedeckAPI?.listCrates();
        if (res?.success) setCrates(res.data);
      }}
    />
  );

  const renderLocalTab = (simpleMode = false): ReactElement => (
    <LocalLibraryTab
      simpleMode={simpleMode}
      onPickFiles={async () => {
        const res = await window.tubedeckAPI?.pickLocalFiles();
        if (res?.success) {
          libraryStore.setLocalLibrary(res.data.folders, res.data.tracks);
        }
      }}
      onPickFolder={async () => {
        const res = await window.tubedeckAPI?.pickLocalFolder();
        if (res?.success) {
          libraryStore.setLocalLibrary(res.data.folders, res.data.tracks);
        }
      }}
      onRemoveFolder={async (folderPath) => {
        const res = await window.tubedeckAPI?.removeLocalFolder(folderPath);
        if (res?.success) {
          libraryStore.setLocalLibrary(res.data.folders, res.data.tracks);
        }
      }}
      onSaveFolder={async (folderPath) => {
        const res = await window.tubedeckAPI?.addLocalFolderPath(folderPath);
        if (res?.success) {
          libraryStore.setLocalLibrary(res.data.folders, res.data.tracks);
        }
      }}
      onLoadToDeck={handleLoadToDeck}
      onPlayNow={(track) => void handleSimplePlayNow([track])}
      onAddToQueue={(tracks) => {
        queueEngineRef.current.enqueueMany(tracks, 'local');
        libraryStore.setQueue(queueEngineRef.current.getQueue());
      }}
      onPlayNextInQueue={handlePlayNextInQueue}
      onCuePreview={handleCuePreview}
    />
  );

  const renderRequestsTab = (): ReactElement => (
    <RequestsTab
      onApprove={async (req) => {
        const outcome = await requestBridge.approve(req);
        const cand = currentCandidate(req);
        const who = tableLabel(req.table);
        useSongRequestStore
          .getState()
          .setNote(
            outcome === 'queued'
              ? `${who}: "${cand?.title ?? req.query}" va a la cola.`
              : outcome === 'already-played'
                ? `${who}: esa canción sonó hace menos de una hora. Se rechazó.`
                : outcome === 'already-queued'
                  ? `${who}: esa canción ya estaba en la cola. Se rechazó.`
                  : `${who}: no se pudo aprobar el pedido.`
          );
      }}
      onNextVersion={(req) => requestBridge.nextCandidate(req)}
      onReject={async (req, reason) => {
        await requestBridge.reject(req, reason);
        useSongRequestStore.getState().setNote(null);
      }}
      conflictFor={(req) => {
        const cand = currentCandidate(req);
        const conflict = cand ? queueEngineRef.current.requestConflict(cand) : null;
        return conflict === 'queued'
          ? 'Ya está en la cola'
          : conflict === 'played'
            ? 'Sonó hace menos de una hora'
            : null;
      }}
      tableCountFor={(table) => requestBridge.countsFor(table).table}
      onToggleAutoApprove={async (enabled) => {
        const res = await window.tubedeckAPI?.setRequestPrefs({ autoApprove: enabled });
        if (res?.success) useSongRequestStore.getState().setSnapshot(res.data);
      }}
      onOpenSettings={() => setSettingsDrawerOpen(true)}
    />
  );

  const renderQueueTab = (simpleMode = false): ReactElement => (
    <QueueTab
      simpleMode={simpleMode}
      hideTitle={simpleMode || showRequestsTab}
      expanded={!simpleMode && queueExpanded}
      onToggleExpand={!simpleMode ? () => setQueueExpanded((v) => !v) : undefined}
      pulsoSlot={!simpleMode ? <PulsoControl compact /> : undefined}
      onLoadFromQueue={async (deck, queueId) => {
        const item = queueEngineRef.current.dequeueById(queueId);
        if (!item) return;
        libraryStore.setQueue(queueEngineRef.current.getQueue());
        await handleLoadToDeck(deck, item.track);
      }}
      onReorderQueue={(from, to) => {
        queueEngineRef.current.reorder(from, to);
        libraryStore.setQueue(queueEngineRef.current.getQueue());
      }}
      onMoveToNext={(queueId) => {
        promoteQueueItemToNext(queueId);
      }}
      onRemoveQueueItem={(queueId) => {
        const removed = queueEngineRef.current.removeByUser(queueId);
        if (removed) {
          libraryStore.setAutomixStatusNote(`Quitada "${removed.track.title}": no volverá a sugerirse en esta sesión.`);
        }
        libraryStore.setQueue(queueEngineRef.current.getQueue());
      }}
      onOpenTasteSetup={() => {
        setTasteSetupFirstRun(false);
        setTasteSetupOpen(true);
      }}
      onTrackFeedback={(queueId, signal) => {
        const item = queueEngineRef.current.getQueue().find((q) => q.queueId === queueId);
        if (!item) return;
        sendFeedback(item.track, signal);
        if (signal !== 'like') queueEngineRef.current.invalidateRadioPool();
        if (signal === 'dislike') {
          queueEngineRef.current.remove(queueId);
          libraryStore.setAutomixStatusNote(
            `Quitada "${item.track.title}". La radio pondrá menos canciones así.`
          );
        } else if (signal === 'block-channel') {
          const channel = item.track.channel;
          for (const q of queueEngineRef.current.getQueue()) {
            if (q.source === 'youtube-radio' && q.track.channel === channel) {
              queueEngineRef.current.remove(q.queueId);
            }
          }
          libraryStore.setAutomixStatusNote(`No se recomendará más ${channel}.`);
        } else {
          libraryStore.setAutomixStatusNote(`Anotado: te gusta "${item.track.title}".`);
        }
        libraryStore.setQueue(queueEngineRef.current.getQueue());
      }}
      onClearQueue={() => {
        queueEngineRef.current.clear();
        libraryStore.setQueue(queueEngineRef.current.getQueue());
        libraryStore.setAutomixStatusNote('Cola limpiada por completo.');
      }}
      onInterleaveQueue={() => {
        queueEngineRef.current.interleaveBySource();
        libraryStore.setQueue(queueEngineRef.current.getQueue());
        libraryStore.setAutomixStatusNote('Cola intercalada entre Local y YouTube.');
      }}
      onToggleAutomix={(enabled) => {
        libraryStore.setAutomixEnabled(enabled);
        libraryStore.setAutomixStatusNote(null);
      }}
      onToggleAutoRadio={(enabled) => {
        libraryStore.setAutoRadioEnabled(enabled);
      }}
      onFadeTypeChange={(ft) => libraryStore.setAutomixFadeType(ft)}
      onFadeDurationChange={(sec) => libraryStore.setAutomixFadeDurationSec(sec)}
      onPreloadModeChange={(mode) => libraryStore.setPreloadMode(mode)}
      onFetchSuggestionsNow={async () => {
        const activeDeck: DeckId = useMixerStore.getState().crossfader <= 0.5 ? 'A' : 'B';
        const seedTrack =
          useDeckStore.getState().decks[activeDeck].track ??
          useDeckStore.getState().decks[activeDeck === 'A' ? 'B' : 'A'].track;
        if (!seedTrack || !window.tubedeckAPI) {
          libraryStore.setAutomixStatusNote(
            simpleMode
              ? 'Pon primero una canción para pedir recomendaciones.'
              : 'Carga primero una pista en Deck A o B para pedir recomendaciones.'
          );
          return;
        }
        const existingIds = [
          seedTrack.videoId,
          ...queueEngineRef.current.getQueue().map((q) => q.track.videoId),
          ...queueEngineRef.current.getDismissedVideoIds()
        ];
        const res = await (window.tubedeckAPI.getRecommendedTracks
          ? window.tubedeckAPI.getRecommendedTracks(seedTrack.videoId, existingIds, seedTrack.title)
          : window.tubedeckAPI.getRelatedTracks(seedTrack.videoId, existingIds));
        const fresh = res.success ? queueEngineRef.current.filterFreshSuggestions(res.data) : [];
        if (fresh.length > 0) {
          queueEngineRef.current.enqueueMany(fresh.slice(0, 3), 'youtube-radio');
          libraryStore.setQueue(queueEngineRef.current.getQueue());
          libraryStore.setAutomixStatusNote(
            `Se agregaron ${Math.min(3, fresh.length)} canciones recomendadas.`
          );
        } else if (res.success) {
          libraryStore.setAutomixStatusNote('No hay sugerencias nuevas por ahora: prueba con otra canción sonando.');
        }
      }}
    />
  );

  const upd = settings.updaterStatus;
  const nextQueuedItem = libraryStore.queue[0] ?? null;
  const frameEnabled = Boolean(
    settings.overlayConfig.frame?.enabled && settings.overlayConfig.frame.preset !== 'none'
  );
  const activeTabIndex = Math.max(
    0,
    BROWSER_TABS.findIndex((t) => t.id === activeTab)
  );

  return (
    <div className="flex h-screen w-screen flex-col gap-2 bg-ground p-2 text-ink">
      <audio ref={masterSinkAudioRef} className="hidden" />
      <audio ref={cueSinkAudioRef} className="hidden" />
      <audio
        ref={cuePreviewAudioRef}
        onEnded={() => stopCuePreview()}
        className="hidden"
      />

      {/* Top Pro Hardware Obsidian Header Bar */}
      <header className="app-titlebar flex h-10 shrink-0 items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-surface px-3 text-xs">
        <div className="flex shrink-0 items-center gap-2">
          <PulseBrandMark className="h-5 w-5" />
          <span className="text-[13px] font-bold tracking-tight text-ink">Proyecta</span>
          <span className="rounded border border-white/[0.06] bg-ground px-1.5 py-0.5 font-mono-tabular text-[10px] text-muted">
            v{__APP_VERSION__}
          </span>

          <div
            role="radiogroup"
            aria-label="Vista"
            className="flex items-center gap-0.5 rounded-md border border-white/[0.06] bg-ground p-0.5"
          >
            <span className="px-1.5 text-[10px] font-semibold text-faint">Vista:</span>
            {(
              [
                ['dj', 'DJ'],
                ['simple', 'Sencilla']
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                ref={(el) => {
                  viewModeRadioRefs.current[mode] = el;
                }}
                type="button"
                role="radio"
                aria-checked={viewMode === mode}
                tabIndex={viewMode === mode ? 0 : -1}
                onClick={() => handleViewModeChange(mode)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'ArrowLeft' ||
                    e.key === 'ArrowRight' ||
                    e.key === 'ArrowUp' ||
                    e.key === 'ArrowDown'
                  ) {
                    e.preventDefault();
                    const next: BoothViewMode = viewMode === 'dj' ? 'simple' : 'dj';
                    handleViewModeChange(next);
                    viewModeRadioRefs.current[next]?.focus();
                  }
                }}
                className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors duration-150 cursor-pointer ${viewMode === mode
                    ? 'bg-raised-2 text-ink ring-1 ring-white/[0.12]'
                    : 'text-muted hover:text-ink-soft'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          {viewMode === 'dj' ? (
            <select
              aria-label="Calidad Video Global"
              value={settings.videoQuality}
              onChange={(e) => handleVideoQualityChange(e.target.value as VideoQualityPreference)}
              title="Calidad de video YouTube global (Auto evita congelamientos)"
              className="rounded border border-white/[0.06] bg-ground px-2 py-1 text-[10px] text-ink focus:border-white/25 focus:outline-none cursor-pointer"
            >
              <option value="auto">Video Auto (Fluido 720p)</option>
              <option value="720p">720p HD</option>
              <option value="480p">480p Ligero</option>
              <option value="360p">360p Internet Lento</option>
              <option value="1080p">1080p Máxima</option>
            </select>
          ) : null}
        </div>

        {/* Center: Up Next banner + CUE preview stop + quality downgrade notice */}
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => upNextRef.current?.focus()}
            title="Ir al panel Siguiente"
            className="flex min-w-0 max-w-md items-center gap-1.5 rounded-md border border-white/[0.06] bg-ground px-2.5 py-1 text-[11px] hover:border-white/20 cursor-pointer"
          >
            <ArrowRight className="h-3 w-3 shrink-0 text-live" />
            <span className="shrink-0 font-semibold text-faint">Siguiente:</span>
            {nextQueuedItem ? (
              <>
                <span className="truncate font-semibold text-ink">
                  {cleanTrackTitleForOsd(nextQueuedItem.track.title)}
                </span>
                <span
                  className={`shrink-0 rounded border px-1 text-[10px] font-bold ${nextQueuedItem.track.source === 'local'
                      ? 'border-white/[0.1] bg-raised text-ink-soft'
                      : 'border-white/[0.08] bg-raised text-muted'
                    }`}
                >
                  {nextQueuedItem.track.source === 'local'
                    ? 'LOCAL'
                    : nextQueuedItem.source === 'youtube-radio'
                      ? 'RADIO'
                      : 'YT'}
                </span>
                <NextCountdown />
              </>
            ) : (
              <span className="truncate text-faint">
                {libraryStore.autoRadioEnabled ? 'Radio YT lista' : 'Cola vacía'}
              </span>
            )}
          </button>

          {libraryStore.previewingVideoId ? (
            <button
              type="button"
              onClick={stopCuePreview}
              className="inline-flex items-center gap-1 rounded border border-live/50 bg-live/15 px-2 py-0.5 text-[10px] font-semibold text-live cursor-pointer"
              title="Detener pre-escucha por audífonos"
            >
              <Headphones className="h-3 w-3" />
              Detener CUE
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>

        {/* Right: Live Badges + Notifications + Messages + Drawers */}
        <div className="flex shrink-0 items-center gap-1.5 text-[11px]">
          <AccountWarning />
          <NotificationsCenter
            networkStatus={network.status}
            onRecheckNetwork={network.recheck}
            slowNetwork={settings.slowNetworkDetected}
            avoidSlowYouTube={settings.avoidSlowYouTube}
            onToggleAvoidSlowYouTube={(enabled) => {
              settings.setAvoidSlowYouTube(enabled);
              if (enabled) {
                settings.addSyncDegradation({
                  videoId: 'automix',
                  title: 'Automix',
                  reason: 'local-recommended',
                  detail: 'Automix cambiado a música local por red lenta'
                });
              } else {
                settings.setSlowNetworkDetected(false);
              }
            }}
            onDismissSlowNetwork={() => settings.setSlowNetworkDetected(false)}
            ytStatus={ytAccess.status}
            ytBusy={ytAccess.busy}
            onConnectYouTube={() => void ytAccess.connect()}
            onRecheckYouTube={() => void ytAccess.recheck()}
            qualityNotice={settings.qualityNotice}
            onDismissQualityNotice={() => settings.setQualityNotice(null)}
            degradationLog={settings.syncDegradationLog}
            onClearDegradationLog={() => settings.clearSyncDegradationLog()}
          />
          <MessagesCenter />
          {remoteLock ? (
            <span
              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-ground px-2 text-[11px] font-medium text-muted"
              title="Control remoto desde la caja bloqueado"
            >
              <Lock className="h-3 w-3 text-ink-soft" aria-hidden="true" />
              <span className="hidden xl:inline">Control bloqueado</span>
            </span>
          ) : null}
          {viewMode === 'dj' ? (
            <>
              <RecordButton
                recording={recording}
                getElapsedSec={getRecordingElapsed}
                onStart={(kind) => void handleStartRecording(kind)}
                onStop={() => void handleStopRecording()}
                lastSavedPath={recordingSavedPath}
                onReveal={(p) => void window.tubedeckAPI.revealMixRecording(p)}
                onDismissSaved={() => {
                  setRecordingSavedPath(null);
                  setRecordingError(null);
                }}
                error={recordingError}
              />
              <span
                className={`hidden xl:inline-flex items-center gap-1 rounded border border-white/[0.06] px-2 py-0.5 font-semibold ${libraryStore.automixEnabled
                    ? 'bg-live/15 text-live'
                    : 'bg-ground text-faint'
                  }`}
              >
                <Sparkles className="h-3 w-3" />
                Automix
              </span>

              <span
                className={`hidden xl:inline-flex items-center gap-1 rounded border border-white/[0.06] px-2 py-0.5 font-semibold ${libraryStore.autoRadioEnabled
                    ? 'bg-raised text-ink-soft'
                    : 'bg-ground text-faint'
                  }`}
              >
                <Radio className="h-3 w-3" />
                Radio
              </span>
            </>
          ) : null}

          <span
            className={`inline-flex items-center gap-1 rounded border border-white/[0.06] px-2 py-0.5 font-semibold ${settings.outputOpen
                ? 'bg-live/15 text-live'
                : 'bg-ground text-faint'
              }`}
          >
            <Monitor className="h-3 w-3" />
            {settings.outputOpen ? 'P2 LIVE' : 'P2 OFF'}
          </span>

          {upd?.state === 'available' || upd?.state === 'downloaded' ? (
            <button
              type="button"
              onClick={() => {
                setFramesDrawerOpen(false);
                setSettingsDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded border border-live/60 bg-live/15 px-2 py-1 font-semibold text-live cursor-pointer"
            >
              <CloudDownload className="h-3 w-3" />
              {upd.state === 'downloaded'
                ? `Instalar v${upd.availableVersion}`
                : `v${upd.availableVersion}`}
            </button>
          ) : null}

          {viewMode === 'dj' ? (
            <>
              <button
                type="button"
                aria-label="Mostrar Atajos"
                aria-pressed={settings.showHotkeys}
                onClick={() => settings.setShowHotkeys(!settings.showHotkeys)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-semibold cursor-pointer ${settings.showHotkeys
                    ? 'border-white/30 bg-raised-2 text-ink'
                    : 'border-white/[0.06] bg-ground text-muted hover:text-ink'
                  }`}
                title="Mostrar/ocultar teclas rápidas sobre los controles"
              >
                <Keyboard className="h-3.5 w-3.5" />
                KEYS
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettingsDrawerOpen(false);
                  setFramesDrawerOpen((v) => !v);
                }}
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-semibold cursor-pointer ${framesDrawerOpen || frameEnabled
                    ? 'border-white/30 bg-raised-2 text-ink'
                    : 'border-white/[0.06] bg-ground text-muted hover:text-ink'
                  }`}
              >
                <Frame className="h-3.5 w-3.5" />
                Marcos
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="inline-flex items-center gap-1 rounded border border-white/[0.06] bg-ground px-2.5 py-1 font-semibold text-muted hover:border-white/20 hover:text-ink cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Guía
          </button>

          <button
            type="button"
            onClick={() => {
              setFramesDrawerOpen(false);
              setSettingsDrawerOpen((v) => !v);
            }}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-semibold cursor-pointer ${settingsDrawerOpen
                ? 'border-white/30 bg-raised-2 text-ink'
                : 'border-white/[0.06] bg-ground text-muted hover:text-ink'
              }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            Ajustes
          </button>
        </div>
      </header>

      {trackDropTarget ? (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-raised-2/95 px-4 py-1.5 text-xs font-semibold shadow-lg">
          {trackDropTarget === 'queue' ? (
            <span className="text-ink">Soltar para agregar a la cola</span>
          ) : (
            <span className={trackDropTarget === 'A' ? 'text-deck-a' : 'text-deck-b'}>
              Soltar para cargar en el Deck {trackDropTarget}
            </span>
          )}
        </div>
      ) : null}

      {/* Cabin (decks, video, FX, mixer). Stage stays mounted offscreen in Simple mode so masterCanvasRef never unmounts. */}
      <div
        aria-hidden={viewMode === 'simple'}
        className={
          viewMode === 'simple'
            ? 'pointer-events-none fixed bottom-0 right-0 h-px w-px overflow-hidden opacity-[0.001]'
            : `flex min-h-0 flex-col gap-2 overflow-y-auto ${dockHeight === null ? '' : 'flex-1'}`
        }
      >
        {/* Stage: Preview A | program on air | Preview B (the broadcast switcher) */}
        {renderVideoPanel(
          'stage',
          viewMode === 'dj'
            ? {
              left: (
                <RundownColumn
                  title="Anteriores"
                  emptyText="Aquí aparecerá lo que ya sonó."
                  numbering="previous"
                  tracks={recentOnAir
                    .filter((t) => t.videoId !== deckATrackId && t.videoId !== deckBTrackId)
                    .slice(0, 2)}
                  onLoadToDeck={(d, t) => void handleLoadToDeck(d, t)}
                />
              ),
              right: (
                <RundownColumn
                  title="Siguientes"
                  emptyText={libraryStore.autoRadioEnabled ? 'La Radio llenará la cola.' : 'La cola está vacía.'}
                  align="end"
                  tracks={libraryStore.queue.slice(0, 2).map((q) => q.track)}
                  onLoadToDeck={(d, t) => void handleLoadToDeck(d, t)}
                  onRemove={(_t, idx) => {
                    const item = libraryStore.queue[idx];
                    if (!item) return;
                    const removed = queueEngineRef.current.removeByUser(item.queueId);
                    libraryStore.setQueue(queueEngineRef.current.getQueue());
                    if (removed) {
                      libraryStore.setAutomixStatusNote(`Quitada "${removed.track.title}": no volverá a sugerirse en esta sesión.`);
                    }
                  }}
                />
              )
            }
            : undefined
        )}

        {/* Decks with their platters either side of the mixer */}
        <div className={viewMode === 'simple' ? 'hidden' : 'grid grid-cols-[minmax(0,1fr)_minmax(540px,31%)_minmax(0,1fr)] gap-2'}>
          {renderDeck('A')}
          <MixerCenter
            topSlot={renderVideoPanel('controls')}
            phaseMeter={<PhaseMeter getTrackTime={getDeckTrackTime} />}
            showHotkeys={settings.showHotkeys}
            onTrimChange={async (d, v) => {
              const { dsp } = await ensureAudioInitialized();
              dsp.setTrim(d, v);
              mixerStore.setChannelPatch(d, { trim: v });
            }}
            onEqChange={async (d, b: EqBand, db) => {
              const { dsp } = await ensureAudioInitialized();
              resetActivePulsoTransitionDsp(dsp, true);
              dsp.setEq(d, b, db);
              mixerStore.setEqValue(d, b, db);
            }}
            onEqKillToggle={async (d, b: EqBand, kill) => {
              const { dsp } = await ensureAudioInitialized();
              resetActivePulsoTransitionDsp(dsp, true);
              dsp.setEqKill(d, b, kill);
              mixerStore.setEqKill(d, b, kill);
            }}
            onColorFilterChange={async (d, a) => {
              const { dsp } = await ensureAudioInitialized();
              resetActivePulsoTransitionDsp(dsp, true);
              dsp.setColorFilter(d, a);
              mixerStore.setChannelPatch(d, { colorFilter: a });
            }}
            onFaderChange={async (d, level, manual = false) => {
              const mixerSnap = useMixerStore.getState();
              const prevFader = mixerSnap.channels[d].fader;
              const { dsp, decks, cueCtrls } = await ensureAudioInitialized();
              dsp.setChannelFader(d, level);
              mixerStore.setChannelPatch(d, { fader: level });
              const deckSt = useDeckStore.getState().decks[d];
              const action = evaluateFaderStart({
                faderStartEnabled: mixerSnap.faderStart,
                manual,
                prevFader,
                nextFader: level,
                hasTrack: Boolean(deckSt.track) && !deckSt.loading && !deckSt.error,
                isPlaying: !decks[d].isPaused()
              });
              if (action === 'play') {
                cueCtrls[d].cancelCuePreview();
                await decks[d].play();
                setDeckPatch(d, { playing: true });
              } else if (action === 'cue-pause') {
                decks[d].pause();
                const cueSec = cueCtrls[d].getMainCueSec();
                await decks[d].seek(cueSec);
                setDeckPatch(d, { playing: false, currentTimeSec: cueSec });
              }
            }}
            onCrossfaderChange={async (pos, curve: CrossfaderCurve) => {
              cancelAutoCrossfade();
              const { dsp } = await ensureAudioInitialized();
              dsp.setCrossfader(pos, curve);
              mixerStore.setCrossfader(pos);
              mixerStore.setCrossfaderCurve(curve);
            }}
            onMasterGainChange={async (level) => {
              const { dsp } = await ensureAudioInitialized();
              dsp.setMasterGain(level);
              mixerStore.setMasterGain(level);
            }}
            onCueMixChange={async (blend) => {
              const { dsp } = await ensureAudioInitialized();
              dsp.setCueMix(blend);
              mixerStore.setCueMix(blend);
            }}
            onCueGainChange={async (level) => {
              const { dsp } = await ensureAudioInitialized();
              dsp.setCueGain(level);
              mixerStore.setCueGain(level);
            }}
            getVuLevel={(target) => dspRef.current?.readVuLevel(target) ?? 0}
            getStereoVuLevels={(target) => dspRef.current?.readStereoVuLevels(target) ?? [0, 0]}
            onAutoMixSwitch={() => {
              const target: DeckId = useMixerStore.getState().crossfader <= 0.5 ? 'B' : 'A';
              const lib = useLibraryStore.getState();
              void startUnifiedCrossfade(
                target,
                lib.automixFadeDurationSec,
                lib.automixFadeType,
                true
              );
            }}
            onToggleAutoGain={(enabled) => {
              mixerStore.setAutoGainEnabled(enabled);
              if (!enabled) {
                dspRef.current?.setDeckAutoGain('A', 1);
                dspRef.current?.setDeckAutoGain('B', 1);
                setDeckPatch('A', { autoGainDb: 0 });
                setDeckPatch('B', { autoGainDb: 0 });
              }
            }}
            videoLinked={settings.videoMode === 'linked'}
            onToggleVideoLinked={(linked) =>
              settings.setVideoMode(linked ? 'linked' : 'independent')
            }
          />

          {renderDeck('B')}
        </div>

      </div>

      {/* Drag handle between cabin and browser dock */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Redimensionar navegador"
        aria-valuenow={dockHeight ?? undefined}
        tabIndex={0}
        title="Arrastra para cambiar el alto del navegador · doble clic para restablecer"
        onPointerDown={handleDockResizeStart}
        onDoubleClick={() => updateDockHeight(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const base = dockHeight ?? dockSectionRef.current?.offsetHeight ?? 280;
            updateDockHeight(base + (e.key === 'ArrowUp' ? 40 : -40));
          } else if (e.key === 'Home' || e.key === 'Escape') {
            updateDockHeight(null);
          }
        }}
        className={viewMode === 'simple' ? 'hidden' : 'group -my-1.5 flex h-2 shrink-0 cursor-row-resize items-center justify-center rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30'}
      >
        <span className="h-[3px] w-12 rounded-full bg-white/[0.08] transition-colors duration-150 group-hover:bg-white/30 group-focus-visible:bg-white/30" />
      </div>

      {/* Bottom Row: Browser tabs + persistent "Siguiente" (Up Next) column */}
      <section
        ref={dockSectionRef}
        style={dockHeight === null ? undefined : { height: dockHeight }}
        className={
          viewMode === 'simple'
            ? 'hidden'
            : `flex min-h-0 flex-col gap-2 rounded-xl border border-white/[0.06] bg-surface p-2.5 ${dockHeight === null ? 'min-h-[clamp(200px,34vh,260px)] flex-1 [@media(min-height:900px)]:min-h-[240px]' : 'shrink-0'
            }`
        }
      >
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(340px,38%)] gap-2.5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,35%)] 2xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className={`min-h-0 min-w-0 flex-col gap-2 ${queueExpanded ? 'hidden' : 'flex'}`}>
            <div className="flex items-center justify-between gap-2">
              <nav className="relative grid w-fit grid-cols-4 rounded-lg border border-white/[0.06] bg-ground p-0.5 text-xs">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0.5 left-0.5 rounded-md bg-raised-2 ring-1 ring-white/[0.12] transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]"
                  style={{
                    width: 'calc(25% - 1px)',
                    transform: `translateX(${activeTabIndex * 100}%)`
                  }}
                />
                {BROWSER_TABS.map(({ id, getLabel }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className={`relative z-10 whitespace-nowrap rounded-md px-3 py-1 font-semibold cursor-pointer ${activeTab === id ? 'text-ink' : 'text-muted hover:text-ink-soft'
                      }`}
                  >
                    {getLabel(libraryStore.localTracks.length, libraryStore.queue.length)}
                  </button>
                ))}
              </nav>
              <button
                type="button"
                onClick={() =>
                  updateDockHeight(dockHeight === null ? Math.round(window.innerHeight * 0.58) : null)
                }
                aria-pressed={dockHeight !== null}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.06] bg-ground px-2.5 py-1 text-[11px] font-medium text-muted transition-colors duration-150 hover:border-white/20 hover:text-ink cursor-pointer"
                title={dockHeight === null ? 'Dar más alto al navegador' : 'Volver a la cabina completa'}
              >
                {dockHeight === null ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
                {dockHeight === null ? 'Ampliar navegador' : 'Cabina completa'}
              </button>
            </div>

            <div className="flex-1 min-h-0">
              {viewMode === 'dj' && activeTab === 'search' ? renderSearchTab(false) : null}

              {viewMode === 'dj' && activeTab === 'local' ? renderLocalTab(false) : null}

              {viewMode === 'dj' && activeTab === 'suggest' ? (
                <SuggestionsTab
                  onLoadToDeck={handleLoadToDeck}
                  onAddToQueue={(tracks) => {
                    queueEngineRef.current.enqueueMany(tracks, 'user');
                    libraryStore.setQueue(queueEngineRef.current.getQueue());
                  }}
                  onPlayNextInQueue={handlePlayNextInQueue}
                  onCuePreview={handleCuePreview}
                />
              ) : null}

              {viewMode === 'dj' && activeTab === 'history' ? (
                <HistoryAndCratesTab
                  activeSessionId={activeSessionId}
                  onNewSession={async (title) => {
                    const res = await window.tubedeckAPI?.startSession(title);
                    if (res?.success) {
                      activeSessionIdRef.current = res.data.id;
                      setActiveSessionId(res.data.id);
                    }
                  }}
                  onEndActiveSession={async () => {
                    if (!activeSessionIdRef.current) return;
                    await window.tubedeckAPI?.endSession(activeSessionIdRef.current);
                    activeSessionIdRef.current = null;
                    setActiveSessionId(null);
                  }}
                  onAddTracksToQueue={(tracks) => {
                    queueEngineRef.current.enqueueMany(tracks, 'user');
                    libraryStore.setQueue(queueEngineRef.current.getQueue());
                    upNextRef.current?.focus();
                  }}
                  onLoadToDeck={handleLoadToDeck}
                  crates={crates}
                  onRefreshCrates={async () => {
                    const res = await window.tubedeckAPI?.listCrates();
                    if (res?.success) setCrates(res.data);
                  }}
                  onStartBatchDownload={async (sessionId, format) => {
                    const res = await window.tubedeckAPI?.startBatchDownload(sessionId, format);
                    if (res?.success && res.data) {
                      libraryStore.setBatchDownload(res.data);
                    }
                  }}
                  onCancelBatchDownload={async () => {
                    await window.tubedeckAPI?.cancelBatchDownload();
                  }}
                />
              ) : null}
            </div>
          </div>

          <aside
            ref={upNextRef}
            {...trackDropProps('queue')}
            tabIndex={-1}
            aria-label="Siguiente"
            className={`flex min-h-0 min-w-0 flex-col rounded-lg focus:outline-none focus-visible:ring-1 focus-visible:ring-white/25 ${queueExpanded ? 'col-span-2' : ''}`}
          >
            {showRequestsTab ? (
              <div role="tablist" aria-label="Siguiente y pedidos" className="mb-2 flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  role="tab"
                  aria-selected={upNextTab === 'queue'}
                  onClick={() => setUpNextTab('queue')}
                  className={`rounded-md px-2 py-1 text-sm font-semibold transition-colors duration-150 cursor-pointer ${upNextTab === 'queue' ? 'text-ink' : 'text-muted hover:text-ink'
                    }`}
                >
                  Siguiente
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={upNextTab === 'requests'}
                  aria-label={pendingRequests > 0 ? `Pedidos: ${pendingRequests} por aprobar` : 'Pedidos'}
                  onClick={() => setUpNextTab('requests')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold transition-colors duration-150 cursor-pointer ${upNextTab === 'requests' ? 'text-ink' : 'text-muted hover:text-ink'
                    }`}
                >
                  Pedidos
                  {pendingRequests > 0 ? (
                    <span
                      className={`min-w-[18px] rounded-full bg-live px-1.5 text-center font-mono-tabular text-[10px] font-bold leading-[18px] text-ground ${upNextTab === 'requests' ? '' : 'animate-pulse motion-reduce:animate-none'
                        }`}
                    >
                      {pendingRequests}
                    </span>
                  ) : null}
                </button>
                {requestMode === 'cloud' && cloudConnection === 'offline' ? (
                  <span className="ml-auto truncate text-[10px] text-faint">Pedidos sin conexión</span>
                ) : null}
              </div>
            ) : null}
            {viewMode === 'dj' ? (
              showRequestsTab && upNextTab === 'requests' ? renderRequestsTab() : renderQueueTab(false)
            ) : null}
          </aside>
        </div>
      </section>

      {viewMode === 'simple' ? (
        <ConnectedSimpleBoothView
          outputOpen={settings.outputOpen}
          queueCount={libraryStore.queue.length}
          pendingRequestsCount={pendingRequests}
          activeBarChip={simpleBarChip}
          barChipBusy={simpleChipBusy}
          masterCanvasRef={masterCanvasRef}
          searchContent={renderSearchTab(true)}
          localContent={renderLocalTab(true)}
          queueContent={renderQueueTab(true)}
          requestsContent={renderRequestsTab()}
          onTogglePlayDeck={(deck) => void handleTogglePlay(deck)}
          onSeekDeck={(deck, timeSec) => void handleSeek(deck, timeSec)}
          onNextSong={() => void handleSimpleNextSong()}
          onMasterGainChange={(level) => void handleMasterGainChange(level)}
          onToggleOutputWindow={() => void handleToggleOutputWindow()}
          onRetryDeck={(deck) => void handleSimpleRetryDeck(deck)}
          onSelectBarChip={(chip) => void handleSelectBarChip(chip)}
          onLoadToDeck={handleLoadToDeck}
          onAddToQueue={(tracks) => {
            queueEngineRef.current.enqueueMany(tracks, 'user');
            libraryStore.setQueue(queueEngineRef.current.getQueue());
          }}
          onPlayNextInQueue={handlePlayNextInQueue}
          onPlayNow={(tracks) => void handleSimplePlayNow(tracks)}
          onNormalizeTempo={(d) => void handleNormalizeTempo(d)}
        />
      ) : null}

      {/* Slide-over Drawer: Marcos y Visuales */}
      {framesDrawerOpen ? (
        <div className="fixed inset-x-0 bottom-0 top-12 z-50 flex justify-end bg-black/70">
          <div
            className="flex-1"
            onClick={() => setFramesDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-label="Marcos y Visuales"
            aria-modal="true"
            className="animate-drawer-in flex h-full w-[440px] max-w-[95vw] flex-col border-l border-t border-white/[0.08] bg-surface shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] bg-surface px-4 py-3">
              <div className="flex items-center gap-2">
                <Frame className="h-4 w-4 text-muted" />
                <h2 className="text-sm font-bold text-ink">Marcos y Overlays en Vivo</h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar Marcos"
                onClick={() => setFramesDrawerOpen(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-raised px-2.5 py-1 text-xs font-medium text-ink-soft hover:bg-raised-2 hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Cerrar</span>
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3">
              <OverlayControls
                config={settings.overlayConfig}
                onChange={handleOverlayConfigChange}
              />
            </div>
          </aside>
        </div>
      ) : null}

      {/* Slide-over Drawer: Ajustes del Sistema */}
      {settingsDrawerOpen ? (
        <div className="fixed inset-x-0 bottom-0 top-12 z-50 flex justify-end bg-black/70">
          <div
            className="flex-1"
            onClick={() => setSettingsDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-label="Ajustes del Sistema"
            aria-modal="true"
            className="animate-drawer-in flex h-full w-[880px] max-w-[95vw] flex-col border-l border-t border-white/[0.08] bg-surface shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] bg-surface px-4 py-3">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-muted" />
                <h2 className="text-sm font-bold text-ink">
                  Ajustes
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar Ajustes"
                onClick={() => setSettingsDrawerOpen(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-raised px-2.5 py-1 text-xs font-medium text-ink-soft hover:bg-raised-2 hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Cerrar</span>
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3">
              <SettingsTab
                onRefreshAudioDevices={async () => {
                  await ensureAudioInitialized();
                  if (routerRef.current) {
                    settings.setAudioOutputs(await routerRef.current.enumerateOutputs());
                  }
                }}
                onSelectMasterDevice={async (id) => {
                  await ensureAudioInitialized();
                  await routerRef.current?.setMasterDevice(id);
                  settings.setMasterDeviceId(id);
                }}
                onSelectCueDevice={async (id) => {
                  await ensureAudioInitialized();
                  await routerRef.current?.setCueDevice(id);
                  settings.setCueDeviceId(id);
                }}
                onToggleMonoSplit={async (enabled) => {
                  await ensureAudioInitialized();
                  routerRef.current?.setMonoSplit(enabled);
                  settings.setMonoSplit(enabled);
                }}
                onEnsureYtDlp={async () => {
                  if (!window.tubedeckAPI) return;
                  settings.setYtDlpStatus({ ...settings.ytDlpStatus, downloading: true });
                  const res = await window.tubedeckAPI.ensureYtDlp();
                  if (res.success) {
                    settings.setYtDlpStatus(res.data);
                  } else {
                    settings.setYtDlpStatus({
                      available: false,
                      binaryPath: null,
                      downloading: false,
                      error: res.error
                    });
                  }
                }}
                onResolutionChange={(res) => {
                  settings.setOutputResolution(res);
                  if (res === '1080p') compositorRef.current?.setResolution(1920, 1080);
                  else compositorRef.current?.setResolution(1280, 720);
                }}
                onVideoQualityChange={handleVideoQualityChange}
                midiDevices={midiDevices}
                midiMappings={midiMappings}
                learningControlKey={learningControlKey}
                onInitMidi={async () => {
                  const devs = await midiEngineRef.current.init(handleMidiControl);
                  setMidiDevices(devs);
                }}
                onStartMidiLearn={(controlKey, mode: MidiLearnMode) => {
                  setLearningControlKey(controlKey);
                  midiEngineRef.current.startLearn(controlKey, mode, (learned) => {
                    setLearningControlKey(null);
                    void window.tubedeckAPI?.saveMidiMapping(learned).then((res) => {
                      if (res.success) {
                        void window.tubedeckAPI?.listMidiMappings().then((listRes) => {
                          if (listRes.success) {
                            setMidiMappings(listRes.data);
                            midiEngineRef.current.loadMappings(listRes.data);
                          }
                        });
                      }
                    });
                  });
                }}
                onDeleteMidiMapping={async (id) => {
                  await window.tubedeckAPI?.deleteMidiMapping(id);
                  const listRes = await window.tubedeckAPI?.listMidiMappings();
                  if (listRes?.success) {
                    setMidiMappings(listRes.data);
                    midiEngineRef.current.loadMappings(listRes.data);
                  }
                }}
                onCheckForUpdates={async () => {
                  const res = await window.tubedeckAPI?.checkForUpdates();
                  if (res?.success && res.data) {
                    settings.setUpdaterStatus(res.data);
                  }
                }}
                onDownloadUpdate={async () => {
                  const res = await window.tubedeckAPI?.downloadUpdate();
                  if (res?.success && res.data) {
                    settings.setUpdaterStatus(res.data);
                  }
                }}
                onInstallUpdate={async () => {
                  await window.tubedeckAPI?.installUpdate();
                }}
              />
            </div>
          </aside>
        </div>
      ) : null}

      {/* Modal: Guía Interactiva de Cabina */}
      <InteractiveGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />

      <TasteSetupModal
        open={tasteSetupOpen}
        firstRun={tasteSetupFirstRun}
        onClose={() => {
          setTasteSetupOpen(false);
          if (tasteSetupFirstRun) {
            void window.tubedeckAPI?.setSetting?.('tasteSetupDismissed', true);
          }
        }}
        onSaved={(seeds) => {
          queueEngineRef.current.invalidateRadioPool();
          useLibraryStore
            .getState()
            .setAutomixStatusNote(`Radio ajustada con ${seeds.length} canciones de referencia.`);
        }}
      />
    </div>
  );
}
