import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ArrowLeft, Bot, Headphones, History, MessageSquare, Send, Trash2, UserRoundX, X } from 'lucide-react';
import type { ChatHistoryDaySummary, ChatMessage } from '../../shared/types';
import { useSongRequestStore } from '../store/useSongRequestStore';

const SEEN_KEY = 'proyecta.chatSeen';
const TOAST_MS = 7000;
const QUICK = ['Listo', 'Va en la siguiente', 'En 2 canciones', 'Ahora no se puede'];

const readSeen = (): string | null => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};
const writeSeen = (id: string): void => {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    // sin almacenamiento: el contador vuelve a mostrarse al abrir
  }
};

const time = (iso: string): string => {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

const toLocalDay = (ms: number): string => {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatHistoryDay = (day: string, count: number): string => {
  const now = Date.now();
  const label =
    day === toLocalDay(now)
      ? `Hoy (${day})`
      : day === toLocalDay(now - 24 * 60 * 60 * 1000)
        ? `Ayer (${day})`
        : day;
  return `${label} · ${count}`;
};

/**
 * Messages with the register (Lantify POS) from anywhere in Proyecta: header button with
 * the unread count, a short notice when the POS writes, and the panel with the
 * conversation, quick replies, session clear, daily history and the booth switch ("DJ en cabina").
 */
export function MessagesCenter(): ReactElement | null {
  const snapshot = useSongRequestStore((s) => s.snapshot);
  const setSnapshot = useSongRequestStore((s) => s.setSnapshot);
  const { mode, cloud, chat, desk } = snapshot;
  const linked = mode === 'cloud' && Boolean(cloud.business);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [seen, setSeen] = useState<string | null>(readSeen);
  const [toast, setToast] = useState<ChatMessage | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [historyDays, setHistoryDays] = useState<ChatHistoryDaySummary[]>([]);
  const [moreHistoryDays, setMoreHistoryDays] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [historyMessages, setHistoryMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const lastToastId = useRef<string | null>(null);
  const loaded = useRef(false);
  const historyReqSeq = useRef(0);

  const unread = useMemo(() => {
    const i = seen ? chat.findIndex((m) => m.id === seen) : -1;
    return chat.slice(i + 1).filter((m) => m.from === 'pos').length;
  }, [chat, seen]);

  // New message from the POS: short notice while the panel is closed
  useEffect(() => {
    const last = [...chat].reverse().find((m) => m.from === 'pos');
    if (!loaded.current) {
      loaded.current = true;
      lastToastId.current = last?.id ?? null;
      return;
    }
    if (!last || last.id === lastToastId.current) return;
    lastToastId.current = last.id;
    if (open) return;
    setToast(last);
    const t = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [chat, open]);

  // Opened: everything counts as read and the list goes to the end
  useEffect(() => {
    if (!open || view !== 'chat') return;
    const last = chat[chat.length - 1];
    if (last) {
      writeSeen(last.id);
      setSeen(last.id);
    }
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [open, view, chat]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false);
        setView('chat');
        historyReqSeq.current += 1;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!linked) return null;

  const online = cloud.connection === 'online';

  const send = async (raw: string): Promise<void> => {
    const clean = raw.trim();
    if (!clean || sending) return;
    setSending(true);
    const res = await window.tubedeckAPI.sendRequestChat(clean);
    setSending(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    setError(null);
    setText('');
    setSnapshot(res.data);
  };

  const clearChat = async (): Promise<void> => {
    if (clearing) return;
    setClearing(true);
    setError(null);
    const res = await window.tubedeckAPI.clearRequestChat();
    setClearing(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    setToast(null);
    setSnapshot(res.data);
  };

  const resetChatAll = async (): Promise<void> => {
    if (resetting) return;
    setResetting(true);
    setError(null);
    const res = await window.tubedeckAPI.resetRequestChat();
    setResetting(false);
    setConfirmReset(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    setToast(null);
    setSnapshot(res.data);
  };

  const loadHistoryDay = async (day: string, seq: number, offset = 0): Promise<void> => {
    setLoadingHistory(true);
    setHistoryError(null);
    const dayRes = await window.tubedeckAPI.getChatHistoryDay(day, offset || undefined);
    if (seq !== historyReqSeq.current) return;
    setLoadingHistory(false);
    if (!dayRes.success) {
      setHistoryError(dayRes.error);
      setHistoryMessages([]);
      return;
    }
    setHistoryMessages((prev) => offset ? [...prev, ...dayRes.data] : dayRes.data);
  };

  const openHistory = async (): Promise<void> => {
    const seq = ++historyReqSeq.current;
    setView('history');
    setLoadingHistory(true);
    setHistoryError(null);
    const daysRes = await window.tubedeckAPI.listChatHistoryDays();
    if (seq !== historyReqSeq.current) return;
    if (!daysRes.success) {
      setLoadingHistory(false);
      setHistoryDays([]);
      setSelectedDay(null);
      setHistoryMessages([]);
      setHistoryError(daysRes.error);
      return;
    }
    setHistoryDays(daysRes.data);
    setMoreHistoryDays(daysRes.data.length === 100);
    const firstDay = daysRes.data[0]?.day ?? null;
    setSelectedDay(firstDay);
    if (!firstDay) {
      setHistoryMessages([]);
      setLoadingHistory(false);
      return;
    }
    await loadHistoryDay(firstDay, seq);
  };

  const selectHistoryDay = async (day: string): Promise<void> => {
    const seq = ++historyReqSeq.current;
    setSelectedDay(day);
    await loadHistoryDay(day, seq);
  };

  const setPresent = async (present: boolean): Promise<void> => {
    const res = await window.tubedeckAPI.setDjPresent(present);
    if (res.success) setSnapshot(res.data);
  };

  const renderMessages = (items: ChatMessage[], emptyText: string): ReactElement => (
    <ul ref={listRef} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-3" aria-live="polite">
      {items.length === 0 ? (
        <li className="m-auto max-w-[26ch] text-center text-[12px] leading-snug text-muted">{emptyText}</li>
      ) : (
        items.map((m) => (
          <li key={m.id} className={`flex flex-col ${m.from === 'dj' ? 'items-end' : 'items-start'}`}>
            <p
              className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-[13px] leading-snug ${
                m.from === 'dj' ? 'rounded-br-md bg-live/15 text-ink' : 'rounded-bl-md bg-raised-2 text-ink'
              }`}
            >
              {m.text}
            </p>
            <span className="mt-0.5 font-mono-tabular text-[10px] text-faint">
              {m.from === 'dj' ? 'Tú' : m.author} · {time(m.at)}
            </span>
          </li>
        ))
      )}
    </ul>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setToast(null);
          historyReqSeq.current += 1;
          if (open) setView('chat');
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-label={unread ? `Mensajes de la caja: ${unread} nuevos` : 'Mensajes de la caja'}
        title={`Mensajes con la caja de ${cloud.business?.name ?? 'Lantify POS'}`}
        className={`relative inline-flex h-7 items-center gap-1.5 rounded-md border px-2 font-semibold cursor-pointer ${
          open ? 'border-live/50 bg-live/10 text-ink' : 'border-white/[0.06] bg-ground text-muted hover:text-ink'
        }`}
      >
        <MessageSquare className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">Mensajes</span>
        {!desk.djPresent ? (
          <span className="rounded bg-live/15 px-1 text-[10px] font-bold text-ink" title="Sin DJ en cabina: la caja decide los pedidos">
            SIN DJ
          </span>
        ) : null}
        {unread > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 min-w-[17px] rounded-full bg-live px-1 text-center font-mono-tabular text-[10px] font-bold leading-[17px] text-ground">
            {unread}
          </span>
        ) : null}
      </button>

      {toast && !open ? (
        <button
          type="button"
          onClick={() => {
            setToast(null);
            setOpen(true);
          }}
          className="animate-drawer-in fixed right-3 top-14 z-[60] flex w-80 items-start gap-2.5 rounded-xl border border-white/[0.08] bg-raised p-3 text-left shadow-2xl cursor-pointer"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-live/15 text-ink">
            <MessageSquare className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[11px] font-semibold text-muted">{toast.author} · caja</span>
            <span className="mt-0.5 line-clamp-3 block text-[13px] leading-snug text-ink">{toast.text}</span>
          </span>
        </button>
      ) : null}

      {open ? (
        <section
          role="dialog"
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || (e.target as HTMLElement).getAttribute('role') !== 'radio') return;
            e.preventDefault();
            void setPresent(!desk.djPresent);
            const group = (e.target as HTMLElement).parentElement;
            (group?.querySelector(`[aria-checked="${!desk.djPresent}"]`) as HTMLElement | null)?.focus();
          }}
          aria-label="Mensajes con la caja"
          className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-live [&_button:focus-visible]:outline-offset-2 animate-drawer-in fixed right-3 top-14 z-[60] flex h-[min(600px,calc(100vh-5rem))] w-[380px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-surface shadow-2xl"
        >
          <header className="flex items-center gap-1.5 border-b border-white/[0.06] bg-surface px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-ink">{cloud.business?.name ?? 'Lantify POS'}</p>
              <p className="text-[11px] text-muted">
                {view === 'history' ? 'Historial por fecha' : online ? 'Caja conectada' : 'Sin conexión con Lantify'}
              </p>
            </div>
            {view === 'history' ? (
              <button
                type="button"
                onClick={() => {
                  setView('chat');
                  historyReqSeq.current += 1;
                  setHistoryError(null);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-raised px-2 text-[11px] font-semibold text-ink hover:bg-raised-2 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Volver al chat
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void openHistory()}
                  title="Ver historial de días anteriores"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-raised px-2 text-[11px] font-semibold text-ink-soft hover:bg-raised-2 hover:text-ink cursor-pointer"
                >
                  <History className="h-3.5 w-3.5" />
                  Historial
                </button>
                <button
                  type="button"
                  disabled={clearing || chat.length === 0}
                  onClick={() => void clearChat()}
                  title="Limpiar mensajes del turno actual"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-raised px-2 text-[11px] font-semibold text-ink-soft hover:bg-raised-2 hover:text-ink disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Limpiar
                </button>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => setConfirmReset((v) => !v)}
                  title="Vaciar el chat activo en cabina y en la caja (conserva el historial local)"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-danger/30 bg-raised px-2 text-[11px] font-semibold text-danger-soft hover:bg-danger/15 disabled:opacity-40 cursor-pointer"
                >
                  Borrar chat
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setView('chat');
                setConfirmReset(false);
                historyReqSeq.current += 1;
              }}
              aria-label="Cerrar mensajes"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          {view === 'chat' && confirmReset ? (
            <div
              role="alertdialog"
              aria-label="Confirmar borrar chat"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-danger/30 bg-danger/10 px-3 py-2 text-[11px] text-ink"
            >
              <span>¿Borrar el chat activo? También se limpia en la caja; el historial por fecha se conserva.</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void resetChatAll()}
                  className="rounded-md bg-danger px-2.5 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => setConfirmReset(false)}
                  className="rounded-md border border-white/[0.1] bg-raised px-2.5 py-1 font-semibold text-ink-soft hover:text-ink cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : null}

          {view === 'history' ? (
            <>
              <div className="border-b border-white/[0.06] bg-raised px-3 py-2.5">
                {historyDays.length > 0 ? (
                  <label className="flex items-center gap-2 text-[12px] text-ink-soft">
                    <span className="shrink-0 font-semibold text-muted">Día</span>
                    <select
                      aria-label="Fecha del historial"
                      value={selectedDay ?? ''}
                      onChange={(e) => void selectHistoryDay(e.target.value)}
                      className="h-8 min-w-0 flex-1 rounded-md border border-white/[0.08] bg-ground px-2 text-[12px] text-ink focus:border-live/50 focus:outline-none"
                    >
                      {historyDays.map((item) => (
                        <option key={item.day} value={item.day}>
                          {formatHistoryDay(item.day, item.count)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="text-[12px] text-muted">
                    {loadingHistory ? 'Cargando historial...' : 'Sin días guardados aún.'}
                  </p>
                )}
                {historyError ? (
                  <p role="alert" className="mt-1.5 text-[11px] text-danger-soft">
                    {historyError}
                  </p>
                ) : null}
              </div>
              {loadingHistory ? (
                <div className="flex flex-1 items-center justify-center px-3 text-[12px] text-muted">
                  Cargando mensajes...
                </div>
              ) : (
                renderMessages(historyMessages, 'No hay mensajes guardados para este día.')
              )}
              {!loadingHistory && selectedDay && historyMessages.length < (historyDays.find((d) => d.day === selectedDay)?.count ?? 0) ? (
                <button type="button" className="h-8 bg-raised text-ink hover:bg-raised-2" onClick={() => void loadHistoryDay(selectedDay, ++historyReqSeq.current, historyMessages.length)}>Cargar más mensajes</button>
              ) : null}
              {moreHistoryDays ? (
                <button type="button" disabled={loadingHistory} className="h-8 bg-raised text-ink hover:bg-raised-2 disabled:opacity-40" onClick={async () => {
                  const seq = ++historyReqSeq.current;
                  const res = await window.tubedeckAPI.listChatHistoryDays(historyDays.length);
                  if (seq !== historyReqSeq.current) return;
                  if (res.success) { setHistoryDays((prev) => [...prev, ...res.data]); setMoreHistoryDays(res.data.length === 100); }
                  else setHistoryError(res.error);
                }}>Ver fechas anteriores</button>
              ) : null}
              <div className="border-t border-white/[0.06] bg-raised px-3 py-2 text-center text-[11px] text-muted">
                Solo lectura · historial guardado en este equipo
              </div>
            </>
          ) : (
            <>
              {/* La cabina: con DJ, decide Proyecta; sin DJ, la caja (o su piloto automático) */}
              <div className="border-b border-white/[0.06] px-3 py-2.5">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-ground p-1" role="radiogroup" aria-label="¿Hay DJ en cabina?">
                  {[
                    { v: true, label: 'DJ en cabina', icon: Headphones },
                    { v: false, label: 'Sin DJ', icon: UserRoundX }
                  ].map(({ v, label, icon: Icon }) => (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={desk.djPresent === v}
                      onClick={() => void setPresent(v)}
                      className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-[12px] font-semibold cursor-pointer ${
                        desk.djPresent === v ? (v ? 'bg-live/15 text-live' : 'bg-live/15 text-ink') : 'text-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-snug text-muted">
                  {desk.djPresent ? (
                    'Tú decides los pedidos. La caja no recibe avisos, solo tus mensajes.'
                  ) : desk.autopilot.enabled ? (
                    <>
                      <Bot className="mr-1 inline h-3 w-3 align-[-2px] text-ink" />
                      Piloto automático de la caja: aprueba hasta {desk.autopilot.maxPerHour} por hora y {desk.autopilot.maxPerTable} por mesa; lo demás lo decide la caja.
                    </>
                  ) : (
                    'La caja aprueba o rechaza los pedidos desde Lantify POS.'
                  )}
                </p>
              </div>

              {renderMessages(
                chat,
                'Aún no hay mensajes. Aquí hablas con la caja: cumpleaños, volumen, una canción especial.'
              )}

              <div className="border-t border-white/[0.06] bg-surface px-3 py-2.5">
                <div className="mb-2 flex flex-wrap gap-1">
                  {QUICK.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={!online || sending}
                      onClick={() => void send(q)}
                      className="rounded-full border border-white/[0.08] px-2.5 py-1 text-[11px] text-ink-soft hover:border-white/20 hover:text-ink disabled:opacity-40 cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(text);
                  }}
                >
                  <input
                    value={text}
                    maxLength={280}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={online ? 'Mensaje para la caja' : 'Sin conexión con Lantify'}
                    aria-label="Mensaje para la caja"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-ground px-3 text-[13px] text-ink placeholder:text-faint focus:border-live/50 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!text.trim() || !online || sending}
                    aria-label="Enviar mensaje"
                    className="grid h-9 w-9 place-items-center rounded-lg bg-live text-ground disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
                {error ? (
                  <p role="alert" className="mt-1.5 text-[11px] text-danger-soft">
                    {error}
                  </p>
                ) : null}
              </div>
            </>
          )}
        </section>
      ) : null}
    </>
  );
}
