import { type ReactElement } from 'react';
import { ArrowDown, ArrowUp, Check, Mic, Swords, X } from 'lucide-react';
import type { KaraokeSinger } from '../../shared/types';
import { getKaraokeController } from '../karaoke/KaraokeController';
import { useKaraokeStore } from '../karaoke/useKaraokeStore';

const btn =
  'inline-flex items-center justify-center gap-1 rounded-md border border-white/[0.06] bg-raised px-1.5 py-1 text-[11px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink active:scale-[0.97] disabled:opacity-40 cursor-pointer motion-reduce:active:scale-100';

function act(a: Record<string, unknown>): void {
  void window.tubedeckAPI?.karaokeAction?.(a);
}

function label(s: KaraokeSinger): string {
  return s.table ? `${s.name} · ${/^\d+$/.test(s.table) ? `Mesa ${s.table}` : s.table}` : s.name;
}

/** Pedidos → «Cantantes»: the night's singing turns, in order (accept, reject, reorder, duel). */
export function KaraokeSingersPanel(): ReactElement | null {
  const snap = useKaraokeStore((s) => s.snapshot);
  const { flags, singers, current, duel } = snap;
  const line = singers.filter((s) => s.state === 'waiting' || s.state === 'accepted');
  const onStage = current ? singers.find((s) => s.id === current.singerId) : undefined;
  if (!flags.singers && line.length === 0 && !onStage) return null;

  return (
    <section aria-label="Turnos para cantar" className="rounded-lg border border-white/[0.06] bg-surface p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Mic className="h-3.5 w-3.5 text-deck-b" aria-hidden="true" />
          Cantantes
        </p>
        <span className="text-[10px] text-faint">{line.length === 0 ? 'Nadie en espera' : `${line.length} en espera`}</span>
      </div>

      {onStage ? (
        <div className="mt-1.5 flex items-center justify-between gap-2 rounded bg-deck-b/10 px-2 py-1.5">
          <p className="min-w-0 truncate text-[11px] text-ink">
            <span className="font-semibold">En el escenario:</span> {label(onStage)}
          </p>
          <button type="button" className={btn} onClick={() => getKaraokeController().finishNow()}>
            Terminó
          </button>
        </div>
      ) : null}

      {line.length > 0 ? (
        <ol className="mt-1.5 flex flex-col gap-1">
          {line.map((s, i) => (
            <li key={s.id} className="rounded bg-raised/60 px-2 py-1">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-[11px] text-ink">
                  <span className="font-mono-tabular text-faint">{i + 1}. </span>
                  <span className="font-semibold">{label(s)}</span>
                  {duel && (duel.aId === s.id || duel.bId === s.id) ? <span className="ml-1 text-deck-a">· duelo</span> : null}
                </p>
                <span className="shrink-0 text-[10px] text-faint">{s.state === 'accepted' ? 'Aceptado' : 'Por aceptar'}</span>
              </div>
              <p className="truncate text-[10px] text-muted" title={s.query}>
                {s.query}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {s.state === 'waiting' ? (
                  <button type="button" className={btn} onClick={() => act({ type: 'accept', id: s.id })} aria-label={`Aceptar a ${s.name}`}>
                    <Check className="h-3 w-3" /> Aceptar
                  </button>
                ) : null}
                <button type="button" className={btn} onClick={() => act({ type: 'reject', id: s.id })} aria-label={`Rechazar a ${s.name}`}>
                  <X className="h-3 w-3" /> Rechazar
                </button>
                <button type="button" className={btn} disabled={i === 0} onClick={() => act({ type: 'move', id: s.id, dir: -1 })} aria-label={`Subir a ${s.name}`}>
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button type="button" className={btn} disabled={i === line.length - 1} onClick={() => act({ type: 'move', id: s.id, dir: 1 })} aria-label={`Bajar a ${s.name}`}>
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button type="button" className={btn} disabled={Boolean(current)} onClick={() => act({ type: 'start', id: s.id })}>
                  Cantar ahora
                </button>
                {flags.duel && i < line.length - 1 && !duel ? (
                  <button type="button" className={btn} onClick={() => act({ type: 'duel', aId: s.id, bId: line[i + 1].id })} title={`Duelo con ${line[i + 1].name}`}>
                    <Swords className="h-3 w-3" /> Duelo con el siguiente
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
