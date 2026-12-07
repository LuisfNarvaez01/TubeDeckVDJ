import type { ReactElement } from 'react';
import { ENERGY_PROFILE_LABEL, type EnergyProfile } from '../dj/pulso/energyCurve';
import { usePulsoStore, type PulsoMaxCueInSec, type PulsoTransitionMode, type PulsoTandaSize } from '../store/usePulsoStore';

export function PulsoSettings(): ReactElement {
  const pulso = usePulsoStore();
  const selectClass = 'rounded-md border border-white/10 bg-raised px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-live';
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
    </section>
  );
}
