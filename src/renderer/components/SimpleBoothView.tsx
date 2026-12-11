import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject
} from 'react';
import {
  FolderOpen,
  Lightbulb,
  ListMusic,
  Loader2,
  Monitor,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  SkipForward,
  Volume2
} from 'lucide-react';
import type {
  HistoryTasteProfile,
  TasteSeedTrack,
  TasteSummary,
  YouTubeTrack
} from '../../shared/types';
import { genreOf } from '../dj/automix/genreOf';
import { cleanTrackTitleForOsd } from '../video/OverlayCompositor';
import { SimpleKaraokePanel } from './SimpleKaraokePanel';

export type BoothViewMode = 'dj' | 'simple';
export const VIEW_MODE_STORAGE_KEY = 'proyecta.viewMode';

export function readSavedViewMode(): BoothViewMode {
  try {
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'simple' ? 'simple' : 'dj';
  } catch {
    return 'dj';
  }
}

export function persistViewMode(mode: BoothViewMode): void {
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // storage unavailable: keep the choice for this session only
  }
}

export type SimpleBarChipId =
  | 'todos'
  | 'karaoke'
  | 'vallenato'
  | 'salsa'
  | 'reggaeton'
  | 'popular'
  | 'mas-tocadas'
  | (string & {});

export interface SimpleBarChip {
  id: SimpleBarChipId;
  label: string;
  query: string | null;
}

export const SIMPLE_BAR_CHIPS: ReadonlyArray<SimpleBarChip> = [
  { id: 'todos', label: 'Todos', query: null },
  { id: 'karaoke', label: 'Karaoke', query: 'karaoke en español' },
  { id: 'vallenato', label: 'Vallenato', query: 'vallenato exitos' },
  { id: 'salsa', label: 'Salsa', query: 'salsa clasica y romantica' },
  { id: 'reggaeton', label: 'Reggaeton', query: 'reggaeton exitos' },
  { id: 'popular', label: 'Popular/Despecho', query: 'musica popular despecho' },
  { id: 'mas-tocadas', label: 'Más tocadas', query: null }
];

const GENRE_CHIP_CATALOG: Record<string, SimpleBarChip> = {
  vallenato: { id: 'vallenato', label: 'Vallenato', query: 'vallenato exitos' },
  salsa: { id: 'salsa', label: 'Salsa', query: 'salsa clasica y romantica' },
  reggaeton: { id: 'reggaeton', label: 'Reggaeton', query: 'reggaeton exitos' },
  popular: { id: 'popular', label: 'Popular/Despecho', query: 'musica popular despecho' },
  merengue: { id: 'merengue', label: 'Merengue', query: 'merengue clasico y moderno' },
  bachata: { id: 'bachata', label: 'Bachata', query: 'bachata exitos' },
  cumbia: { id: 'cumbia', label: 'Cumbia', query: 'cumbia exitos' },
  'regional-mx': { id: 'regional-mx', label: 'Regional MX', query: 'musica regional mexicana exitos' },
  champeta: { id: 'champeta', label: 'Champeta', query: 'champeta exitos' },
  'rock-es': { id: 'rock-es', label: 'Rock en español', query: 'rock en español clasicos' },
  balada: { id: 'balada', label: 'Baladas', query: 'baladas en español exitos' },
  electronica: { id: 'electronica', label: 'Electrónica', query: 'musica electronica club' },
  'pop-latino': { id: 'pop-latino', label: 'Pop Latino', query: 'pop latino exitos' },
  'pop-anglo': { id: 'pop-anglo', label: 'Pop Anglo', query: 'pop hits en ingles' },
  'rap-hiphop': { id: 'rap-hiphop', label: 'Rap / Hip Hop', query: 'rap en español exitos' }
};

const FALLBACK_GENRE_ORDER = ['vallenato', 'salsa', 'reggaeton', 'popular'] as const;

