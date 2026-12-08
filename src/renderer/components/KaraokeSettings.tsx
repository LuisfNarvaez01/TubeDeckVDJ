import { useEffect, useState, type ReactElement } from 'react';
import { AlertTriangle, Eye, Mic, Minus, Plus, RefreshCw, Sparkles } from 'lucide-react';
import {
  KARAOKE_MAX_OFFSET_MS,
  type DeckId,
  type KaraokeFlags,
  type KaraokeLyricStyle
} from '../../shared/types';
import { getKaraokeController } from '../karaoke/KaraokeController';
import { resetKaraokeAudio, setDeckPitch, setDeckVocalReduction, useKaraokeAudioStore } from '../karaoke/karaokeAudio';
import {
  formatLyricOffsetSec,
  handleLyricOptionKey,
  LYRIC_ACCENT_OPTIONS,
  LYRIC_BACKDROP_OPTIONS,
  LYRIC_MODE_OPTIONS,
  LYRIC_POSITION_OPTIONS,
  LYRIC_SIZE_OPTIONS,
  LYRIC_STATUS_LABELS
} from '../karaoke/lyricStyle';
import { MIC_STATE_TEXT } from '../karaoke/scoring';
import { MAX_SPEAKER_LATENCY_MS, useKaraokeStore } from '../karaoke/useKaraokeStore';
import { useDeckStore } from '../store/useDeckStore';
import { useMixerStore } from '../store/useMixerStore';

const controlBtn =
  'inline-flex items-center justify-center gap-1 rounded border border-white/[0.06] bg-raised px-2 py-1 text-[11px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink disabled:opacity-40 cursor-pointer';

const chipBtn = (active: boolean): string =>
  `inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
    active
      ? 'border-live/50 bg-live/15 text-ink'
      : 'border-white/[0.06] bg-raised text-ink-soft hover:bg-raised-2 hover:text-ink'
  }`;

const FEATURES: Array<{ key: keyof KaraokeFlags; label: string; hint: string }> = [
  { key: 'lyrics', label: 'Letra sincronizada', hint: 'Dos líneas en Pantalla 2 con barrido, desde LRCLIB. Se oculta si el video ya trae letra en pantalla.' },
  { key: 'singers', label: 'Turnos de cantantes', hint: 'El QR muestra «Quiero cantar». Los turnos aparecen en Pedidos.' },
  { key: 'scoring', label: 'Puntaje y aplausómetro', hint: 'Con micrófono suma voz, afinación y aplauso. Es un juego, no una evaluación.' },
  { key: 'duel', label: 'Duelo', hint: 'Dos cantantes seguidos y el público vota 30 s desde el celular.' },
  { key: 'reactions', label: 'Reacciones del público', hint: 'Reacciones que suben flotando en Pantalla 2 (máximo 12 a la vez, una cada 2 s por celular).' },
  { key: 'pitch', label: 'Tono ±', hint: 'Sube o baja hasta 4 semitonos sin cambiar la velocidad.' },
  { key: 'vocalRemove', label: 'Quitar voz', hint: 'Reduce la voz de la canción para temas sin versión karaoke.' },
  { key: 'preferKaraoke', label: 'Preferir versión karaoke', hint: 'Los turnos buscan primero versiones karaoke.' },
  { key: 'recap', label: 'Resumen de la noche', hint: 'Al cerrar la noche, Pantalla 2 muestra el top 3 y lo más pedido.' }
];

