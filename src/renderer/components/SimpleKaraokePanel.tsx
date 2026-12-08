import { useState, type ReactElement } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Eye, Mic, Minus, Plus, QrCode, RefreshCw, Sparkles, Users } from 'lucide-react';
import { KARAOKE_MAX_OFFSET_MS, type DeckId, type KaraokeFlags } from '../../shared/types';
import { getKaraokeController } from '../karaoke/KaraokeController';
import { setDeckPitch, setDeckVocalReduction, useKaraokeAudioStore } from '../karaoke/karaokeAudio';
import {
  formatLyricOffsetSec,
  handleLyricOptionKey,
  LYRIC_MODE_OPTIONS,
  LYRIC_STATUS_LABELS
} from '../karaoke/lyricStyle';
import { useKaraokeStore } from '../karaoke/useKaraokeStore';
import { useDeckStore } from '../store/useDeckStore';
import { useMixerStore } from '../store/useMixerStore';
import { useSongRequestStore } from '../store/useSongRequestStore';

const btn =
  'inline-flex items-center justify-center gap-1 rounded-md border border-white/[0.08] bg-raised px-2 py-1 text-[11px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink disabled:opacity-40 cursor-pointer';

/**
 * Plain-language Karaoke panel for Vista Sencilla (waiters/cashiers/managers):
 * starts collapsed as a single compact bar with 4 immediate actions and reveals
 * lyric sync, duration warning and Screen 2 styles on demand.
 */
