import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import type { YouTubeTrack } from '../../../src/shared/types';
import { App } from '../../../src/renderer/App';
import { LocalLibraryTab } from '../../../src/renderer/components/LocalLibraryTab';
import { QueueTab } from '../../../src/renderer/components/QueueTab';
import { SearchBrowserTab } from '../../../src/renderer/components/SearchBrowserTab';
import {
  SIMPLE_BAR_CHIPS,
  SimpleBoothView,
  VIEW_MODE_STORAGE_KEY,
  buildSimpleBarChips
} from '../../../src/renderer/components/SimpleBoothView';
import { SuggestionsTab } from '../../../src/renderer/components/SuggestionsTab';
import { useDeckStore } from '../../../src/renderer/store/useDeckStore';
import { useLibraryStore } from '../../../src/renderer/store/useLibraryStore';
import { useKaraokeStore, INITIAL_KARAOKE } from '../../../src/renderer/karaoke/useKaraokeStore';
import { useKaraokeAudioStore } from '../../../src/renderer/karaoke/karaokeAudio';
import { SimpleKaraokePanel } from '../../../src/renderer/components/SimpleKaraokePanel';
import { useMixerStore } from '../../../src/renderer/store/useMixerStore';

const TRACK_1: YouTubeTrack = {
  videoId: 'abc12345678',
  title: 'La Bicicleta (Video Oficial)',
  channel: 'Carlos Vives',
  durationSec: 228,
  thumbnailUrl: 'https://example.com/thumb1.jpg',
  isLive: false
};

const TRACK_2: YouTubeTrack = {
  videoId: 'def12345678',
  title: 'Cali Pachanguero (En Vivo)',
  channel: 'Grupo Niche',
  durationSec: 295,
  thumbnailUrl: 'https://example.com/thumb2.jpg',
  isLive: false
};

const LOCAL_TRACK: YouTubeTrack = {
  videoId: 'local_track_1',
  title: 'Tarde Lo Conocí',
  channel: 'Patricia Teherán',
  durationSec: 260,
  thumbnailUrl: '',
  isLive: false,
  source: 'local',
  localFilePath: 'D:\\Musica\\tarde.mp4',
  mediaKind: 'video'
};

const DJ_JARGON_TERMS = ['Pitch', 'EQ', 'PFL', 'Sync', 'Jog', 'Crossfader', 'Camelot'];

