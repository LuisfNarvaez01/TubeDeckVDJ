import type { ReactElement } from 'react';
import { Clock, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { Genre } from '../dj/automix/genreOf';
import { ENERGY_PROFILE_LABEL, type EnergyProfile } from '../dj/pulso/energyCurve';
import {
  GENRE_LABELS,
  SELECTABLE_PULSO_GENRES,
  createDefaultBarSchedule,
  formatMinuteHHMM,
  parseHHMMToMinute,
  type PulsoScheduleSlot
} from '../dj/pulso/schedulePlanner';
import { usePulsoStore, type PulsoMaxCueInSec, type PulsoTransitionMode, type PulsoTandaSize } from '../store/usePulsoStore';

export function PulsoSettings(): ReactElement {
  const pulso = usePulsoStore();
  const selectClass = 'rounded-md border border-white/10 bg-raised px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-live';
  const inputClass = 'rounded-md border border-white/10 bg-ground px-2.5 py-1.5 text-ink focus-visible:outline-2 focus-visible:outline-live';

  const toggleSlotGenre = (slot: PulsoScheduleSlot, genre: Genre) => {
    const has = slot.genres.includes(genre);
    if (has && slot.genres.length <= 1) return; // keep at least one genre active per slot
    const next = has ? slot.genres.filter((g) => g !== genre) : [...slot.genres, genre];
    pulso.updateScheduleSlot(slot.id, { genres: next });
  };

  return (
    <section aria-label="Ajustes de Pulso" className="rounded-xl border border-white/[0.06] bg-surface p-4 text-xs text-ink-soft">
      <h3 className="text-sm font-semibold text-ink">Mezclas a tu ritmo</h3>
      <p className="mt-1 text-muted">Estos ajustes se aplican cuando activas Modo Pulso en la cabina.</p>
      <div className="mt-4 grid gap-4">
        <label className="flex items-center justify-between gap-4">
          Perfil de energía
          <select className={selectClass} value={pulso.energyProfile} onChange={(e) => pulso.setEnergyProfile(e.target.value as EnergyProfile)}>
            {(Object.entries(ENERGY_PROFILE_LABEL) as Array<[EnergyProfile, string]>).map(([profile, label]) => <option key={profile} value={profile}>{label}</option>)}
          </select>
        </label>
        <label className="flex items-center justify-between gap-4">
          Saltar el silencio inicial
          <input type="checkbox" checked={pulso.smartCueInEnabled} onChange={(e) => pulso.setSmartCueInEnabled(e.target.checked)} className="accent-live focus-visible:outline-2 focus-visible:outline-live" />
        </label>
        <p className="-mt-2 text-muted">La primera reproducción aprende dónde empieza la música. En las siguientes, salta el silencio guardado.</p>
        <label className="flex items-center justify-between gap-4">
          Máximo de silencio inicial
          <select className={selectClass} value={pulso.maxCueInSec} onChange={(e) => pulso.setMaxCueInSec(Number(e.target.value) as PulsoMaxCueInSec)}>
            {[8, 12, 18].map((sec) => <option key={sec} value={sec}>{sec} segundos</option>)}
          </select>
        </label>
        <label className="flex items-center justify-between gap-4">
          Adelantar la mezcla si el final queda en silencio
          <input type="checkbox" checked={pulso.smartOutroEnabled} onChange={(e) => pulso.setSmartOutroEnabled(e.target.checked)} className="accent-live focus-visible:outline-2 focus-visible:outline-live" />
        </label>
        <label className="flex items-center justify-between gap-4">
          Tipo de mezcla
          <select className={selectClass} value={pulso.transitionMode} onChange={(e) => pulso.setTransitionMode(e.target.value as PulsoTransitionMode)}>
            <option value="smart">Inteligente</option><option value="smooth">Siempre suave</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-4">
          Canciones por tanda
          <select className={selectClass} value={pulso.tandaSize} onChange={(e) => pulso.setTandaSize(e.target.value as PulsoTandaSize)}>
            <option value="short">Corta · 1 a 2</option><option value="standard">Normal · 2 a 4</option>
          </select>
        </label>
        <p className="-mt-2 text-muted">El tamaño cambia desde la próxima tanda. Los pedidos por QR conservan su prioridad.</p>
      </div>

      <div className="mt-5 border-t border-white/[0.06] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-live" aria-hidden="true" />
            <h4 className="text-sm font-semibold text-ink">Horarios y géneros</h4>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => pulso.setScheduleSlots(createDefaultBarSchedule())}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-raised px-2.5 py-1.5 text-[11px] font-medium text-ink-soft transition-colors duration-150 hover:bg-raised-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-live cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cargar horarios de bar</span>
            </button>
            <button
              type="button"
              onClick={() => pulso.addScheduleSlot()}
              className="inline-flex items-center gap-1.5 rounded-md border border-live/40 bg-live/15 px-2.5 py-1.5 text-[11px] font-semibold text-live transition-colors duration-150 hover:bg-live/25 focus-visible:outline-2 focus-visible:outline-live cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Agregar horario</span>
            </button>
          </div>
        </div>
        <p className="mt-1 text-muted">
          Define franjas horarias (incluso pasando medianoche, ej. 22:00 a 02:00). Si eliges dos o más géneros en una franja, Pulso irá variando entre ellos.
        </p>

        {pulso.scheduleSlots.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-white/[0.08] bg-ground/60 px-3 py-3 text-muted">
            Sin horarios configurados: Pulso gira libremente según energía y géneros vecinos.
          </div>
        ) : (
          <div className="mt-3 grid gap-3">
            {pulso.scheduleSlots.map((slot) => (
              <div
                key={slot.id}
                className="rounded-lg border border-white/[0.08] bg-raised/70 p-3 grid gap-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label="Activar horario"
                    checked={slot.enabled}
                    onChange={(e) => pulso.updateScheduleSlot(slot.id, { enabled: e.target.checked })}
                    className="accent-live focus-visible:outline-2 focus-visible:outline-live"
                  />
                  <input
                    type="text"
                    aria-label="Nombre del horario"
                    value={slot.label}
                    onChange={(e) => pulso.updateScheduleSlot(slot.id, { label: e.target.value })}
                    placeholder="Nombre (ej. Hora pico)"
                    className={`${inputClass} min-w-[130px] flex-1`}
                  />
                  <label className="flex items-center gap-1 text-muted">
                    <span>De</span>
                    <input
                      type="time"
                      aria-label="Hora inicio"
                      value={formatMinuteHHMM(slot.startMinute)}
                      onChange={(e) =>
                        pulso.updateScheduleSlot(slot.id, {
                          startMinute: parseHHMMToMinute(e.target.value, slot.startMinute)
                        })
                      }
                      className={`${inputClass} font-mono-tabular`}
                    />
                  </label>
                  <label className="flex items-center gap-1 text-muted">
                    <span>a</span>
                    <input
                      type="time"
                      aria-label="Hora fin"
                      value={formatMinuteHHMM(slot.endMinute)}
                      onChange={(e) =>
                        pulso.updateScheduleSlot(slot.id, {
                          endMinute: parseHHMMToMinute(e.target.value, slot.endMinute)
                        })
                      }
                      className={`${inputClass} font-mono-tabular`}
                    />
                  </label>
                  <select
                    aria-label="Energía del horario"
                    value={slot.energyProfile ?? ''}
                    onChange={(e) =>
                      pulso.updateScheduleSlot(slot.id, {
                        energyProfile: (e.target.value || undefined) as EnergyProfile | undefined
                      })
                    }
                    className="rounded-md border border-white/10 bg-ground px-2 py-1.5 text-ink focus-visible:outline-2 focus-visible:outline-live"
                  >
                    <option value="">Según Pulso</option>
                    {(Object.entries(ENERGY_PROFILE_LABEL) as Array<[EnergyProfile, string]>).map(([profile, label]) => (
                      <option key={profile} value={profile}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label="Eliminar horario"
                    onClick={() => pulso.removeScheduleSlot(slot.id)}
                    className="rounded-md border border-white/10 bg-ground p-1.5 text-muted transition-colors duration-150 hover:text-danger hover:border-danger/40 focus-visible:outline-2 focus-visible:outline-live cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Géneros de ${slot.label}`}>
                  {SELECTABLE_PULSO_GENRES.map((g) => {
                    const active = slot.genres.includes(g);
                    return (
                      <button
                        key={g}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleSlotGenre(slot, g)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-live ${
                          active
                            ? 'border-live/60 bg-live/15 text-live'
                            : 'border-white/[0.08] bg-ground text-muted hover:text-ink-soft'
                        }`}
                      >
                        {GENRE_LABELS[g]}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-1 border-t border-white/[0.06] pt-2 grid gap-2">
                  <label className="flex items-center justify-between gap-2 text-[11px] text-ink-soft">
                    <span>Avisar a clientes cuando inicie este horario</span>
                    <input
                      type="checkbox"
                      aria-label={`Avisar a clientes en ${slot.label}`}
                      checked={Boolean(slot.guestNoticeEnabled)}
                      onChange={(e) => pulso.updateScheduleSlot(slot.id, { guestNoticeEnabled: e.target.checked })}
                      className="accent-live focus-visible:outline-2 focus-visible:outline-live"
                    />
                  </label>
                  {slot.guestNoticeEnabled ? (
                    <div className="grid gap-1.5">
                      <input
                        type="text"
                        maxLength={60}
                        aria-label={`Título del aviso para ${slot.label}`}
                        value={slot.guestNoticeTitle ?? ''}
                        onChange={(e) => pulso.updateScheduleSlot(slot.id, { guestNoticeTitle: e.target.value })}
                        placeholder="Ej. ¡Empieza el baile!"
                        className={`${inputClass} w-full text-[11px]`}
                      />
                      <input
                        type="text"
                        maxLength={140}
                        aria-label={`Mensaje del aviso para ${slot.label}`}
                        value={slot.guestNoticeBody ?? ''}
                        onChange={(e) => pulso.updateScheduleSlot(slot.id, { guestNoticeBody: e.target.value })}
                        placeholder="Ej. Pide tu salsa, merengue o bachata favorita"
                        className={`${inputClass} w-full text-[11px]`}
                      />
                      <p className="text-[10px] text-faint">
                        Accesos rápidos en el celular:{' '}
                        {slot.genres.map((g) => GENRE_LABELS[g]).join(' · ')}
                      </p>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
