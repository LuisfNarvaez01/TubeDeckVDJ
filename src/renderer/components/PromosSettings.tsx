import { useEffect, useRef, useState, type ReactElement } from 'react';
import { CalendarClock, ImagePlus, Megaphone, Trash2 } from 'lucide-react';
import {
  activeCard,
  activeFlyer,
  DAY_LABELS,
  MAX_FLYERS,
  newFlyerId,
  PROMO_BADGE,
  PROMO_TYPE_LABEL,
  PROMO_TYPES,
  type Flyer,
  type PromoCardConfig,
  type PromosConfig
} from '../../shared/promo';
import { usePromoStore } from '../store/usePromoStore';
import { fileToFlyerDataUrl } from '../video/flyerImage';

const card = 'flex flex-col gap-3 rounded-xl border border-white/[0.06] bg-ground p-4';
const field =
  'h-8 w-full rounded-lg border border-white/[0.08] bg-raised px-2.5 text-[12px] text-ink placeholder:text-faint focus:border-white/25 focus:outline-none';
const label = 'flex flex-col gap-1 text-[11px] font-medium text-muted';
const btn =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-raised px-3 text-[12px] font-semibold text-ink-soft hover:border-white/20 hover:text-ink disabled:opacity-40 cursor-pointer';

function Switch({ checked, onChange, name }: { checked: boolean; onChange: (v: boolean) => void; name: string }): ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={name}
      onClick={() => onChange(!checked)}
      className={`px-switch relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 cursor-pointer ${checked ? 'bg-deck-a' : 'bg-white/15'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform duration-150 motion-reduce:transition-none ${checked ? 'translate-x-4' : ''}`}
      />
    </button>
  );
}

/** Same look as the phone and Screen 2 card, small. */
function CardPreview({ cfg }: { cfg: PromoCardConfig }): ReactElement {
  const accent = cfg.accent;
  return (
    <div
      className="relative w-full max-w-[300px] overflow-hidden rounded-2xl border border-white/[0.08] bg-surface p-4 pt-5"
      aria-label="Vista previa de la promo"
    >
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, ${accent}, #ff4fa8)` }} />
      <span
        className="inline-block rounded-full px-2.5 py-1 text-[10px] font-extrabold tracking-widest text-[#050507]"
        style={{ background: accent }}
      >
        {PROMO_BADGE[cfg.type]}
      </span>
      <p className="mt-2.5 break-words text-[19px] font-extrabold leading-tight tracking-tight text-ink">
        {cfg.title || 'Título de la promo'}
      </p>
      {cfg.detail ? <p className="mt-1.5 break-words text-[12px] leading-snug text-ink-soft">{cfg.detail}</p> : null}
      {cfg.code ? (
        <p
          className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-dashed px-2.5 py-2"
          style={{ borderColor: accent }}
        >
          <span className="text-[10px] font-bold tracking-widest text-muted">CÓDIGO</span>
          <span className="font-mono-tabular text-[15px] font-bold tracking-wider text-ink">{cfg.code}</span>
        </p>
      ) : null}
      {cfg.until ? <p className="mt-2 text-[11px] text-muted">Válida hasta el {cfg.until.split('-').reverse().join('/')}</p> : null}
    </div>
  );
}

