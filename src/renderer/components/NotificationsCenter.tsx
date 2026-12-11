import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  AlertTriangle,
  Bell,
  HardDrive,
  LogIn,
  RotateCw,
  ShieldAlert,
  Trash2,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import type { NetworkStatus, SyncDegradationEntry, YouTubeAccessStatus } from '../../shared/types';

export interface NotificationsCenterProps {
  networkStatus: NetworkStatus;
  onRecheckNetwork: () => void;
  slowNetwork: boolean;
  avoidSlowYouTube: boolean;
  onToggleAvoidSlowYouTube: (enabled: boolean) => void;
  onDismissSlowNetwork: () => void;
  ytStatus: YouTubeAccessStatus;
  ytBusy: boolean;
  onConnectYouTube: () => void;
  onRecheckYouTube: () => void;
  qualityNotice: string | null;
  onDismissQualityNotice: () => void;
  degradationLog: SyncDegradationEntry[];
  onClearDegradationLog: () => void;
}

interface ToastNotice {
  key: string;
  title: string;
  detail: string;
  severity: 'danger' | 'warn' | 'info';
}

function sinceLabel(fromMs: number | null, nowMs: number): string {
  if (!fromMs) return '';
  const sec = Math.max(0, Math.round((nowMs - fromMs) / 1000));
  return sec < 60 ? `hace ${sec} s` : `hace ${Math.floor(sec / 60)} min`;
}

function formatEntryTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function NotificationsCenter({
  networkStatus,
  onRecheckNetwork,
  slowNetwork,
  avoidSlowYouTube,
  onToggleAvoidSlowYouTube,
  onDismissSlowNetwork,
  ytStatus,
  ytBusy,
  onConnectYouTube,
  onRecheckYouTube,
  qualityNotice,
  onDismissQualityNotice,
  degradationLog,
  onClearDegradationLog
}: NotificationsCenterProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  const [dismissedYtAt, setDismissedYtAt] = useState<number | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const wasOfflineRef = useRef(false);
  const lastToastKeyRef = useRef<string | null>(null);

  const ytBlockedVisible =
    ytStatus.state === 'blocked' && !(dismissedYtAt !== null && dismissedYtAt === ytStatus.checkedAtMs);

  useEffect(() => {
    if (!networkStatus.online) {
      wasOfflineRef.current = true;
      setRestoredAt(null);
      const id = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(id);
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setRestoredAt(Date.now());
      const id = setTimeout(() => setRestoredAt(null), 6000);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [networkStatus.online]);

  const activeAlerts = useMemo(() => {
    const items: ToastNotice[] = [];
    if (!networkStatus.online) {
      items.push({
        key: `offline:${networkStatus.offlineSinceMs ?? 0}`,
        title: 'Sin conexión a internet',
        detail: 'Lo cargado sigue sonando y el Automix usa música local mientras vuelve la red.',
        severity: 'danger'
      });
    } else if (restoredAt) {
      items.push({
        key: `restored:${restoredAt}`,
        title: 'Conexión restablecida',
        detail: 'El Automix retoma y los decks con error se recargan.',
        severity: 'info'
      });
    }
    if (ytBlockedVisible) {
      items.push({
        key: `yt:${ytStatus.checkedAtMs ?? 0}:${ytStatus.connected}`,
        title: 'YouTube pidió verificación',
        detail: ytStatus.connected
          ? 'Ya conectaste tu cuenta, pero YouTube sigue bloqueando esta red.'
          : 'Inicia sesión en YouTube o prueba otra red para reproducir videos.',
        severity: 'danger'
      });
    }
    if (avoidSlowYouTube) {
      items.push({
        key: 'local-mode',
        title: 'Automix en modo local',
        detail: 'El Automix elige música del PC; los pedidos y tu cola manual siguen igual.',
        severity: 'info'
      });
    } else if (slowNetwork && networkStatus.online) {
      items.push({
        key: 'slow-network',
        title: 'Conexión lenta detectada',
        detail: 'Precargando siguientes pistas. Puedes dejar Automix con música del PC.',
        severity: 'warn'
      });
    }
    if (qualityNotice) {
      items.push({
        key: `quality:${qualityNotice}`,
        title: 'Estado de reproducción',
        detail: qualityNotice,
        severity: 'warn'
      });
    }
    return items;
  }, [networkStatus.online, networkStatus.offlineSinceMs, restoredAt, ytBlockedVisible, ytStatus.checkedAtMs, ytStatus.connected, avoidSlowYouTube, slowNetwork, qualityNotice]);

  useEffect(() => {
    const newest = activeAlerts[0] ?? null;
    if (!newest) {
      setToast(null);
      return;
    }
    if (newest.key === lastToastKeyRef.current) return;
    lastToastKeyRef.current = newest.key;
    if (open) return;
    setToast(newest);
    const id = window.setTimeout(() => {
      setToast((cur) => (cur?.key === newest.key ? null : cur));
    }, 6000);
    return () => window.clearTimeout(id);
  }, [activeAlerts, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const activeCount = activeAlerts.length;
  const hasDanger = activeAlerts.some((a) => a.severity === 'danger');
  const hasWarn = activeAlerts.some((a) => a.severity === 'warn');

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setToast(null);
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-label={activeCount > 0 ? `Notificaciones: ${activeCount} activas` : 'Notificaciones'}
        title={activeCount > 0 ? `${activeCount} aviso(s) activos` : 'Notificaciones de red y calidad'}
        className={`relative inline-flex h-7 items-center gap-1 rounded-md border px-2 font-semibold cursor-pointer ${
          open
            ? 'border-live/50 bg-live/10 text-ink'
            : hasDanger
              ? 'border-danger/50 bg-danger/10 text-danger-soft'
              : hasWarn
                ? 'border-deck-a/40 bg-deck-a/10 text-ink'
                : 'border-white/[0.06] bg-ground text-muted hover:text-ink'
        }`}
      >
        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
        {activeCount > 0 ? (
          <span
            className={`min-w-[16px] rounded-full px-1 text-center font-mono-tabular text-[10px] font-bold leading-[16px] ${
              hasDanger ? 'bg-danger text-white' : 'bg-deck-a text-ground'
            }`}
          >
            {activeCount}
          </span>
        ) : null}
      </button>

      {toast && !open ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-3 top-14 z-[60] flex w-80 items-start gap-2.5 rounded-xl border bg-raised p-3 text-left shadow-2xl ${
            toast.severity === 'danger'
              ? 'border-danger/45'
              : toast.severity === 'warn'
                ? 'border-deck-a/40'
                : 'border-white/[0.1]'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setToast(null);
              setOpen(true);
            }}
            className="flex min-w-0 flex-1 items-start gap-2.5 text-left cursor-pointer"
          >
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                toast.severity === 'danger'
                  ? 'bg-danger/15 text-danger-soft'
                  : 'bg-deck-a/15 text-deck-a'
              }`}
            >
              {toast.severity === 'danger' ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold text-ink">{toast.title}</span>
              <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-muted">{toast.detail}</span>
            </span>
          </button>
          <button
            type="button"
            aria-label="Cerrar notificación flotante"
            onClick={() => setToast(null)}
            className="shrink-0 rounded p-0.5 text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {open ? (
        <section
          role="dialog"
          aria-label="Notificaciones del sistema"
          className="fixed right-3 top-14 z-[60] flex max-h-[min(560px,calc(100vh-5rem))] w-[390px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-surface shadow-2xl"
        >
          <header className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2.5">
            <div>
              <p className="text-[13px] font-bold text-ink">Notificaciones</p>
              <p className="text-[11px] text-muted">
                {activeCount > 0 ? `${activeCount} aviso(s) activos` : 'Red y reproducción estables'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar notificaciones"
              className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-raised hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3 text-xs">
            {activeCount === 0 ? (
              <div className="rounded-lg border border-white/[0.06] bg-ground px-3 py-3 text-center text-[11px] text-muted">
                No hay alertas activas en este momento.
              </div>
            ) : null}

            {!networkStatus.online ? (
              <div role="alert" className="flex flex-col gap-2 rounded-lg border border-danger/45 bg-danger/10 p-2.5">
                <div className="flex items-start gap-2">
                  <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-danger-soft" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">
                      Sin conexión a internet{' '}
                      <span className="font-normal text-muted">{sinceLabel(networkStatus.offlineSinceMs, now)}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Es la red, no Proyecta. Lo cargado sigue sonando y la música local funciona.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onRecheckNetwork}
                    className="inline-flex items-center gap-1.5 rounded border border-white/[0.14] bg-raised px-2.5 py-1 text-[11px] font-semibold text-ink-soft hover:text-ink cursor-pointer"
                  >
                    <RotateCw className="h-3 w-3" />
                    Comprobar
                  </button>
                </div>
              </div>
            ) : null}

            {networkStatus.online && restoredAt ? (
              <div role="status" className="flex items-center gap-2 rounded-lg border border-live/35 bg-live/10 p-2.5">
                <Wifi className="h-4 w-4 shrink-0 text-live" />
                <span className="text-[11px] font-semibold text-ink">
                  Conexión restablecida. El automix retoma y los decks con error se recargan.
                </span>
              </div>
            ) : null}

            {ytBlockedVisible ? (
              <div role="alert" className="flex flex-col gap-2 rounded-lg border border-danger/45 bg-danger/10 p-2.5">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger-soft" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">YouTube pidió confirmar que no eres un robot</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {ytStatus.connected
                        ? 'Ya conectaste tu cuenta y YouTube sigue bloqueando. Prueba otra red o reintenta.'
                        : 'Inicia sesión en YouTube para confirmarlo o cambia de red.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {!ytStatus.connected ? (
                    <button
                      type="button"
                      disabled={ytBusy}
                      onClick={onConnectYouTube}
                      className="inline-flex items-center gap-1 rounded bg-ink px-2.5 py-1 text-[11px] font-semibold text-ground hover:bg-ink-2 disabled:opacity-50 cursor-pointer"
                    >
                      <LogIn className="h-3 w-3" />
                      Conectar YouTube
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={ytBusy}
                    onClick={onRecheckYouTube}
                    className="inline-flex items-center gap-1 rounded border border-white/[0.14] bg-raised px-2 py-1 text-[11px] font-semibold text-ink-soft hover:text-ink cursor-pointer"
                  >
                    <RotateCw className="h-3 w-3" />
                    Reintentar
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedYtAt(ytStatus.checkedAtMs)}
                    className="rounded border border-white/[0.08] px-2 py-1 text-[11px] text-muted hover:text-ink cursor-pointer"
                  >
                    Ocultar
                  </button>
                </div>
              </div>
            ) : null}

            {avoidSlowYouTube ? (
              <div role="status" className="flex flex-col gap-2 rounded-lg border border-deck-a/35 bg-raised p-2.5">
                <div className="flex items-start gap-2">
                  <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-deck-a" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">Automix en modo local</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      El Automix elige música del PC. Los pedidos de mesa y tu cola manual siguen igual.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onToggleAvoidSlowYouTube(false)}
                    className="inline-flex items-center gap-1.5 rounded border border-white/[0.14] bg-raised-2 px-2.5 py-1 text-[11px] font-semibold text-ink-soft hover:text-ink cursor-pointer"
                  >
                    <Wifi className="h-3 w-3" />
                    Volver a usar YouTube
                  </button>
                </div>
              </div>
            ) : slowNetwork && networkStatus.online ? (
              <div role="status" className="flex flex-col gap-2 rounded-lg border border-danger/35 bg-raised p-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger-soft" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">Conexión lenta detectada</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Precargando siguientes pistas. Puedes dejar el Automix con música del PC sin tocar los pedidos.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleAvoidSlowYouTube(true)}
                    className="inline-flex items-center gap-1 rounded border border-deck-a/40 bg-deck-a/15 px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-deck-a/25 cursor-pointer"
                  >
                    <HardDrive className="h-3 w-3 text-deck-a" />
                    Usar solo locales ahora
                  </button>
                  <button
                    type="button"
                    onClick={onRecheckNetwork}
                    className="inline-flex items-center gap-1 rounded border border-white/[0.12] bg-raised-2 px-2 py-1 text-[11px] font-semibold text-ink-soft hover:text-ink cursor-pointer"
                  >
                    <RotateCw className="h-3 w-3" />
                    Comprobar
                  </button>
                  <button
                    type="button"
                    onClick={onDismissSlowNetwork}
                    className="rounded border border-white/[0.08] px-2 py-1 text-[11px] text-muted hover:text-ink cursor-pointer"
                  >
                    Descartar
                  </button>
                </div>
              </div>
            ) : null}

            {qualityNotice ? (
              <div role="status" className="flex items-start justify-between gap-2 rounded-lg border border-white/[0.1] bg-raised p-2.5">
                <div className="flex min-w-0 items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-deck-b" />
                  <p className="min-w-0 break-words text-[11px] text-ink">{qualityNotice}</p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar aviso de calidad"
                  onClick={onDismissQualityNotice}
                  className="shrink-0 rounded p-0.5 text-muted hover:text-ink cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {degradationLog.length > 0 ? (
              <div className="mt-1 flex flex-col gap-1.5 border-t border-white/[0.06] pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-muted">Eventos recientes</span>
                  <button
                    type="button"
                    onClick={onClearDegradationLog}
                    className="inline-flex items-center gap-1 text-[10px] text-muted hover:text-ink cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Limpiar historial
                  </button>
                </div>
                <ul className="flex flex-col gap-1">
                  {degradationLog.slice(0, 8).map((entry, idx) => (
                    <li
                      key={`${entry.at}-${entry.videoId}-${idx}`}
                      className="flex items-start justify-between gap-2 rounded border border-white/[0.05] bg-ground px-2 py-1.5 text-[11px]"
                    >
                      <span className="min-w-0 flex-1 text-ink-soft">{entry.detail}</span>
                      <span className="shrink-0 font-mono-tabular text-[10px] text-faint">
                        {formatEntryTime(entry.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </>
  );
}
