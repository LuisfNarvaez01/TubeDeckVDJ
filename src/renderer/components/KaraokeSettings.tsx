import { useEffect, useState, type ReactElement } from 'react';
import { Mic, Minus, Plus } from 'lucide-react';
import type { DeckId, KaraokeFlags } from '../../shared/types';
import { getKaraokeController } from '../karaoke/KaraokeController';
import { resetKaraokeAudio, setDeckPitch, setDeckVocalReduction, useKaraokeAudioStore } from '../karaoke/karaokeAudio';
import { MIC_STATE_TEXT } from '../karaoke/scoring';
import { useKaraokeStore } from '../karaoke/useKaraokeStore';

const controlBtn =
  'inline-flex items-center justify-center gap-1 rounded border border-white/[0.06] bg-raised px-2 py-1 text-[11px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink disabled:opacity-40 cursor-pointer';

const FEATURES: Array<{ key: keyof KaraokeFlags; label: string; hint: string }> = [
  { key: 'lyrics', label: 'Letra sincronizada', hint: 'Dos líneas en Pantalla 2 con barrido, desde LRCLIB. No se dibuja si el título dice «karaoke» o «lyrics».' },
  { key: 'singers', label: 'Turnos de cantantes', hint: 'El QR muestra «Quiero cantar». Los turnos aparecen en Pedidos.' },
  { key: 'scoring', label: 'Puntaje y aplausómetro', hint: 'Con micrófono suma voz, afinación y aplauso. Es un juego, no una evaluación.' },
  { key: 'duel', label: 'Duelo', hint: 'Dos cantantes seguidos y el público vota 30 s desde el celular.' },
  { key: 'reactions', label: 'Reacciones del público', hint: 'Emojis que suben flotando en Pantalla 2 (máximo 12 a la vez, uno cada 2 s por celular).' },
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

      {flags.lyrics ? <LyricsOffset /> : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={controlBtn} onClick={() => void window.tubedeckAPI?.karaokeAction?.({ type: 'close-night' })}>
          Cerrar la noche (resumen)
        </button>
      </div>
    </div>
  );
}

/** ±0,1 s to line the lyrics up with the song on air; saved per song. */
function LyricsOffset(): ReactElement {
  const ctl = getKaraokeController();
  const [, force] = useState(0);
  const nudge = (ms: number): void => {
    const api = window.tubedeckAPI;
    if (!api?.setKaraokeLyricsOffset) return;
    ctl.nudgeOffset(ms, api.setKaraokeLyricsOffset);
    force((n) => n + 1);
  };
  const off = ctl.getOffsetMs();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-white/[0.06] bg-raised/50 px-2 py-1.5">
      <span className="font-medium text-ink">Desfase de la letra</span>
      <button type="button" className={controlBtn} aria-label="Adelantar la letra 0,1 segundos" disabled={!ctl.hasLyrics()} onClick={() => nudge(100)}>
        <Plus className="h-3 w-3" />
      </button>
      <span className="w-20 text-center font-mono-tabular text-ink" aria-live="polite">
        {(off / 1000).toFixed(1).replace('.', ',')} s
      </span>
      <button type="button" className={controlBtn} aria-label="Atrasar la letra 0,1 segundos" disabled={!ctl.hasLyrics()} onClick={() => nudge(-100)}>
        <Minus className="h-3 w-3" />
      </button>
      <span className="text-[11px] text-muted">{ctl.hasLyrics() ? 'Para la canción que suena ahora.' : 'Se activa cuando suena una canción con letra.'}</span>
    </div>
  );
}