export interface SimpleBarChipSource {
  tasteProfile?: HistoryTasteProfile | null;
  tasteSummary?: TasteSummary | null;
  seeds?: TasteSeedTrack[];
  recentTracks?: YouTubeTrack[];
}

/**
 * Builds the quick-filter chips for Vista Sencilla from configured seeds, liked artists
 * and play history, falling back to classic bar genres when no history exists yet.
 */
export function buildSimpleBarChips(source?: SimpleBarChipSource): SimpleBarChip[] {
  const scores = new Map<string, number>();
  const bump = (genre: string, weight: number): void => {
    if (!genre || genre === 'otros' || !(genre in GENRE_CHIP_CATALOG)) return;
    scores.set(genre, (scores.get(genre) ?? 0) + Math.max(0.5, weight));
  };

  for (const artist of source?.tasteSummary?.topArtists ?? []) {
    bump(genreOf({ title: artist.name, channel: artist.name }), Math.max(1, artist.score));
  }
  for (const seed of source?.seeds ?? []) {
    bump(genreOf({ title: seed.title, channel: seed.channel }), 3);
  }
  for (const ch of source?.tasteProfile?.topChannels ?? []) {
    bump(genreOf({ title: ch.name, channel: ch.name }), ch.count);
  }
  for (const kw of source?.tasteProfile?.topKeywords ?? []) {
    bump(genreOf({ title: kw.word, channel: '' }), kw.weight);
  }
  for (const t of source?.recentTracks ?? []) {
    bump(genreOf(t), 2);
  }

  const ranked = Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([g]) => g);

  const selected: string[] = [];
  for (const g of ranked) {
    if (selected.length >= 4) break;
    if (!selected.includes(g)) selected.push(g);
  }
  for (const g of FALLBACK_GENRE_ORDER) {
    if (selected.length >= 4) break;
    if (!selected.includes(g)) selected.push(g);
  }

  return [
    SIMPLE_BAR_CHIPS[0],
    SIMPLE_BAR_CHIPS[1],
    ...selected.map((g) => GENRE_CHIP_CATALOG[g]),
    SIMPLE_BAR_CHIPS[SIMPLE_BAR_CHIPS.length - 1]
  ];
}

