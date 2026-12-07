import { useEffect, useState, type ReactElement } from 'react';
import { Disc3, FolderOpen, RefreshCw, RotateCcw } from 'lucide-react';
import type { VdjHistoryConfig } from '../../shared/externalHistory';

const cardClass = 'flex flex-col gap-3 rounded-xl border border-white/[0.06] bg-ground p-4';
const btnClass =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-raised px-3 text-[12px] font-semibold text-ink-soft hover:border-white/20 hover:text-ink disabled:opacity-40 cursor-pointer';

/** Ajustes › Cabina y pedidos: carpeta e integración en solo lectura con VirtualDJ. */
export function VdjHistorySettings(): ReactElement {
  const [config, setConfig] = useState<VdjHistoryConfig>({
    folder: null,
    detectedFolder: null,
    learnEnabled: true,
    available: false
  });
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void window.tubedeckAPI
      ?.vdjGetConfig?.()
      .then((res) => {
        if (active && res.success) {
          setConfig(res.data);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handlePickFolder = async (): Promise<void> => {
    if (!window.tubedeckAPI?.vdjPickFolder) return;
    setBusy(true);
    setStatusNote(null);
    try {
      const res = await window.tubedeckAPI.vdjPickFolder();
      if (res.success) {
        setConfig(res.data);
        setStatusNote(
          res.data.available
            ? 'Carpeta actualizada e historial sincronizado.'
            : 'La carpeta seleccionada no existe o no es accesible.'
        );
      } else {
        setStatusNote(`Error: ${res.error}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResetAuto = async (): Promise<void> => {
    if (!window.tubedeckAPI?.vdjSetFolder) return;
    setBusy(true);
    setStatusNote(null);
    try {
      const res = await window.tubedeckAPI.vdjSetFolder(null);
      if (res.success) {
        setConfig(res.data);
        setStatusNote('Se restauró la detección automática.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLearn = async (enabled: boolean): Promise<void> => {
    if (!window.tubedeckAPI?.vdjSetEnabled) return;
    setConfig((prev) => ({ ...prev, learnEnabled: enabled }));
    const res = await window.tubedeckAPI.vdjSetEnabled(enabled);
    if (res.success) {
      setConfig(res.data);
    }
  };

  const handleSyncNow = async (): Promise<void> => {
    if (!window.tubedeckAPI?.vdjSync) return;
    setBusy(true);
    setStatusNote(null);
    try {
      const res = await window.tubedeckAPI.vdjSync();
      if (res.success) {
        const { filesScanned, filesUpdated, entriesImported } = res.data;
        setStatusNote(
          filesScanned === 0
            ? 'No se encontraron archivos .m3u/.m3u8 en esa carpeta.'
            : filesUpdated === 0
              ? `Al día (${filesScanned} archivos revisados).`
              : `${entriesImported} canciones importadas de ${filesUpdated} archivos.`
        );
        const cfgRes = await window.tubedeckAPI.vdjGetConfig();
        if (cfgRes.success) setConfig(cfgRes.data);
      } else {
        setStatusNote(`Error: ${res.error}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const isCustomFolder =
    Boolean(config.folder) && config.folder !== config.detectedFolder;

  return (
    <section className={cardClass} aria-label="Historial de VirtualDJ">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-raised text-deck-a">
            <Disc3 className="h-4 w-4" />
          </span>
          <div>
            <h4 className="text-[13px] font-semibold text-ink">Historial de VirtualDJ</h4>
            <p className="text-[11px] text-muted">
              Lee en modo solo lectura los archivos diarios de VirtualDJ para armar colas y evitar repetir temas.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 rounded-lg bg-surface p-3">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-muted">
            {isCustomFolder ? 'Carpeta seleccionada' : 'Carpeta detectada'}
          </span>
          <span className={config.available ? 'text-deck-a font-medium' : 'text-faint'}>
            {config.available ? 'Disponible' : 'No encontrada'}
          </span>
        </div>
        <p
          className="truncate font-mono-tabular text-[11px] text-ink-soft"
          title={config.folder ?? 'Sin carpeta'}
        >
          {config.folder ?? 'No se encontró VirtualDJ/History en este equipo'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handlePickFolder()}
          className={btnClass}
        >
          <FolderOpen className="h-3.5 w-3.5 text-muted" />
          Cambiar carpeta
        </button>

        {isCustomFolder && config.detectedFolder ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleResetAuto()}
            className={btnClass}
          >
            <RotateCcw className="h-3.5 w-3.5 text-muted" />
            Usar automática
          </button>
        ) : null}

        <button
          type="button"
          disabled={busy || !config.folder}
          onClick={() => void handleSyncNow()}
          className={btnClass}
        >
          <RefreshCw className={`h-3.5 w-3.5 text-muted ${busy ? 'animate-spin' : ''}`} />
          Sincronizar
        </button>
      </div>

      <label className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.05] bg-surface px-3 py-2 text-[12px] text-ink-soft cursor-pointer">
        <span>Aprender y evitar repetidas desde VirtualDJ</span>
        <input
          type="checkbox"
          role="switch"
          aria-checked={config.learnEnabled}
          checked={config.learnEnabled}
          onChange={(e) => void handleToggleLearn(e.target.checked)}
          className="accent-ink-2 h-4 w-4 cursor-pointer"
        />
      </label>

      {statusNote ? (
        <p className="text-[11px] text-muted" aria-live="polite">
          {statusNote}
        </p>
      ) : null}
    </section>
  );
}