function FlyerRow({
  flyer,
  onChange,
  onRemove
}: {
  flyer: Flyer;
  onChange: (f: Flyer) => void;
  onRemove: () => void;
}): ReactElement {
  const toggleDay = (d: number): void =>
    onChange({ ...flyer, days: flyer.days.includes(d) ? flyer.days.filter((x) => x !== d) : [...flyer.days, d].sort() });
  const allDay = flyer.from === flyer.to;
  return (
    <li className="flex gap-3 rounded-lg bg-surface p-3">
      <img src={flyer.dataUrl} alt="" className="h-28 w-20 shrink-0 rounded-md border border-white/[0.08] object-cover" />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <input
            className={field}
            value={flyer.title}
            maxLength={60}
            placeholder="Título (opcional)"
            aria-label="Título del flyer"
            onChange={(e) => onChange({ ...flyer, title: e.target.value })}
          />
          <Switch name="Flyer activo" checked={flyer.enabled} onChange={(enabled) => onChange({ ...flyer, enabled })} />
          <button type="button" onClick={onRemove} aria-label="Quitar flyer" className={`${btn} px-2`}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Días en que aplica">
          <CalendarClock className="mr-1 h-3.5 w-3.5 text-muted" />
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = flyer.days.length === 0 || flyer.days.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={flyer.days.includes(d)}
                onClick={() => toggleDay(d)}
                className={`h-6 min-w-8 rounded-md px-1.5 text-[11px] font-semibold cursor-pointer ${
                  flyer.days.includes(d) ? 'bg-deck-a text-[#050507]' : on ? 'bg-raised-2 text-ink-soft' : 'bg-raised text-muted'
                }`}
              >
                {DAY_LABELS[d]}
              </button>
            );
          })}
          <span className="ml-1 text-[11px] text-muted">{flyer.days.length === 0 ? 'Todos los días' : ''}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <label className="flex items-center gap-1.5">
            Desde
            <input
              type="time"
              className={`${field} w-24`}
              value={flyer.from}
              onChange={(e) => e.target.value && onChange({ ...flyer, from: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-1.5">
            Hasta
            <input
              type="time"
              className={`${field} w-24`}
              value={flyer.to}
              onChange={(e) => e.target.value && onChange({ ...flyer, to: e.target.value })}
            />
          </label>
          <span>{allDay ? 'Todo el día' : flyer.to < flyer.from ? 'Pasa de medianoche' : ''}</span>
        </div>
      </div>
    </li>
  );
}

/** Settings → Video y pantallas → Promos del negocio. */
export function PromosSettings(): ReactElement {
  const config = usePromoStore((s) => s.config);
  const loaded = usePromoStore((s) => s.loaded);
  const load = usePromoStore((s) => s.load);
  const save = usePromoStore((s) => s.save);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  const update = (patch: Partial<PromosConfig>): void => void save((c) => ({ ...c, ...patch }));
  const updateCard = (patch: Partial<PromoCardConfig>): void => void save((c) => ({ ...c, card: { ...c.card, ...patch } }));

  const addFlyers = async (files: FileList | null): Promise<void> => {
    setError(null);
    if (!files || files.length === 0) return;
    const added: PromosConfig['flyers'] = [];
    for (const file of Array.from(files)) {
      if (usePromoStore.getState().config.flyers.length + added.length >= MAX_FLYERS) {
        setError(`Máximo ${MAX_FLYERS} flyers. Quita alguno para subir otro.`);
        break;
      }
      try {
        const dataUrl = await fileToFlyerDataUrl(file);
        if (dataUrl.length > 700_000) throw new Error('Esa imagen queda muy pesada. Prueba con otra.');
        added.push({ id: newFlyerId(), title: '', dataUrl, enabled: true, days: [], from: '00:00', to: '00:00' });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo leer la imagen.');
      }
    }
    // append to the latest list (other edits made during the awaits are kept)
    if (added.length > 0) void save((c) => ({ ...c, flyers: [...c.flyers, ...added].slice(0, MAX_FLYERS) }));
    if (fileRef.current) fileRef.current.value = '';
  };

  const now = new Date();
  const flyerNow = activeFlyer(config, now);
  const cardNow = activeCard(config, now);
  const status = flyerNow
    ? `Ahora se muestra el flyer${flyerNow.title ? ` «${flyerNow.title}»` : ''}.`
    : cardNow
      ? 'Ahora se muestra la promo generada.'
      : 'Ahora no hay ninguna promo para mostrar.';

  return (
    <section className={card} aria-label="Promos del negocio">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-deck-a/12 text-deck-a">
          <Megaphone className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <h4 className="text-[14px] font-bold text-ink">Promos del negocio</h4>
          <p className="mt-0.5 text-[12px] leading-snug text-muted">
            Salen en el celular de quien escanea el QR (una vez por visita) y en Pantalla 2. Si hay un flyer activo se usa ese; si no, la promo generada.
          </p>
        </div>
      </div>
      <p className="rounded-lg bg-surface px-3 py-2 text-[12px] text-ink-soft" role="status">
        {status}
      </p>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h5 className="text-[12px] font-semibold text-ink">Flyers</h5>
          <button type="button" className={btn} disabled={config.flyers.length >= MAX_FLYERS} onClick={() => fileRef.current?.click()}>
            <ImagePlus className="h-3.5 w-3.5" />
            Subir flyer
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => void addFlyers(e.target.files)}
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-[12px] text-danger-soft">
            {error}
          </p>
        ) : null}
        {config.flyers.length === 0 ? (
          <p className="text-[12px] text-muted">
            Sin flyers. Sube una imagen (JPG, PNG o WebP): se ajusta sola a 1080 px. El flyer solo se ve en el WiFi del local; por internet va la promo generada.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {config.flyers.map((f) => (
              <FlyerRow
                key={f.id}
                flyer={f}
                onChange={(nf) => update({ flyers: config.flyers.map((x) => (x.id === f.id ? nf : x)) })}
                onRemove={() => update({ flyers: config.flyers.filter((x) => x.id !== f.id) })}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-white/[0.05] pt-3">
        <div className="flex items-center justify-between">
          <h5 className="text-[12px] font-semibold text-ink">Promo generada</h5>
          <Switch name="Promo generada activa" checked={config.card.enabled} onChange={(enabled) => updateCard({ enabled })} />
        </div>
        <div className="flex flex-wrap items-start gap-4">
          <div className="grid min-w-[260px] flex-1 grid-cols-2 gap-2.5">
            <label className={label}>
              Tipo
              <select className={field} value={config.card.type} onChange={(e) => updateCard({ type: e.target.value as PromoCardConfig['type'] })}>
                {PROMO_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {PROMO_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Color
              <input
                type="color"
                className="h-8 w-full cursor-pointer rounded-lg border border-white/[0.08] bg-raised p-1"
                value={config.card.accent}
                onChange={(e) => updateCard({ accent: e.target.value })}
              />
            </label>
            <label className={`${label} col-span-2`}>
              Título
              <input className={field} maxLength={60} placeholder="Ej. 2x1 en cervezas" value={config.card.title} onChange={(e) => updateCard({ title: e.target.value })} />
            </label>
            <label className={`${label} col-span-2`}>
              Detalle
              <input className={field} maxLength={140} placeholder="Ej. De jueves a sábado hasta las 10 p. m." value={config.card.detail} onChange={(e) => updateCard({ detail: e.target.value })} />
            </label>
            <label className={label}>
              Código de cupón (opcional)
              <input className={field} maxLength={24} placeholder="Ej. LANTIFY2X1" value={config.card.code} onChange={(e) => updateCard({ code: e.target.value.toUpperCase() })} />
            </label>
            <label className={label}>
              Vigente hasta (opcional)
              <input type="date" className={field} value={config.card.until} onChange={(e) => updateCard({ until: e.target.value })} />
            </label>
          </div>
          <CardPreview cfg={config.card} />
        </div>
      </div>

      <div className="flex flex-col gap-2.5 border-t border-white/[0.05] pt-3">
        <div className="flex items-center justify-between">
          <div>
            <h5 className="text-[12px] font-semibold text-ink">En Pantalla 2</h5>
            <p className="text-[11px] text-muted">Aparece 12 segundos; nunca en los últimos 20 s de una canción ni en una transición.</p>
          </div>
          <Switch name="Mostrar en Pantalla 2" checked={config.screenEnabled} onChange={(screenEnabled) => update({ screenEnabled })} />
        </div>
        <label className={`${label} max-w-[220px]`}>
          Cada cuántos minutos
          <select
            className={field}
            disabled={!config.screenEnabled}
            value={config.everyMin}
            onChange={(e) => update({ everyMin: Number(e.target.value) })}
          >
            {[3, 5, 10, 15, 20, 30].map((m) => (
              <option key={m} value={m}>
                {m} minutos
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