describe('SimpleBoothView and simpleMode components', () => {
  beforeEach(() => {
    localStorage.clear();
    useKaraokeStore.setState({ snapshot: INITIAL_KARAOKE, lyricsStatus: 'off' });
    useKaraokeAudioStore.setState({ pitch: { A: 0, B: 0 }, vocal: { A: false, B: false } });
    (globalThis as Record<string, unknown>).__APP_VERSION__ = '3.9.0';
    useLibraryStore.setState({
      searchInput: '',
      searchResults: [TRACK_1, TRACK_2],
      queue: [
        {
          queueId: 'q1',
          track: TRACK_2,
          status: 'pending',
          source: 'user'
        }
      ],
      localFolders: [],
      localTracks: [LOCAL_TRACK],
      playedVideoIds: [],
      recentOnAir: []
    });
    useDeckStore.setState((st) => ({
      decks: {
        A: { ...st.decks.A, track: TRACK_1, playing: true, durationSec: 228, currentTimeSec: 45, error: null },
        B: { ...st.decks.B, track: null, playing: false, durationSec: 0, currentTimeSec: 0, error: null }
      }
    }));
    useMixerStore.setState({ crossfader: 0, masterGain: 0.85 });
    (window as unknown as { tubedeckAPI?: unknown }).tubedeckAPI = undefined;
  });

  afterEach(() => {
    cleanup();
  });

  it('renders "Sonando ahora", "Poner ahora", "+ A la cola", "Siguiente canción", "Pantalla 2" and bar chips without DJ jargon', () => {
    const masterCanvasRef = createRef<HTMLCanvasElement | null>();
    const onNextSong = vi.fn();
    const onToggleOutputWindow = vi.fn();
    const onSelectBarChip = vi.fn();
    const onPlayNow = vi.fn();
    const onAddToQueue = vi.fn();

    const { container } = render(
      <SimpleBoothView
        activeTrack={TRACK_1}
        activePlaying={true}
        activeLoading={false}
        activeError={null}
        currentTimeSec={45}
        durationSec={228}
        originLabel="Pedido · Mesa 7"
        masterGain={0.85}
        outputOpen={false}
        queueCount={1}
        pendingRequestsCount={0}
        activeBarChip="todos"
        masterCanvasRef={masterCanvasRef}
        pulsoSlot={<span>Pulso listo</span>}
        searchContent={
          <SearchBrowserTab
            simpleMode
            onLoadToDeck={vi.fn()}
            onAddToQueue={onAddToQueue}
            onPlayNow={onPlayNow}
          />
        }
        localContent={
          <LocalLibraryTab
            simpleMode
            onPickFiles={vi.fn()}
            onPickFolder={vi.fn()}
            onRemoveFolder={vi.fn()}
            onLoadToDeck={vi.fn()}
            onAddToQueue={onAddToQueue}
            onPlayNextInQueue={vi.fn()}
            onPlayNow={(t) => onPlayNow([t])}
          />
        }
        queueContent={
          <QueueTab
            simpleMode
            hideTitle
            onLoadFromQueue={vi.fn()}
            onReorderQueue={vi.fn()}
            onMoveToNext={vi.fn()}
            onRemoveQueueItem={vi.fn()}
            onClearQueue={vi.fn()}
            onInterleaveQueue={vi.fn()}
            onToggleAutomix={vi.fn()}
            onToggleAutoRadio={vi.fn()}
            onFadeTypeChange={vi.fn()}
            onFadeDurationChange={vi.fn()}
            onPreloadModeChange={vi.fn()}
            onFetchSuggestionsNow={vi.fn()}
            onTrackFeedback={vi.fn()}
            onOpenTasteSetup={vi.fn()}
          />
        }
        requestsContent={<div>Pedidos</div>}
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onNextSong={onNextSong}
        onMasterGainChange={vi.fn()}
        onToggleOutputWindow={onToggleOutputWindow}
        onRetryActive={vi.fn()}
        onSelectBarChip={onSelectBarChip}
      />
    );

    expect(screen.getByText('Sonando ahora')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Karaoke en vista sencilla' })).toBeTruthy();
    expect(screen.getByText('Pedido · Mesa 7')).toBeTruthy();
    expect(screen.getByText('Pulso listo')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Poner ahora/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /A la cola/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Siguiente canción/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Pantalla 2/ })).toBeTruthy();

    for (const chip of SIMPLE_BAR_CHIPS) {
      expect(screen.getByRole('button', { name: chip.label })).toBeTruthy();
    }

    // No Deck A / Deck B / Crate / Automix curve controls in simple mode
    expect(screen.queryByRole('button', { name: /^A$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^B$/ })).toBeNull();
    expect(screen.queryByLabelText('Crate destino')).toBeNull();
    expect(screen.queryByLabelText('Estilo Automix')).toBeNull();

    // Zero DJ jargon anywhere in rendered SimpleBoothView
    const visibleText = container.textContent ?? '';
    for (const term of DJ_JARGON_TERMS) {
      expect(visibleText).not.toMatch(new RegExp(`\\b${term}\\b`, 'i'));
    }

    fireEvent.click(screen.getByRole('button', { name: /Siguiente canción/ }));
    expect(onNextSong).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Pantalla 2/ }));
    expect(onToggleOutputWindow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Vallenato' }));
    expect(onSelectBarChip).toHaveBeenCalledWith(expect.objectContaining({ id: 'vallenato' }));

    fireEvent.click(screen.getAllByRole('button', { name: /Poner ahora/ })[0]);
    expect(onPlayNow).toHaveBeenCalledWith([TRACK_1]);

    // Switch to local files sub-tab and verify simpleMode actions
    fireEvent.click(screen.getByRole('tab', { name: /Archivos del PC/ }));
    expect(screen.getByText('Tarde Lo Conocí')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cargar .* en el deck A/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Poner ahora: Tarde Lo Conocí/ }));
    expect(onPlayNow).toHaveBeenCalledWith([LOCAL_TRACK]);
  });

  it('sends simple karaoke controls to the audible deck, starts collapsed and expands lyric settings on demand', () => {
    useDeckStore.setState(st => ({ decks: { A: { ...st.decks.A, track: TRACK_1, playing: true }, B: { ...st.decks.B, track: TRACK_2, playing: true } } }));
    useMixerStore.setState(st => ({ crossfader: 0.4, channels: { A: { ...st.channels.A, fader: 0 }, B: { ...st.channels.B, fader: 1 } } }));
    useKaraokeStore.setState({
      lyrics: { has: true, offsetMs: 0 },
      lyricsStatus: 'synced',
      durationDiffSec: 5
    });
    const setKaraokeFlags = vi.fn();
    const setGuestPageSettings = vi.fn();
    (window as unknown as { tubedeckAPI: unknown }).tubedeckAPI = { setKaraokeFlags, setGuestPageSettings };
    render(<SimpleKaraokePanel />);

    // Starts collapsed with 4 compact actions immediately available
    const toggleBtn = screen.getByRole('button', { name: /Ajustes de letra/ });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Cine' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Subir tono' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sin voz' }));
    expect(useKaraokeAudioStore.getState().pitch).toEqual({ A: 0, B: 1 });
    expect(useKaraokeAudioStore.getState().vocal).toEqual({ A: false, B: true });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Letra' }));
    expect(setKaraokeFlags).toHaveBeenCalledWith({ lyrics: true });
    fireEvent.click(screen.getByRole('checkbox', { name: 'QR en P2' }));
    expect(setGuestPageSettings).toHaveBeenCalled();

    // Expanding reveals duration warning, "Ajustar a esta frase" and the 4 styles
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/La letra puede ir corrida/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ajustar a esta frase' })).toBeTruthy();
    for (const label of ['Clásico', 'Cine', 'Escenario', 'Compacto']) expect(screen.getByRole('button', { name: label })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cine' }));
    expect(useKaraokeStore.getState().lyricStyle.mode).toBe('cine');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cine' }), { key: 'ArrowRight' });
    expect(useKaraokeStore.getState().lyricStyle.mode).toBe('escenario');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Escenario' }));
  });

  it('preserves exact same master <canvas> and <audio> DOM nodes when toggling DJ <-> Sencilla in App', () => {
    const { container } = render(<App />);

    // Identify the master stage canvas (inside VideoPreviewBar stage) and hidden <audio> nodes
    const stageSection = screen.getByLabelText('Cabina de Video Master');
    const initialCanvas = stageSection.querySelector('canvas');
    expect(initialCanvas).not.toBeNull();

    const initialAudios = Array.from(container.querySelectorAll('audio'));
    expect(initialAudios).toHaveLength(3);

    // Switch to Vista Sencilla
    const simpleRadio = screen.getByRole('radio', { name: 'Sencilla' });
    fireEvent.click(simpleRadio);

    expect(localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBe('simple');
    expect(screen.getByRole('main', { name: 'Vista sencilla' })).toBeTruthy();
    expect(screen.getByText('Sonando ahora')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Siguiente canción/ })).toBeTruthy();

    // Master canvas and audio DOM nodes MUST be the exact same DOM instances
    const canvasInSimple = stageSection.querySelector('canvas');
    expect(canvasInSimple === initialCanvas).toBe(true);
    const audiosInSimple = Array.from(container.querySelectorAll('audio'));
    expect(audiosInSimple.every((el, idx) => el === initialAudios[idx])).toBe(true);

    // Switch back to Vista DJ via keyboard arrow on the segmented control (roving tabindex + focus)
    expect(simpleRadio.getAttribute('tabindex')).toBe('0');
    const djRadio = screen.getByRole('radio', { name: 'DJ' });
    expect(djRadio.getAttribute('tabindex')).toBe('-1');
    simpleRadio.focus();
    fireEvent.keyDown(simpleRadio, { key: 'ArrowLeft' });
    expect(localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBe('dj');
    expect(screen.queryByRole('main', { name: 'Vista sencilla' })).toBeNull();
    expect(document.activeElement).toBe(djRadio);
    expect(djRadio.getAttribute('tabindex')).toBe('0');

    const canvasBackInDj = stageSection.querySelector('canvas');
    expect(canvasBackInDj === initialCanvas).toBe(true);
  });

  it('shows retry action on load error, switches Qué sigue tabs, and restores saved simple mode', () => {
    const onRetryActive = vi.fn();
    const masterCanvasRef = createRef<HTMLCanvasElement | null>();

    render(
      <SimpleBoothView
        activeTrack={TRACK_1}
        activePlaying={false}
        activeLoading={false}
        activeError="No se pudo reproducir el video"
        currentTimeSec={0}
        durationSec={228}
        originLabel="YouTube"
        masterGain={0.7}
        outputOpen={true}
        queueCount={1}
        pendingRequestsCount={2}
        activeBarChip="salsa"
        masterCanvasRef={masterCanvasRef}
        searchContent={<div>Buscador</div>}
        localContent={<div>Locales</div>}
        queueContent={<div>Lista en cola</div>}
        requestsContent={<div>Lista pedidos QR</div>}
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onNextSong={vi.fn()}
        onMasterGainChange={vi.fn()}
        onToggleOutputWindow={vi.fn()}
        onRetryActive={onRetryActive}
        onSelectBarChip={vi.fn()}
      />
    );

    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Intentar otra versión/ }));
    expect(onRetryActive).toHaveBeenCalledTimes(1);

    // Switch Qué sigue tab to Pedidos QR (2) + ARIA tablist/tabpanel & roving tabindex
    const ytTab = screen.getByRole('tab', { name: /Buscar en YouTube/ });
    const localTab = screen.getByRole('tab', { name: /Archivos del PC/ });
    expect(ytTab.getAttribute('tabindex')).toBe('0');
    expect(localTab.getAttribute('tabindex')).toBe('-1');
    ytTab.focus();
    fireEvent.keyDown(ytTab, { key: 'ArrowRight' });
    expect(localTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(localTab);
    expect(screen.getAllByRole('tabpanel')).toHaveLength(2);

    expect(screen.getByText('Lista en cola')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Pedidos QR \(2\)/ }));
    expect(screen.getByText('Lista pedidos QR')).toBeTruthy();
    cleanup();

    // Persisted simple mode restores on mount
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'simple');
    render(<App />);
    expect(screen.getByRole('radio', { name: 'Sencilla' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('main', { name: 'Vista sencilla' })).toBeTruthy();
  });

  function installTubedeckStub(overrides: Record<string, unknown> = {}): void {
    const base: Record<string, unknown> = {
      startSession: vi.fn(async () => ({ success: true, data: { id: 's1' } })),
      listCrates: vi.fn(async () => ({ success: true, data: [] })),
      listMidiMappings: vi.fn(async () => ({ success: true, data: [] })),
      listDisplays: vi.fn(async () => ({ success: true, data: [] })),
      getYtDlpStatus: vi.fn(async () => ({ success: true, data: { ready: true, version: '1' } })),
      getUpdateStatus: vi.fn(async () => ({ success: true, data: null })),
      onDisplaysChanged: vi.fn(() => () => {}),
      onOutputClosed: vi.fn(() => () => {}),
      onUpdateStatus: vi.fn(() => () => {}),
      ...overrides
    };
    (window as unknown as { tubedeckAPI?: unknown }).tubedeckAPI = base;
  }

  it('clears search on "Todos" chip, resets active chip when typing, and surfaces standby error while active deck plays', async () => {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'simple');
    const getDjSuggestions = vi.fn(async () => ({
      success: true as const,
      data: { suggestions: [], reason: 'empty' }
    }));
    const searchYouTube = vi.fn(async () => ({
      success: true as const,
      data: { items: [TRACK_2], hasMore: false }
    }));
    installTubedeckStub({ getDjSuggestions, searchYouTube });

    render(<App />);

    // Select a genre chip, wait for search to finish, then type manually -> chip resets to "Todos"
    const salsaChip = screen.getByRole('button', { name: 'Salsa' });
    fireEvent.click(salsaChip);
    expect(salsaChip.getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(() => {
      expect((screen.getByRole('button', { name: 'Todos' }) as HTMLButtonElement).disabled).toBe(false);
    });

    const searchBox = screen.getByRole('textbox', { name: 'Buscar en YouTube' });
    fireEvent.change(searchBox, { target: { value: 'diomedes' } });
    expect(screen.getByRole('button', { name: 'Todos' }).getAttribute('aria-pressed')).toBe('true');

    // Click "Todos" chip -> clears search input & results
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    await vi.waitFor(() => {
      expect(useLibraryStore.getState().searchInput).toBe('');
      expect(useLibraryStore.getState().searchResults).toEqual([]);
    });

    // While Deck A plays, a failed load on Deck B still displays alert + "Intentar otra versión"
    act(() => {
      useDeckStore.setState((st) => ({
        decks: {
          A: { ...st.decks.A, track: TRACK_1, playing: true, error: null },
          B: { ...st.decks.B, track: TRACK_2, playing: false, error: 'Stream expirado' }
        }
      }));
    });
    const alertEl = await screen.findByRole('alert');
    expect(alertEl.textContent).toContain('Cali Pachanguero');
    expect(alertEl.textContent).toContain('Stream expirado');
    expect(screen.getByRole('button', { name: /Intentar otra versión/ })).toBeTruthy();
  }, 15_000);

  it('handleSimpleNextSong advances to the queue instead of repeating an already-played paused deck', async () => {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'simple');
    const resolveLocalFile = vi.fn(async () => ({
      success: true as const,
      data: {
        videoId: LOCAL_TRACK.videoId,
        audioUrl: 'file:///D:/Musica/tarde.mp4',
        videoUrl: 'file:///D:/Musica/tarde.mp4',
        muxedUrl: 'file:///D:/Musica/tarde.mp4',
        isLocal: true
      }
    }));
    installTubedeckStub({
      resolveLocalFile,
      getTrackMeta: vi.fn(async () => ({ success: true, data: null })),
      getRelatedTracks: vi.fn(async () => ({ success: true, data: [] })),
      getRecommendedTracks: vi.fn(async () => ({ success: true, data: [] }))
    });

    // Simulate post-crossfade state: crossfader on B (1), A paused holding TRACK_1
    useMixerStore.setState({ crossfader: 1, masterGain: 0.85 });
    useDeckStore.setState((st) => ({
      decks: {
        A: { ...st.decks.A, track: TRACK_1, playing: false, error: null },
        B: { ...st.decks.B, track: TRACK_2, playing: true, error: null }
      }
    }));

    render(<App />);

    // Add LOCAL_TRACK to App's live queue via the "Archivos del PC" tab
    fireEvent.click(screen.getByRole('tab', { name: /Archivos del PC/ }));
    fireEvent.click(screen.getByRole('button', { name: /A la cola: Tarde Lo Conocí/ }));
    expect(useLibraryStore.getState().queue).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /Siguiente canción/ }));
    await vi.waitFor(() => {
      expect(useLibraryStore.getState().queue).toHaveLength(0);
      expect(useDeckStore.getState().decks.A.track?.videoId).toBe(LOCAL_TRACK.videoId);
    });
  });

  it('renders Sugeridas tab in simpleMode with "Poner ahora" and computes dynamic barChips from venue genres', async () => {
    useLibraryStore.setState({ queue: [] });
    const onPlayNow = vi.fn();
    const onAddToQueue = vi.fn();
    installTubedeckStub({
      getDjSuggestions: vi.fn(async () => ({
        success: true as const,
        data: {
          suggestions: [{ ...TRACK_2, playCount: 4, reasons: ['this-hour'] }],
          typicalBpm: 96,
          historySize: 12
        }
      })),
      getRecommendedTracks: vi.fn(async () => ({ success: true as const, data: [] }))
    });

    const chips = buildSimpleBarChips({
      tasteSummary: {
        seedCount: 2,
        likes: 4,
        dislikes: 0,
        blockedChannels: [],
        topArtists: [
          { name: 'Romeo Santos', score: 10 },
          { name: 'Juan Luis Guerra', score: 8 }
        ]
      }
    });
    expect(chips.map((c) => c.id)).toContain('bachata');
    expect(chips.map((c) => c.id)).toContain('merengue');
    expect(chips[0].id).toBe('todos');
    expect(chips[chips.length - 1].id).toBe('mas-tocadas');
    // Fallback without history keeps classic chips
    expect(buildSimpleBarChips().map((c) => c.id)).toEqual(SIMPLE_BAR_CHIPS.map((c) => c.id));

    const masterCanvasRef = createRef<HTMLCanvasElement | null>();
    render(
      <SimpleBoothView
        activeTrack={TRACK_1}
        activePlaying={true}
        activeLoading={false}
        activeError={null}
        currentTimeSec={30}
        durationSec={228}
        originLabel="YouTube"
        masterGain={0.85}
        outputOpen={false}
        queueCount={0}
        pendingRequestsCount={0}
        activeBarChip="todos"
        barChips={chips}
        masterCanvasRef={masterCanvasRef}
        searchContent={<div>Buscador</div>}
        localContent={<div>Locales</div>}
        suggestionsContent={
          <SuggestionsTab
            simpleMode
            onLoadToDeck={vi.fn()}
            onAddToQueue={onAddToQueue}
            onPlayNextInQueue={vi.fn()}
            onPlayNow={onPlayNow}
          />
        }
        queueContent={<div>Cola</div>}
        requestsContent={<div>Pedidos</div>}
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onNextSong={vi.fn()}
        onMasterGainChange={vi.fn()}
        onToggleOutputWindow={vi.fn()}
        onRetryActive={vi.fn()}
        onSelectBarChip={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Bachata' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Merengue' })).toBeTruthy();

    const sugTab = screen.getByRole('tab', { name: /Sugeridas/ });
    fireEvent.click(sugTab);
    expect(sugTab.getAttribute('aria-selected')).toBe('true');

    await vi.waitFor(() => {
      expect(screen.getByText('Cali Pachanguero (En Vivo)')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: /^A$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^B$/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Poner ahora: Cali Pachanguero/ }));
    expect(onPlayNow).toHaveBeenCalledWith(expect.objectContaining({ videoId: TRACK_2.videoId }));
  });
});
