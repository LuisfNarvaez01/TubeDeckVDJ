import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ListPlus, RefreshCw, X } from 'lucide-react';
import type { VdjDaySummary, VdjHistoryEntry } from '../../shared/externalHistory';
import type { YouTubeTrack } from '../../shared/types';
import {
  buildQueueFromVdjEntries,
  formatVdjDayLabel,
  type VdjQueueBuildProgress
} from '../dj/vdjQueueBuilder';
import { useLibraryStore } from '../store/useLibraryStore';

interface VdjHistoryPanelProps {
  onAddTracksToQueue: (tracks: YouTubeTrack[]) => void;
}

export function VdjHistoryPanel({ onAddTracksToQueue }: VdjHistoryPanelProps): ReactElement {
  const [days, setDays] = useState<VdjDaySummary[]>([]);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [entries, setEntries] = useState<VdjHistoryEntry[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState<VdjQueueBuildProgress | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadDays = async (autoSyncIfEmpty = false): Promise<void> => {
    const api = window.tubedeckAPI;
    if (!api?.vdjListDays) return;
    let res = await api.vdjListDays();
    if (res.success && res.data.length === 0 && autoSyncIfEmpty && api.vdjSync) {
      setSyncing(true);
      try {
        await api.vdjSync();
        res = await api.vdjListDays();
      } finally {
        setSyncing(false);
      }
    }
    if (res.success) {
      setDays(res.data);
      setSelectedDay((prev) => {
        if (prev && res.data.some((d) => d.day === prev)) return prev;
        return res.data[0]?.day ?? null;
      });
    }
  };

  useEffect(() => {
    void loadDays(true);
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!selectedDay || !window.tubedeckAPI?.vdjGetDay) {
      setEntries([]);
      return;
    }
    let active = true;
    void window.tubedeckAPI.vdjGetDay(selectedDay).then((res) => {
      if (active && res.success) {
        setEntries(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedDay]);

  const handleSync = async (): Promise<void> => {
    const api = window.tubedeckAPI;
    if (!api?.vdjSync) return;
    setSyncing(true);
    setNote(null);
    try {
      const syncRes = await api.vdjSync();
      await loadDays(false);
      if (selectedDay && api.vdjGetDay) {
        const dayRes = await api.vdjGetDay(selectedDay);
        if (dayRes.success) setEntries(dayRes.data);
      }
      if (syncRes.success) {
        const { filesScanned, filesUpdated, entriesImported } = syncRes.data;
        setNote(
          filesScanned === 0
            ? 'Sin archivos .m3u/.m3u8. Revisa la carpeta en Ajustes › Cabina y pedidos.'
            : filesUpdated === 0
              ? `Historial al día (${filesScanned} archivos).`
              : `Actualizado: ${entriesImported} canciones importadas.`
        );
      } else {
        setNote(`Error al actualizar: ${syncRes.error}`);
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleBuildQueue = async (): Promise<void> => {
    const api = window.tubedeckAPI;
    if (!api?.searchYouTube || entries.length === 0 || building) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBuilding(true);
    setProgress({ done: 0, total: entries.length, resolved: 0 });
    setNote(null);
    try {
      const localTracks = useLibraryStore.getState().localTracks;
      const result = await buildQueueFromVdjEntries({
        entries,
        localTracks,
        signal: ctrl.signal,
        onProgress: setProgress,
        searchYouTube: async (query) => {
          const r = await api.searchYouTube(query);
          return r.success ? r.data.items : [];
        }
      });

      if (ctrl.signal.aborted) {
        setNote('Armado de cola cancelado.');
        return;
      }

      if (result.tracks.length > 0) {
        onAddTracksToQueue(result.tracks);
        const parts: string[] = [];
        if (result.localCount > 0) parts.push(`${result.localCount} locales`);
        if (result.youtubeCount > 0) parts.push(`${result.youtubeCount} en YouTube`);
        if (result.unresolvedCount > 0) parts.push(`${result.unresolvedCount} sin coincidencia`);
        setNote(
          `${result.tracks.length} canciones agregadas a la cola (${parts.join(', ')}).`
        );
      } else {
        setNote('No se encontraron versiones con calidad suficiente para agregar.');
      }
    } finally {
      abortRef.current = null;
      setBuilding(false);
    }
  };

  const handleCancelBuild = (): void => {
    abortRef.current?.abort();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Día de VirtualDJ"
          value={selectedDay ?? ''}
          onChange={(e) => setSelectedDay(e.target.value || null)}
          disabled={days.length === 0}
          className="min-w-36 flex-1 rounded border border-white/[0.06] bg-raised px-2 py-1 text-xs text-ink disabled:opacity-50"
        >
          {days.length === 0 ? (
            <option value="">Sin días indexados</option>
          ) : (
            days.map((d) => (
              <option key={d.day} value={d.day}>
                {formatVdjDayLabel(d.day)} ({d.trackCount})
              </option>
            ))
          )}
        </select>

        <button
          type="button"
          disabled={syncing}
          onClick={() => void handleSync()}
          className="inline-flex items-center gap-1 rounded border border-white/[0.08] bg-raised px-2 py-1 text-[11px] font-semibold text-ink-soft hover:bg-raised-2 hover:text-ink disabled:opacity-40 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Actualizar
        </button>

        {building ? (
          <button
            type="button"
            onClick={handleCancelBuild}
            className="inline-flex items-center gap-1 rounded border border-danger/50 bg-danger/15 px-2 py-1 text-[11px] font-semibold text-danger-soft cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Cancelar ({progress?.done ?? 0}/{progress?.total ?? entries.length})
          </button>
        ) : (
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() => void handleBuildQueue()}
            className="inline-flex items-center gap-1 rounded border border-deck-a/40 bg-deck-a/10 px-2.5 py-1 text-[11px] font-semibold text-deck-a hover:bg-deck-a/15 disabled:opacity-40 cursor-pointer"
          >
            <ListPlus className="h-3.5 w-3.5" />
            Armar cola del día en YouTube
          </button>
        )}
      </div>

      {note ? (
        <p className="text-[11px] text-muted truncate" aria-live="polite" title={note}>
          {note}
        </p>
      ) : null}

      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05] rounded border border-white/[0.06]">
        {entries.length === 0 ? (
          <div className="p-4 text-center text-faint">
            {days.length === 0
              ? 'No hay historial de VirtualDJ todavía. Configura la carpeta en Ajustes › Cabina y pedidos o pulsa Actualizar.'
              : 'Sin canciones registradas en este día.'}
          </div>
        ) : (
          entries.map((entry) => {
            const clock = new Date(entry.playedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit'
            });
            const display = entry.artist ? `${entry.artist} – ${entry.title}` : entry.title;
            return (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 font-mono-tabular text-[11px] text-muted">
                    {clock}
                  </span>
                  <p className="truncate font-medium text-ink" title={display}>
                    {display}
                  </p>
                </div>
                {entry.bpm ? (
                  <span className="shrink-0 font-mono-tabular text-[11px] text-muted">
                    {entry.bpm.toFixed(0)} BPM
                  </span>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