function DeckControls({ deck }: { deck: DeckId }): ReactElement {
  const flags = useKaraokeStore((s) => s.snapshot.flags);
  const pitch = useKaraokeAudioStore((s) => s.pitch[deck]);
  const vocal = useKaraokeAudioStore((s) => s.vocal[deck]);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-white/[0.06] bg-raised/50 px-2 py-1.5">
      <span className="w-12 font-semibold text-ink">Deck {deck}</span>
      {flags.pitch ? (
        <span className="inline-flex items-center gap-1">
          <button type="button" className={controlBtn} aria-label={`Bajar el tono del deck ${deck}`} disabled={pitch <= -4} onClick={() => void setDeckPitch(deck, pitch - 1)}>
            <Minus className="h-3 w-3" />
          </button>
          <span className="w-16 text-center font-mono-tabular text-ink" aria-live="polite">
            Tono {pitch > 0 ? `+${pitch}` : pitch}
          </span>
          <button type="button" className={controlBtn} aria-label={`Subir el tono del deck ${deck}`} disabled={pitch >= 4} onClick={() => void setDeckPitch(deck, pitch + 1)}>
            <Plus className="h-3 w-3" />
          </button>
          <button type="button" className={controlBtn} disabled={pitch === 0} onClick={() => void setDeckPitch(deck, 0)}>
            Normal
          </button>
        </span>
      ) : null}
      {flags.vocalRemove ? (
        <label className="inline-flex items-center gap-1.5 text-ink-soft cursor-pointer">
          <input type="checkbox" checked={vocal} onChange={(e) => setDeckVocalReduction(deck, e.target.checked)} className="accent-ink-2" />
          Quitar voz
        </label>
      ) : null}
    </div>
  );
}

