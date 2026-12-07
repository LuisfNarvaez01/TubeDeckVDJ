import { useEffect, useState, type ReactElement } from 'react';
import { Check, ExternalLink, Star } from 'lucide-react';
import {
  DEFAULT_GOOGLE_REVIEW_MESSAGE,
  GOOGLE_REVIEW_MAX_MESSAGE_LEN,
  parseGoogleReviewUrl,
  sanitizeGoogleReviewMessage
} from '../../shared/googleReview';
import { useSongRequestStore } from '../store/useSongRequestStore';

const card = 'flex flex-col gap-3 rounded-xl border border-white/[0.06] bg-ground p-4';
const field =
  'h-8 w-full rounded-lg border border-white/[0.08] bg-raised px-2.5 text-[12px] text-ink caret-deck-a placeholder:text-faint focus:border-white/25 focus:outline-none';
const btn =
  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-raised px-3 text-[12px] font-semibold text-ink-soft hover:border-white/20 hover:text-ink disabled:opacity-40 cursor-pointer';

/** Settings → Cabina y pedidos: Google Review popup shown to guests after their song is accepted. */
export function GoogleReviewSettings(): ReactElement {
  const pageReview = useSongRequestStore((s) => s.snapshot.page.googleReview);
  const ecosystemReview = useSongRequestStore((s) => s.snapshot.cloud.googleReview);
  const setSnapshot = useSongRequestStore((s) => s.setSnapshot);

  const ecosystemUrl = ecosystemReview ? parseGoogleReviewUrl(ecosystemReview.url) : null;
  const fromEcosystem = Boolean(ecosystemReview && ecosystemUrl);

  const [enabled, setEnabled] = useState(Boolean(pageReview?.enabled));
  const [url, setUrl] = useState(pageReview?.url ?? '');
  const [message, setMessage] = useState(pageReview?.message ?? DEFAULT_GOOGLE_REVIEW_MESSAGE);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(Boolean(pageReview?.enabled));
    setUrl(pageReview?.url ?? '');
    setMessage(pageReview?.message ?? DEFAULT_GOOGLE_REVIEW_MESSAGE);
  }, [pageReview?.enabled, pageReview?.url, pageReview?.message]);

  const validUrl = parseGoogleReviewUrl(url);
  const hasUrlText = url.trim().length > 0;
  const urlInvalid = hasUrlText && !validUrl;
  const canSave = !busy && !urlInvalid && (!enabled || Boolean(validUrl));

  const openLink = async (targetUrl: string | null): Promise<void> => {
    if (!targetUrl) return;
    setError(null);
    const api = window.tubedeckAPI;
    if (api?.openGoogleReviewUrl) {
      const r = await api.openGoogleReviewUrl(targetUrl);
      if (!r.success) setError(r.error);
      return;
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const save = async (): Promise<void> => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    const res = await window.tubedeckAPI?.setGuestPageSettings({
      googleReview: {
        enabled,
        url: validUrl ?? '',
        message: sanitizeGoogleReviewMessage(message),
        source: 'local'
      }
    });
    setBusy(false);
    if (!res) return;
    if (res.success) {
      setSnapshot(res.data);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } else {
      setError(res.error);
    }
  };

  if (fromEcosystem && ecosystemReview && ecosystemUrl) {
    return (
      <section className={card} aria-label="Reseña en Google">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              <Star className="h-4 w-4 text-deck-a" />
              Califica en Google
            </p>
            <p className="mt-0.5 text-[12px] leading-snug text-muted">
              Configurado desde tu negocio en Lantify POS. Se muestra en el celular cuando aceptas la canción de un cliente.
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-deck-a/30 bg-deck-a/10 px-2.5 py-0.5 text-[11px] font-semibold text-deck-a">
            {ecosystemReview.enabled ? 'Activo' : 'Pausado en POS'}
          </span>
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-surface p-3 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono-tabular text-ink-soft">{ecosystemUrl}</span>
            <button type="button" onClick={() => void openLink(ecosystemUrl)} className={btn}>
              <ExternalLink className="h-3.5 w-3.5" />
              Probar enlace
            </button>
          </div>
          <p className="text-[11px] text-muted">{sanitizeGoogleReviewMessage(ecosystemReview.message)}</p>
        </div>

        <p className="text-[11px] text-muted">Para cambiar este enlace o pausarlo, edítalo desde Lantify POS.</p>
        {error ? (
          <p role="alert" className="text-[12px] text-danger-soft">
            {error}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className={card} aria-label="Reseña en Google">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink">
            <Star className="h-4 w-4 text-deck-a" />
            Califica en Google
          </p>
          <p className="mt-0.5 text-[12px] leading-snug text-muted">
            Invita al cliente a dejarte 5 estrellas en Google cuando su canción entra a la cola (máximo 1 vez cada 30 días).
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Pedir reseña en Google al público"
          onClick={() => {
            setEnabled((v) => !v);
            setSaved(false);
          }}
          className={`px-switch relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 cursor-pointer ${
            enabled ? 'bg-deck-a' : 'bg-white/15'
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-ink transition-transform duration-150 motion-reduce:transition-none ${
              enabled ? 'translate-x-4' : ''
            }`}
          />
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
          Enlace de reseña en Google (HTTPS)
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setSaved(false);
              }}
              placeholder="https://g.page/r/... o enlace de Google Maps"
              className={field}
            />
            <button type="button" disabled={!validUrl} onClick={() => void openLink(validUrl)} className={btn}>
              <ExternalLink className="h-3.5 w-3.5" />
              Probar enlace
            </button>
          </div>
        </label>
        {urlInvalid ? (
          <p role="alert" className="text-[11px] text-danger-soft">
            Usa un enlace HTTPS de Google (g.page, search.google.com o Google Maps).
          </p>
        ) : null}

        <label className="flex flex-col gap-1 text-[11px] font-medium text-muted">
          <span className="flex items-center justify-between">
            <span>Mensaje en el celular</span>
            <span className="font-mono-tabular text-[11px] text-faint">
              {message.length}/{GOOGLE_REVIEW_MAX_MESSAGE_LEN}
            </span>
          </span>
          <input
            type="text"
            maxLength={GOOGLE_REVIEW_MAX_MESSAGE_LEN}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setSaved(false);
            }}
            placeholder={DEFAULT_GOOGLE_REVIEW_MESSAGE}
            className={field}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!canSave} onClick={() => void save()} className={btn}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
        {saved ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-deck-a" role="status">
            <Check className="h-3.5 w-3.5" />
            Guardado
          </span>
        ) : null}
        {enabled && !validUrl && !urlInvalid ? (
          <span className="text-[11px] text-muted">Pega tu enlace de Google para activarlo.</span>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-[12px] text-danger-soft">
          {error}
        </p>
      ) : null}
    </section>
  );
}