export function formatSimpleClock(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '00:00';
  const clamped = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export interface SimpleBoothViewProps {
  activeTrack: YouTubeTrack | null;
  activePlaying: boolean;
  activeLoading: boolean;
  activeError: string | null;
  currentTimeSec: number;
  durationSec: number;
  originLabel: string | null;
  activeTempoDeviation?: {
    shifted: boolean;
    deltaPercentText: string;
    deltaBpmText: string | null;
    originalBpmText?: string | null;
  } | null;
  masterGain: number;
  outputOpen: boolean;
  queueCount: number;
  pendingRequestsCount: number;
  activeBarChip: SimpleBarChipId;
  barChips?: ReadonlyArray<SimpleBarChip>;
  barChipBusy?: boolean;
  masterCanvasRef: RefObject<HTMLCanvasElement | null>;
  previewSlot?: ReactNode;
  pulsoSlot?: ReactNode;
  searchContent: ReactNode;
  localContent: ReactNode;
  suggestionsContent?: ReactNode;
  queueContent: ReactNode;
  requestsContent: ReactNode;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onNextSong: () => void;
  onMasterGainChange: (level: number) => void;
  onToggleOutputWindow: () => void;
  onRetryActive: () => void;
  onSelectBarChip: (chip: SimpleBarChip) => void;
  onNormalizeActiveTempo?: () => void;
}

interface StageMirrorPreviewProps {
  masterCanvasRef: RefObject<HTMLCanvasElement | null>;
  activeTrack: YouTubeTrack | null;
  outputOpen: boolean;
}

function StageMirrorPreview({
  masterCanvasRef,
  activeTrack,
  outputOpen
}: StageMirrorPreviewProps): ReactElement {
  const mirrorRef = useRef<HTMLCanvasElement | null>(null);
  const [hasLiveFrame, setHasLiveFrame] = useState(false);

  useEffect(() => {
    let rafId = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (document.hidden || now - lastDraw < 32) return;
      const src = masterCanvasRef.current;
      const dst = mirrorRef.current;
      if (!src || !dst || src.width === 0 || src.height === 0) return;
      const ctx = dst.getContext('2d');
      if (!ctx) return;
      if (dst.width !== 320 || dst.height !== 180) {
        dst.width = 320;
        dst.height = 180;
      }
      try {
        ctx.drawImage(src, 0, 0, dst.width, dst.height);
        lastDraw = now;
        setHasLiveFrame((prev) => (prev ? prev : true));
      } catch {
        // Ignore transient WebGL/canvas draw errors
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [masterCanvasRef]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black ring-1 ring-white/[0.12]">
      {!hasLiveFrame && activeTrack?.thumbnailUrl ? (
        <img
          src={activeTrack.thumbnailUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-80"
        />
      ) : null}
      <canvas
        ref={mirrorRef}
        aria-label="Previa en vivo de Pantalla 2"
        className="relative h-full w-full object-contain"
      />
      <span
        className={`pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
          outputOpen ? 'bg-live/90 text-ground' : 'bg-black/75 text-ink-soft'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${outputOpen ? 'bg-danger' : 'bg-muted'}`}
          aria-hidden="true"
        />
        {outputOpen ? 'EN VIVO' : 'PREVIA'}
      </span>
    </div>
  );
}

/**
 * Simplified YouTube-style booth for waiters, cashiers and managers: zero DJ jargon,
 * clear "Sonando ahora" controls, bar quick-chips and a fixed "Qué sigue" column.
 */
export function SimpleBoothView({
  activeTrack,
  activePlaying,
  activeLoading,
  activeError,
  currentTimeSec,
  durationSec,
  originLabel,
  activeTempoDeviation,
  masterGain,
  outputOpen,
  queueCount,
  pendingRequestsCount,
  activeBarChip,
  barChips = SIMPLE_BAR_CHIPS,
  barChipBusy = false,
  masterCanvasRef,
  previewSlot,
  pulsoSlot,
  searchContent,
  localContent,
  suggestionsContent,
  queueContent,
  requestsContent,
  onTogglePlay,
  onSeek,
  onNextSong,
  onMasterGainChange,
  onToggleOutputWindow,
  onRetryActive,
  onSelectBarChip,
  onNormalizeActiveTempo
}: SimpleBoothViewProps): ReactElement {
  const [libraryTab, setLibraryTab] = useState<'youtube' | 'local' | 'suggestions'>('youtube');
  const [rightTab, setRightTab] = useState<'queue' | 'requests'>('queue');
  const idPrefix = useId();
  const youtubeTabRef = useRef<HTMLButtonElement | null>(null);
  const localTabRef = useRef<HTMLButtonElement | null>(null);
  const suggestionsTabRef = useRef<HTMLButtonElement | null>(null);
  const queueTabRef = useRef<HTMLButtonElement | null>(null);
  const requestsTabRef = useRef<HTMLButtonElement | null>(null);

  const effectiveDuration = Math.max(
    0,
    durationSec > 0 ? durationSec : activeTrack?.durationSec ?? 0
  );
  const sliderMax = Math.max(1, Math.round(effectiveDuration));
  const sliderVal = Math.min(sliderMax, Math.max(0, Math.round(currentTimeSec)));
  const cleanTitle = activeTrack ? cleanTrackTitleForOsd(activeTrack.title) || activeTrack.title : '';

  const onTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    activate: () => void,
    targetRef: RefObject<HTMLButtonElement | null>
  ): void => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      activate();
      targetRef.current?.focus();
    }
  };

  const onLibraryTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    prev: () => void,
    prevRef: RefObject<HTMLButtonElement | null>,
    next: () => void,
    nextRef: RefObject<HTMLButtonElement | null>
  ): void => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      prev();
      prevRef.current?.focus();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      next();
      nextRef.current?.focus();
    }
  };

  return (
    <main
      aria-label="Vista sencilla"
      className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,64fr)_minmax(310px,36fr)]"
    >
      {/* Left Column (~64%): Sonando ahora + Buscador/Sugeridas */}
      <div className="flex min-h-0 min-w-0 flex-col gap-3">
        {/* Card: Sonando ahora */}
        <section
          aria-label="Sonando ahora"
          className="flex shrink-0 flex-col gap-2.5 rounded-xl border border-white/[0.06] bg-surface p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  activePlaying ? 'bg-danger shadow-[0_0_8px_rgba(255,82,71,0.8)]' : 'bg-faint'
                }`}
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-ink">Sonando ahora</h2>
              {originLabel ? (
                <span className="rounded-full border border-white/[0.08] bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                  {originLabel}
                </span>
              ) : null}
            </div>
            {pulsoSlot ? <div className="flex items-center gap-2">{pulsoSlot}</div> : null}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="w-full shrink-0 sm:w-44 xl:w-60">
              {previewSlot ?? (
                <StageMirrorPreview
                  masterCanvasRef={masterCanvasRef}
                  activeTrack={activeTrack}
                  outputOpen={outputOpen}
                />
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="min-w-0">
                <p
                  className="truncate text-base font-semibold leading-snug text-ink xl:text-lg"
                  title={cleanTitle || 'Sin canción sonando'}
                >
                  {cleanTitle || 'Sin canción sonando'}
                </p>
                <p className="truncate text-xs text-muted">
                  {activeTrack
                    ? activeTrack.channel
                    : 'Elige una canción abajo o desde la cola'}
                </p>
                {activeTrack && activeTempoDeviation ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {activeTempoDeviation.originalBpmText ? (
                      <span className="rounded border border-white/[0.08] bg-ground px-1.5 py-0.5 font-mono-tabular text-[10px] text-ink-soft">
                        {activeTempoDeviation.originalBpmText}
                      </span>
                    ) : null}
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono-tabular text-[10px] ${
                        activeTempoDeviation.shifted
                          ? 'bg-deck-b/15 font-semibold text-ink'
                          : 'bg-raised text-muted'
                      }`}
                    >
                      Velocidad {activeTempoDeviation.deltaPercentText}
                      {activeTempoDeviation.deltaBpmText ? ` (${activeTempoDeviation.deltaBpmText})` : ''}
                    </span>
                    {onNormalizeActiveTempo ? (
                      <button
                        type="button"
                        disabled={!activeTempoDeviation.shifted}
                        onClick={onNormalizeActiveTempo}
                        className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-raised px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft hover:bg-raised-2 hover:text-ink disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                        Normalizar
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {activeLoading ? (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs text-live">
                  <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                  Cargando canción…
                </p>
              ) : null}

              {activeError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-xs text-danger-soft"
                >
                  <span className="min-w-0 flex-1 truncate">{activeError}</span>
                  <button
                    type="button"
                    onClick={onRetryActive}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.12] bg-raised px-2.5 py-1 font-semibold text-ink hover:bg-raised-2 cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Intentar otra versión
                  </button>
                </div>
              ) : null}

              {/* Seekable progress bar */}
              <div className="flex items-center gap-2">
                <span className="w-10 shrink-0 font-mono-tabular text-[11px] text-ink-soft">
                  {formatSimpleClock(currentTimeSec)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={sliderMax}
                  step={1}
                  value={sliderVal}
                  disabled={!activeTrack || effectiveDuration <= 0}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="Progreso de la canción"
                  className="min-w-0 flex-1 accent-live disabled:opacity-40 cursor-pointer"
                />
                <span className="w-10 shrink-0 text-right font-mono-tabular text-[11px] text-faint">
                  {formatSimpleClock(effectiveDuration)}
                </span>
              </div>

              {/* Primary action controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!activeTrack || activeLoading}
                  onClick={onTogglePlay}
                  aria-label={activePlaying ? 'Pausar' : 'Reproducir'}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-live px-3.5 text-xs font-bold text-ground transition-opacity duration-150 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  {activePlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5 fill-current" />
                      Pausar
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Reproducir
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNextSong}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/[0.08] bg-raised px-3 text-xs font-semibold text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink cursor-pointer"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Siguiente canción
                </button>

                <div className="flex min-w-[140px] flex-1 items-center gap-2 rounded-md border border-white/[0.06] bg-ground px-2.5 py-1.5">
                  <Volume2 className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={masterGain}
                    onChange={(e) => onMasterGainChange(Number(e.target.value))}
                    aria-label="Volumen"
                    className="min-w-0 flex-1 accent-ink-2 cursor-pointer"
                  />
                  <span className="w-8 shrink-0 text-right font-mono-tabular text-[11px] text-muted">
                    {Math.round(masterGain * 100)}%
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onToggleOutputWindow}
                  aria-pressed={outputOpen}
                  aria-label={outputOpen ? 'Cerrar Pantalla 2' : 'Abrir Pantalla 2'}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-3 text-xs font-bold transition-colors duration-150 cursor-pointer ${
                    outputOpen
                      ? 'border-live/60 bg-live/15 text-live hover:bg-live/25'
                      : 'border-white/[0.08] bg-raised text-ink-soft hover:bg-raised-2 hover:text-ink'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>Pantalla 2</span>
                  <span className="rounded bg-black/35 px-1.5 py-0.5 text-[10px] font-semibold">
                    {outputOpen ? 'En vivo' : 'Abrir'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Search, local files & suggestions area */}
        <section
          aria-label="Buscar música"
          className="flex min-h-0 flex-1 flex-col gap-2.5 rounded-xl border border-white/[0.06] bg-surface p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Origen de música"
              className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.06] bg-ground p-0.5"
            >
              <button
                ref={youtubeTabRef}
                id={`${idPrefix}-tab-youtube`}
                type="button"
                role="tab"
                aria-selected={libraryTab === 'youtube'}
                aria-controls={`${idPrefix}-panel-youtube`}
                tabIndex={libraryTab === 'youtube' ? 0 : -1}
                onClick={() => setLibraryTab('youtube')}
                onKeyDown={(e) =>
                  onLibraryTabKeyDown(
                    e,
                    () => setLibraryTab('suggestions'),
                    suggestionsTabRef,
                    () => setLibraryTab('local'),
                    localTabRef
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  libraryTab === 'youtube' ? 'bg-raised-2 text-ink' : 'text-muted hover:text-ink-soft'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                Buscar en YouTube
              </button>
              <button
                ref={localTabRef}
                id={`${idPrefix}-tab-local`}
                type="button"
                role="tab"
                aria-selected={libraryTab === 'local'}
                aria-controls={`${idPrefix}-panel-local`}
                tabIndex={libraryTab === 'local' ? 0 : -1}
                onClick={() => setLibraryTab('local')}
                onKeyDown={(e) =>
                  onLibraryTabKeyDown(
                    e,
                    () => setLibraryTab('youtube'),
                    youtubeTabRef,
                    () => setLibraryTab('suggestions'),
                    suggestionsTabRef
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  libraryTab === 'local' ? 'bg-raised-2 text-ink' : 'text-muted hover:text-ink-soft'
                }`}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Archivos del PC
              </button>
              <button
                ref={suggestionsTabRef}
                id={`${idPrefix}-tab-suggestions`}
                type="button"
                role="tab"
                aria-selected={libraryTab === 'suggestions'}
                aria-controls={`${idPrefix}-panel-suggestions`}
                tabIndex={libraryTab === 'suggestions' ? 0 : -1}
                onClick={() => setLibraryTab('suggestions')}
                onKeyDown={(e) =>
                  onLibraryTabKeyDown(
                    e,
                    () => setLibraryTab('local'),
                    localTabRef,
                    () => setLibraryTab('youtube'),
                    youtubeTabRef
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  libraryTab === 'suggestions' ? 'bg-raised-2 text-ink' : 'text-muted hover:text-ink-soft'
                }`}
              >
                <Lightbulb className="h-3.5 w-3.5" />
                Sugeridas
              </button>
            </div>
          </div>

          {libraryTab === 'youtube' ? (
            <div
              id={`${idPrefix}-panel-youtube`}
              role="tabpanel"
              aria-labelledby={`${idPrefix}-tab-youtube`}
              className="flex min-h-0 flex-1 flex-col gap-2.5"
            >
              <div
                role="group"
                aria-label="Géneros y listas rápidas"
                className="flex flex-wrap items-center gap-1.5"
              >
                {barChips.map((chip) => {
                  const selected = activeBarChip === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={barChipBusy}
                      aria-pressed={selected}
                      onClick={() => onSelectBarChip(chip)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                        selected
                          ? 'bg-ink text-ground'
                          : 'bg-raised text-ink-soft hover:bg-raised-2 hover:text-ink'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              <div className="min-h-0 flex-1">{searchContent}</div>
            </div>
          ) : libraryTab === 'local' ? (
            <div
              id={`${idPrefix}-panel-local`}
              role="tabpanel"
              aria-labelledby={`${idPrefix}-tab-local`}
              className="min-h-0 flex-1"
            >
              {localContent}
            </div>
          ) : (
            <div
              id={`${idPrefix}-panel-suggestions`}
              role="tabpanel"
              aria-labelledby={`${idPrefix}-tab-suggestions`}
              className="min-h-0 flex-1"
            >
              {suggestionsContent ?? (
                <p className="px-2 py-4 text-xs text-muted">
                  Las sugerencias aparecerán a medida que suene música.
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Right Column (~36%): Qué sigue */}
      <aside
        aria-label="Qué sigue"
        className="flex min-h-0 min-w-0 flex-col gap-2.5 rounded-xl border border-white/[0.06] bg-surface p-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">Qué sigue</h2>
          <div
            role="tablist"
            aria-label="Cola y pedidos"
            className="flex items-center gap-1 rounded-lg border border-white/[0.06] bg-ground p-0.5"
          >
            <button
              ref={queueTabRef}
              id={`${idPrefix}-tab-queue`}
              type="button"
              role="tab"
              aria-selected={rightTab === 'queue'}
              aria-controls={`${idPrefix}-panel-queue`}
              tabIndex={rightTab === 'queue' ? 0 : -1}
              onClick={() => setRightTab('queue')}
              onKeyDown={(e) => onTabKeyDown(e, () => setRightTab('requests'), requestsTabRef)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                rightTab === 'queue' ? 'bg-raised-2 text-ink' : 'text-muted hover:text-ink-soft'
              }`}
            >
              <ListMusic className="h-3.5 w-3.5" />
              En cola ({queueCount})
            </button>
            <button
              ref={requestsTabRef}
              id={`${idPrefix}-tab-requests`}
              type="button"
              role="tab"
              aria-selected={rightTab === 'requests'}
              aria-controls={`${idPrefix}-panel-requests`}
              tabIndex={rightTab === 'requests' ? 0 : -1}
              onClick={() => setRightTab('requests')}
              onKeyDown={(e) => onTabKeyDown(e, () => setRightTab('queue'), queueTabRef)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                rightTab === 'requests' ? 'bg-raised-2 text-ink' : 'text-muted hover:text-ink-soft'
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              Pedidos QR ({pendingRequestsCount})
            </button>
          </div>
        </div>

        <div
          id={`${idPrefix}-panel-${rightTab}`}
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-${rightTab}`}
          className="min-h-0 flex-1"
        >
          {rightTab === 'queue' ? queueContent : requestsContent}
        </div>

        <SimpleKaraokePanel />
      </aside>
    </main>
  );
}