/** Ajustes → Karaoke: one switch per feature, the mic for scoring, and the deck tools. */
export function KaraokeSettings(): ReactElement {
  const snap = useKaraokeStore((s) => s.snapshot);
  const micState = useKaraokeStore((s) => s.micState);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const { flags } = snap;

  useEffect(() => {
    let alive = true;
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((l) => alive && setMics(l.filter((d) => d.kind === 'audioinput')))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [flags.scoring]);

  const toggle = (key: keyof KaraokeFlags, value: boolean): void => {
    void window.tubedeckAPI?.setKaraokeFlags?.({ [key]: value });
    if (!value && key === 'pitch') resetKaraokeAudio('pitch');
    if (!value && key === 'vocalRemove') resetKaraokeAudio('vocal');
  };
  const noMic = snap.noMic || micState === 'none' || micState === 'denied' || micState === 'error';
  const ctl = getKaraokeController();

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-white/[0.06] bg-ground p-3">
      <h3 className="inline-flex items-center gap-1.5 font-semibold text-ink">
        <Mic className="h-4 w-4 text-deck-b" />
        Karaoke
      </h3>
      <ul className="grid gap-1.5">
        {FEATURES.map((f) => (
          <li key={f.key}>
            <label className="flex items-start gap-2 text-ink-soft cursor-pointer">
              <input type="checkbox" checked={flags[f.key]} onChange={(e) => toggle(f.key, e.target.checked)} className="mt-0.5 accent-ink-2" />
              <span>
                <span className="font-medium text-ink">{f.label}</span>
                <span className="block text-[11px] leading-snug text-muted">{f.hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>

      {flags.scoring ? (
        <div className="grid gap-2 rounded border border-white/[0.06] bg-raised/50 p-2">
          <p className="font-medium text-ink">Micrófono del puntaje</p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={snap.micDeviceId}
              onChange={(e) => void window.tubedeckAPI?.setKaraokeMic?.({ deviceId: e.target.value })}
              aria-label="Micrófono del puntaje"
              className="min-w-0 max-w-64 rounded border border-white/[0.06] bg-raised px-2 py-1 text-ink"
            >
              <option value="">Predeterminado</option>
              {mics.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Micrófono'}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={controlBtn}
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void ctl.checkMic(true).finally(() => setBusy(false));
              }}
            >
              Probar micrófono
            </button>
          </div>
          <p role="status" className={noMic ? 'text-ink-soft' : 'text-muted'}>
            {noMic ? 'Sin micrófono: el puntaje lo da el público' : MIC_STATE_TEXT[micState === 'unknown' ? 'unknown' : micState]}
            {noMic ? <span className="block text-[11px] text-muted">Al terminar cada turno, los celulares votan de 1 a 5 estrellas durante 20 s.</span> : null}
          </p>
        </div>
      ) : null}

      {flags.pitch || flags.vocalRemove ? (
        <div className="grid gap-1.5">
          <p className="font-medium text-ink">Por deck</p>
          <DeckControls deck="A" />
          <DeckControls deck="B" />
        </div>
      ) : null}

      {flags.lyrics ? (
        <>
          <LyricsOffset />
          <LyricStyleSection />
        </>
      ) : null}

      <SpeakerLatencySection />

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={controlBtn} onClick={() => void window.tubedeckAPI?.karaokeAction?.({ type: 'close-night' })}>
          Cerrar la noche (resumen)
        </button>
      </div>
    </div>
  );
}

/** Global speaker/BT latency compensation (0..1000 ms) with ±25 ms steps and 2-tap calibration. */
function SpeakerLatencySection(): ReactElement {
  const ctl = getKaraokeController();
  const speakerLatencyMs = useKaraokeStore((s) => s.speakerLatencyMs);
  const [calibrating, setCalibrating] = useState<{ anchorMs: number; taps: number[] } | null>(null);

  const handleTap = (): void => {
    const now = performance.now();
    if (!calibrating) {
      setCalibrating({ anchorMs: now, taps: [] });
      return;
    }
    const raw = (now - calibrating.anchorMs) % 1000;
    const sample = Math.max(0, Math.min(MAX_SPEAKER_LATENCY_MS, Math.round(raw)));
    const nextTaps = [...calibrating.taps, sample];
    if (nextTaps.length >= 2) {
      const avg = Math.round((nextTaps[0] + nextTaps[1]) / 2 / 5) * 5;
      ctl.setSpeakerLatencyMs(avg);
      setCalibrating(null);
      return;
    }
    setCalibrating({ ...calibrating, taps: nextTaps });
  };

  return (
    <div className="grid gap-2 rounded border border-white/[0.06] bg-raised/50 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Latencia de parlantes (ms)</span>
        <span className="font-mono-tabular text-xs font-semibold text-ink" aria-live="polite">
          {speakerLatencyMs} ms
        </span>
      </div>
      <p className="text-[11px] leading-snug text-muted">
        Compensa el retardo de sonido en parlantes o Bluetooth para que la letra no se adelante.
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className={controlBtn}
          aria-label="Restar 25 ms de latencia de parlantes"
          disabled={speakerLatencyMs <= 0}
          onClick={() => ctl.setSpeakerLatencyMs(speakerLatencyMs - 25)}
        >
          -25 ms
        </button>
        <button
          type="button"
          className={controlBtn}
          aria-label="Restablecer latencia de parlantes a 0 ms"
          disabled={speakerLatencyMs === 0}
          onClick={() => ctl.setSpeakerLatencyMs(0)}
        >
          0 ms
        </button>
        <button
          type="button"
          className={controlBtn}
          aria-label="Sumar 25 ms de latencia de parlantes"
          disabled={speakerLatencyMs >= MAX_SPEAKER_LATENCY_MS}
          onClick={() => ctl.setSpeakerLatencyMs(speakerLatencyMs + 25)}
        >
          +25 ms
        </button>
        {calibrating ? (
          <>
            <button type="button" className={chipBtn(true)} onClick={handleTap}>
              <span className="h-2 w-2 rounded-full bg-deck-a animate-pulse motion-reduce:animate-none" aria-hidden="true" />
              Tocar al pulso ({calibrating.taps.length + 1}/2)
            </button>
            <button type="button" className={controlBtn} onClick={() => setCalibrating(null)}>
              Cancelar
            </button>
          </>
        ) : (
          <button type="button" className={controlBtn} onClick={handleTap}>
            Calibrar por toque
          </button>
        )}
      </div>
    </div>
  );
}

/** ±30 s sync offset + status + quick alignment for the song currently on air. */
function LyricsOffset(): ReactElement {
  const ctl = getKaraokeController();
  const { has, offsetMs: off } = useKaraokeStore((s) => s.lyrics);
  const lyricsStatus = useKaraokeStore((s) => s.lyricsStatus);
  const plainText = useKaraokeStore((s) => s.plainText);
  const durationDiffSec = useKaraokeStore((s) => s.durationDiffSec);
  const crossfader = useMixerStore((s) => s.crossfader);
  const decks = useDeckStore((s) => s.decks);
  const [showPlain, setShowPlain] = useState(false);

  const onAirDeck: DeckId = crossfader <= 0.5 ? 'A' : 'B';
  const otherDeck: DeckId = onAirDeck === 'A' ? 'B' : 'A';
  const activeDeck: DeckId = decks[onAirDeck].track || !decks[otherDeck].playing ? onAirDeck : otherDeck;
  const activeTrack = decks[activeDeck].track;
  const playbackSec = ctl.getOnAirTimeSec() ?? decks[activeDeck].currentTimeSec;

  const setRemote = (videoId: string, ms: number) =>
    window.tubedeckAPI?.setKaraokeLyricsOffset?.(videoId, ms) ?? Promise.resolve({ success: true as const, data: ms });

  const nudge = (ms: number): void => {
    ctl.nudgeOffset(ms, setRemote);
  };

  const statusTone =
    lyricsStatus === 'synced'
      ? 'border-deck-a/40 bg-deck-a/10 text-deck-a'
      : lyricsStatus === 'hidden-baked'
        ? 'border-deck-b/40 bg-deck-b/10 text-ink'
        : 'border-white/[0.08] bg-raised text-ink-soft';

  return (
    <div className="grid gap-2 rounded border border-white/[0.06] bg-raised/50 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ink">Sincronía de la letra (±{KARAOKE_MAX_OFFSET_MS / 1000} s)</span>
        <span role="status" className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusTone}`}>
          {LYRIC_STATUS_LABELS[lyricsStatus]}
        </span>
      </div>

      {lyricsStatus === 'hidden-baked' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/[0.06] bg-ground/60 px-2.5 py-1.5 text-[11px] text-ink-soft">
          <span>Este video ya parece traer la letra en pantalla.</span>
          <button
            type="button"
            className={controlBtn}
            onClick={() => ctl.setForceShowBaked(true)}
          >
            <Eye className="h-3 w-3" />
            Mostrar de todos modos
          </button>
        </div>
      ) : null}

      {lyricsStatus === 'plain-only' && plainText ? (
        <div className="grid gap-1.5 rounded border border-white/[0.06] bg-ground/60 p-2 text-[11px] text-ink-soft">
          <div className="flex items-center justify-between gap-2">
            <span>Solo hay letra sin tiempos; no se proyecta en Pantalla 2.</span>
            <button type="button" className={controlBtn} onClick={() => setShowPlain((v) => !v)}>
              {showPlain ? 'Ocultar texto' : 'Ver texto'}
            </button>
          </div>
          {showPlain ? (
            <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-surface p-2 font-sans text-[11px] text-ink">
              {plainText}
            </pre>
          ) : null}
        </div>
      ) : null}

      {has && durationDiffSec !== null && Math.abs(durationDiffSec) > 2 ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded border border-deck-b/40 bg-deck-b/10 px-2.5 py-1.5 text-[11px] text-ink"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-deck-b" aria-hidden="true" />
          <span>
            La letra puede ir corrida ({Math.round(Math.abs(durationDiffSec))} s de diferencia con el video). Ajusta con «Ajustar a esta frase» o ±1 s.
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={controlBtn} aria-label="Atrasar la letra 1 segundo" disabled={!has || off <= -KARAOKE_MAX_OFFSET_MS} onClick={() => nudge(-1000)}>
          -1 s
        </button>
        <button type="button" className={controlBtn} aria-label="Atrasar la letra 0,2 segundos" disabled={!has || off <= -KARAOKE_MAX_OFFSET_MS} onClick={() => nudge(-200)}>
          -0,2 s
        </button>
        <button type="button" className={controlBtn} aria-label="Restablecer desfase a 0 segundos" disabled={!has || off === 0} onClick={() => ctl.setOffsetMs(0, setRemote)}>
          0 s
        </button>
        <span className="min-w-16 text-center font-mono-tabular text-xs font-semibold text-ink" aria-live="polite">
          {formatLyricOffsetSec(off)}
        </span>
        <button type="button" className={controlBtn} aria-label="Adelantar la letra 0,2 segundos" disabled={!has || off >= KARAOKE_MAX_OFFSET_MS} onClick={() => nudge(200)}>
          +0,2 s
        </button>
        <button type="button" className={controlBtn} aria-label="Adelantar la letra 1 segundo" disabled={!has || off >= KARAOKE_MAX_OFFSET_MS} onClick={() => nudge(1000)}>
          +1 s
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={controlBtn}
          disabled={!has}
          onClick={() => ctl.alignToPhrase(playbackSec, setRemote)}
        >
          Ajustar a esta frase
        </button>
        <button
          type="button"
          className={controlBtn}
          disabled={!activeTrack && !ctl.hasOnAir()}
          onClick={() => ctl.refreshLyrics()}
        >
          <RefreshCw className="h-3 w-3" />
          Rebuscar letra
        </button>
      </div>
    </div>
  );
}

const ACCENT_DOT_CLASS: Record<KaraokeLyricStyle['accent'], string> = {
  white: 'bg-ink',
  gold: 'bg-amber-400',
  cyan: 'bg-deck-a'
};

function LyricStyleSection(): ReactElement {
  const ctl = getKaraokeController();
  const style = useKaraokeStore((s) => s.lyricStyle);

  const patch = (next: Partial<KaraokeLyricStyle>): void => {
    ctl.setLyricStyle({ ...style, ...next });
  };

  return (
    <div className="grid gap-2.5 rounded border border-white/[0.06] bg-raised/50 p-2.5">
      <div className="flex items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-deck-a" aria-hidden="true" />
        <p className="font-medium text-ink">Diseño de letra en Pantalla 2</p>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" onKeyDown={handleLyricOptionKey} aria-label="Estilo de letra">
        {LYRIC_MODE_OPTIONS.map((opt) => {
          const active = style.mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => patch({ mode: opt.id })}
              className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors duration-150 cursor-pointer ${
                active
                  ? 'border-live/50 bg-live/15 text-ink'
                  : 'border-white/[0.06] bg-surface text-ink-soft hover:bg-raised-2 hover:text-ink'
              }`}
            >
              <span className="text-xs font-semibold">{opt.label}</span>
              <span className="text-[10px] leading-tight text-muted">{opt.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="grid gap-1">
          <span className="text-[11px] text-muted">Tamaño</span>
          <div className="flex flex-wrap gap-1" role="group" onKeyDown={handleLyricOptionKey} aria-label="Tamaño de letra">
            {LYRIC_SIZE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={style.size === opt.id}
                onClick={() => patch({ size: opt.id })}
                className={chipBtn(style.size === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1">
          <span className="text-[11px] text-muted">Posición</span>
          <div className="flex flex-wrap gap-1" role="group" onKeyDown={handleLyricOptionKey} aria-label="Posición de letra">
            {LYRIC_POSITION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={style.position === opt.id}
                onClick={() => patch({ position: opt.id })}
                className={chipBtn(style.position === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1">
          <span className="text-[11px] text-muted">Fondo</span>
          <div className="flex flex-wrap gap-1" role="group" onKeyDown={handleLyricOptionKey} aria-label="Fondo de letra">
            {LYRIC_BACKDROP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={style.backdrop === opt.id}
                onClick={() => patch({ backdrop: opt.id })}
                className={chipBtn(style.backdrop === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1">
          <span className="text-[11px] text-muted">Color</span>
          <div className="flex flex-wrap gap-1" role="group" onKeyDown={handleLyricOptionKey} aria-label="Color de letra">
            {LYRIC_ACCENT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={style.accent === opt.id}
                onClick={() => patch({ accent: opt.id })}
                className={chipBtn(style.accent === opt.id)}
              >
                <span className={`h-2 w-2 rounded-full ${ACCENT_DOT_CLASS[opt.id]}`} aria-hidden="true" />
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