export function SimpleKaraokePanel(): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const snap = useKaraokeStore((s) => s.snapshot);
  const { has, offsetMs } = useKaraokeStore((s) => s.lyrics);
  const lyricsStatus = useKaraokeStore((s) => s.lyricsStatus);
  const lyricStyle = useKaraokeStore((s) => s.lyricStyle);
  const durationDiffSec = useKaraokeStore((s) => s.durationDiffSec);
  const qrOnScreen = useSongRequestStore((s) => s.snapshot.page.qrOnScreen);

  const crossfader = useMixerStore((s) => s.crossfader);
  const channels = useMixerStore((s) => s.channels);
  const decks = useDeckStore((s) => s.decks);
  const gainA = decks.A.playing && decks.A.track ? channels.A.fader * (1 - crossfader) : 0;
  const gainB = decks.B.playing && decks.B.track ? channels.B.fader * crossfader : 0;
  const activeDeck: DeckId = gainB > gainA ? 'B' : 'A';
  const activeTrack = decks[activeDeck].track;
  const playbackSec = getKaraokeController().getOnAirTimeSec() ?? decks[activeDeck].currentTimeSec;

  const pitch = useKaraokeAudioStore((s) => s.pitch[activeDeck]);
  const vocal = useKaraokeAudioStore((s) => s.vocal[activeDeck]);

  const ctl = getKaraokeController();
  const { flags, singers, current } = snap;
  const waitingSingers = singers.filter((s) => s.state === 'waiting' || s.state === 'accepted');
  const onStage = current ? singers.find((s) => s.id === current.singerId) : undefined;

  const toggleFlag = (key: keyof KaraokeFlags, value: boolean): void => {
    void window.tubedeckAPI?.setKaraokeFlags?.({ [key]: value });
  };

  const handleToggleVocal = (checked: boolean): void => {
    setDeckVocalReduction(activeDeck, checked);
    if (checked && !flags.vocalRemove) toggleFlag('vocalRemove', true);
  };

  const handlePitch = (next: number): void => {
    const clamped = Math.max(-4, Math.min(4, next));
    void setDeckPitch(activeDeck, clamped);
    if (clamped !== 0 && !flags.pitch) toggleFlag('pitch', true);
  };

  const setRemoteOffset = (videoId: string, ms: number) =>
    window.tubedeckAPI?.setKaraokeLyricsOffset?.(videoId, ms) ?? Promise.resolve({ success: true as const, data: ms });

  return (
    <section
      aria-label="Karaoke en vista sencilla"
      className="flex shrink-0 flex-col gap-2 rounded-lg border border-white/[0.06] bg-ground p-2.5"
    >
      {/* Compact 1-line bar: 4 immediate actions + on-demand settings drawer */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] text-ink-soft">
          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
            <Mic className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
            Karaoke
          </span>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={flags.lyrics}
              onChange={(e) => toggleFlag('lyrics', e.target.checked)}
              className="accent-ink-2"
            />
            Letra
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={vocal}
              onChange={(e) => handleToggleVocal(e.target.checked)}
              className="accent-ink-2"
            />
            Sin voz
          </label>
          <span className="inline-flex items-center gap-1">
            <span className="text-muted">Tono</span>
            <button
              type="button"
              className={btn}
              aria-label="Bajar tono"
              disabled={pitch <= -4}
              onClick={() => handlePitch(pitch - 1)}
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="w-6 text-center font-mono-tabular font-semibold text-ink" aria-live="polite">
              {pitch > 0 ? `+${pitch}` : pitch}
            </span>
            <button
              type="button"
              className={btn}
              aria-label="Subir tono"
              disabled={pitch >= 4}
              onClick={() => handlePitch(pitch + 1)}
            >
              <Plus className="h-3 w-3" />
            </button>
          </span>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={qrOnScreen}
              onChange={(e) => void window.tubedeckAPI?.setGuestPageSettings?.({ qrOnScreen: e.target.checked })}
              className="accent-ink-2"
            />
            <QrCode className="h-3 w-3 text-muted" aria-hidden="true" />
            QR en P2
          </label>
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className={btn}
        >
          <span>Ajustes de letra</span>
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {expanded ? (
        <div className="flex flex-col gap-2 border-t border-white/[0.06] pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-soft">
            <span
              role="status"
              className="truncate rounded-full border border-white/[0.08] bg-raised px-2 py-0.5 text-[10px] font-medium text-ink-soft"
            >
              {LYRIC_STATUS_LABELS[lyricsStatus]}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={flags.reactions}
                  onChange={(e) => toggleFlag('reactions', e.target.checked)}
                  className="accent-ink-2"
                />
                <Sparkles className="h-3 w-3 text-muted" aria-hidden="true" />
                Reacciones
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={flags.singers}
                  onChange={(e) => toggleFlag('singers', e.target.checked)}
                  className="accent-ink-2"
                />
                <Users className="h-3 w-3 text-muted" aria-hidden="true" />
                Turnos
              </label>
              {pitch !== 0 ? (
                <button type="button" className={btn} onClick={() => handlePitch(0)}>
                  Tono normal
                </button>
              ) : null}
            </div>
          </div>

          {lyricsStatus === 'hidden-baked' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/15 bg-raised px-2.5 py-1.5 text-[11px] text-ink">
              <span>El video ya trae letra</span>
              <button type="button" className={btn} onClick={() => ctl.setForceShowBaked(true)}>
                <Eye className="h-3 w-3" />
                Mostrar de todos modos
              </button>
            </div>
          ) : null}

          {has && durationDiffSec !== null && Math.abs(durationDiffSec) > 2 ? (
            <div
              role="status"
              className="flex flex-wrap items-center gap-1.5 rounded-md border border-deck-b/40 bg-deck-b/10 px-2.5 py-1.5 text-[11px] text-ink"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-deck-b" aria-hidden="true" />
              <span>
                La letra puede ir corrida ({Math.round(Math.abs(durationDiffSec))} s de diferencia). Usa «Ajustar a esta frase».
              </span>
            </div>
          ) : null}

          {/* Quick lyric timing */}
          <div className="flex flex-col gap-1.5 rounded-md border border-white/[0.06] bg-surface px-2.5 py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-[11px] text-muted">Tiempo de la letra</span>
              <span className="font-mono-tabular text-[11px] font-semibold text-ink" aria-live="polite">
                {formatLyricOffsetSec(offsetMs)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                className={btn}
                aria-label="Atrasar letra 1 segundo"
                disabled={!has || offsetMs <= -KARAOKE_MAX_OFFSET_MS}
                onClick={() => ctl.nudgeOffset(-1000, setRemoteOffset)}
              >
                -1 s
              </button>
              <button
                type="button"
                className={btn}
                aria-label="Atrasar letra 0,2 segundos"
                disabled={!has || offsetMs <= -KARAOKE_MAX_OFFSET_MS}
                onClick={() => ctl.nudgeOffset(-200, setRemoteOffset)}
              >
                -0,2 s
              </button>
              <button
                type="button"
                className={btn}
                aria-label="Adelantar letra 0,2 segundos"
                disabled={!has || offsetMs >= KARAOKE_MAX_OFFSET_MS}
                onClick={() => ctl.nudgeOffset(200, setRemoteOffset)}
              >
                +0,2 s
              </button>
              <button
                type="button"
                className={btn}
                aria-label="Adelantar letra 1 segundo"
                disabled={!has || offsetMs >= KARAOKE_MAX_OFFSET_MS}
                onClick={() => ctl.nudgeOffset(1000, setRemoteOffset)}
              >
                +1 s
              </button>
              <button
                type="button"
                className={btn}
                disabled={!has}
                onClick={() => ctl.alignToPhrase(playbackSec, setRemoteOffset)}
              >
                Ajustar a esta frase
              </button>
              <button
                type="button"
                className={btn}
                aria-label="Rebuscar letra"
                disabled={!activeTrack && !ctl.hasOnAir()}
                onClick={() => ctl.refreshLyrics()}
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* 4 lyric styles */}
          <div className="flex flex-wrap items-center gap-1" role="group" onKeyDown={handleLyricOptionKey} aria-label="Estilo de letra">
            {LYRIC_MODE_OPTIONS.map((opt) => {
              const active = lyricStyle.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => ctl.setLyricStyle({ ...lyricStyle, mode: opt.id })}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'border-live/50 bg-live/15 text-ink'
                      : 'border-white/[0.06] bg-raised text-ink-soft hover:bg-raised-2 hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Compact singer status when turns are active */}
          {flags.singers || onStage || waitingSingers.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-surface px-2.5 py-1.5 text-[11px]">
              <span className="truncate text-ink-soft">
                {onStage
                  ? `Cantando: ${onStage.name}`
                  : waitingSingers.length > 0
                    ? `Turnos en espera: ${waitingSingers.length}`
                    : 'Sin cantantes en espera'}
              </span>
              {onStage ? (
                <button type="button" className={btn} onClick={() => ctl.finishNow()}>
                  Terminó
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
