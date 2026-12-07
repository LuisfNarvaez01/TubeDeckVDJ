# Proyecta 3.9.0 · Spec de pulido visual, Pantalla 2, Mensajes, Karaoke y Ajustes/Mejoras de Pulso

- **Fecha:** 7 dic 2026
- **Base:** `main` (`132343a`, `src/renderer/styles/index.css` restaurado a `3.8.0`)
- **Estado:** APROBADO para ejecución `3.9.0` (incorpora los 6 ajustes del review + las 6 mejoras de Pulso). Luis autorizó a Codex a retomar, evaluar y terminar el trabajo sin Claude Code al agotarse la cuota de Antigravity. La integración se verifica en `main` antes de publicar.

---

## 1. Diagnóstico verificado en `npm run dev` y Decisiones de Luis

1. **Estilos 3.8.0 (`src/renderer/styles/index.css`):** restaurado exacto a `HEAD` para recuperar `@theme` (cian `#22e1f0`, magenta `#ff4fa8`, `ground #000000`, `surface #0b0b0d`), Figtree Variable, `.px-splash`/`.px-reveal`, `.app-titlebar` y fondos sólidos de Mensajes/Ajustes.
2. **Drawers tapados (`src/renderer/App.tsx:3880-3940`):** `Marcos` y `Ajustes` arrancaban en `top-0` bajo el `titleBarOverlay` de `48 px` (`src/main/index.ts:142`), tapando `<X />`.
3. **Ícono (`src/main/index.ts:131`, `DisplayWindowManager.ts:58`):** faltaba pasar `icon` (`build/icon.ico`/`icon.png`) y `backgroundColor: '#000000'`.
4. **Pantalla 2 (`OverlayCompositor.ts:492-511`):** decisión de Luis → viñeta perimetral neutra muy sobria que respira suave con el bajo (`maxAlpha <= 0.10`, conservando la protección por `motionLevel`) + toggle para apagarla en Ajustes.
5. **Mensajes (`MessagesCenter.tsx` + `ChatHistoryService.ts`):** decisión de Luis → limpiar el chat activo al abrir/cerrar la app y al cambiar de día, archivando en SQLite v7 con botón **"Historial"** por fecha y **"Limpiar"**.
6. **Karaoke (`LyricsService.ts`, `KaraokeController.ts`, `KaraokeLayer.ts`, `SimpleBoothView.tsx`):** decisión de Luis → ocultar automáticamente en videos con letra en pantalla (`hidden-baked`) con botón **"Mostrar de todos modos"**, ampliar desfase a `±30 s`, **4 estilos de letra**, **"Sincronizar aquí"** y panel de Karaoke en **Vista Sencilla**.
7. **Modo Pulso:** 6 mejoras de confiabilidad + 5 ajustes en nueva sección **`Modo Pulso`** de `SettingsTab.tsx`.

---

## 2. Propiedad por bloque e integración de archivos compartidos

P2 y P3 comparten `preload/index.ts` y `shared/types.ts` en worktrees separados, por secciones de Mensajes y Karaoke. Codex integra ambos cambios conservando las firmas de los dos bloques; P1 y P4 modifican zonas diferentes de `App.tsx`. Los archivos compartidos se validan de nuevo después de cada merge. Los briefs están en `.superpowers/sdd/proyecta-3-9-polish/` y los hallazgos finales en su `review-findings.md`.

### Bloque P1 (`feat/p39-p1-design`) · Diseño 3.8, Ícono, Drawers y Pantalla 2 sobria
- `src/main/index.ts`: helper `resolveAppIcon()` (`build/icon.ico` en Windows / `build/icon.png` fallback con `fs.existsSync`), pasarlo a `new BrowserWindow({ icon })` y `backgroundColor: '#000000'`.
- `src/main/services/DisplayWindowManager.ts`: aceptar y pasar `icon` al `BrowserWindow` de Pantalla 2.
- `src/renderer/video/OverlayCompositor.ts`, `src/renderer/store/useSettingsStore.ts`, `src/renderer/components/OverlayControls.tsx`:
  - `bassGlowEnabled?: boolean` (default `true`) en `OverlayConfig`.
  - `renderBassGlow`: elimina `#22E1F0` y `#FF4FA8`; dibuja viñeta neutra oscura/blanca sutil (`maxAlpha <= 0.10`), respetando la protección existente de `motionLevel !== 'completo'` y `prefers-reduced-motion`.
- `src/renderer/App.tsx`: exclusivamente los wrappers de drawers `Marcos` y `Ajustes` (`fixed inset-x-0 bottom-0 top-12 z-50`), cierre con `Escape` y botón visible de cierre.
- **Pruebas:** `overlayCompositor.test.ts` (sin cian/rosa, `bassGlowEnabled=false`, `motionLevel` completo/suave/apagado) y `displayWindowManager.test.ts`.

### Bloque P2 (`feat/p39-p2-messages`) · Mensajes con limpieza e Historial
- `src/main/services/DatabaseService.ts`: **migración v7** `chat_message_archive(id TEXT PRIMARY KEY, day TEXT NOT NULL, sender TEXT NOT NULL CHECK(sender IN ('dj','pos')), author TEXT NOT NULL, text TEXT NOT NULL, sent_at TEXT NOT NULL, sent_ms INTEGER NOT NULL)` + `CREATE INDEX IF NOT EXISTS idx_chat_archive_day ON chat_message_archive(day, sent_ms)`.
- **Nuevo `src/main/services/ChatHistoryService.ts`:**
  - Mapeo explícito `from -> sender`, `at -> sent_at` con manejo seguro de fechas inválidas (`NaN` -> `nowMs`).
  - Reconciliación de ID provisional local (`dj-*`): si llega del servidor un mensaje `dj` con mismo `text` dentro de `±15 s`, reemplaza/deduplica el provisional sin duplicar en archivo ni en chat activo.
  - `clearActiveSession(reason)`: actualiza `chat.clearedBeforeAt` y `chat.activeDay` en `app_settings`. `getCutoffMs()` detecta cambio de medianoche local.
  - `listDays()` y `getDayMessages(day)`.
- `src/main/services/CloudMusicConnector.ts` + `src/main/services/songRequestsModule.ts`: conectar `ChatHistoryService` y emitir snapshot inmediato al limpiar o cruzar medianoche aunque no llegue otro mensaje.
- `src/shared/ipcChannels.ts`, `src/main/ipc/registerHandlers.ts`, `src/preload/index.ts`: canales Zod `requests:chat-clear`, `requests:chat-history-days`, `requests:chat-history-day` (`day` `^\d{4}-\d{2}-\d{2}$`).
- `src/renderer/components/MessagesCenter.tsx`: botones **"Historial"** (consulta por fecha) y **"Limpiar"** sobre tarjetas sólidas `bg-surface`/`bg-raised`.
- **Pruebas:** `tests/unit/main/chatHistoryService.test.ts` (reconciliación ID provisional, medianoche, fecha inválida, startup/shutdown, `listDays`/`getDayMessages`) y `tests/unit/renderer/messagesCenter.test.tsx`.

### Bloque P3 (`feat/p39-p3-karaoke`) · Karaoke ±30 s, 4 diseños seguros y Vista Sencilla
- `src/shared/types.ts`: constante compartida `KARAOKE_MAX_OFFSET_MS = 30_000`; campos opcionales `status?: 'synced' | 'plain-only' | 'not-found'` y `plainText?: string | null` en `KaraokeLyricsResult`.
- `src/main/services/karaoke/LyricsService.ts`:
  - Usar `KARAOKE_MAX_OFFSET_MS` (`±30 s`).
  - Priorizar coincidencia exacta de título/artista (preservando señales como `live` / `en vivo`) y luego cercanía de duración (hasta `±25 s`).
  - Devolver `status: 'plain-only'` y `plainText` si LRCLIB solo ofrece `plainLyrics`; soportar `forceRefresh?: boolean`.
- `src/shared/ipcChannels.ts`, `registerHandlers.ts`, `preload/index.ts`: aceptar opcional `forceRefresh` en `karaoke:lyrics` y validar `karaoke:lyrics-offset` con `KARAOKE_MAX_OFFSET_MS`.
- **Nuevo `src/renderer/karaoke/lyricStyle.ts`:** 4 modos (`clasico`, `cine`, `escenario`, `compacto`), `size` (`sm|md|lg`), `position` (`bottom|center|top`), `backdrop` (`soft|solid|outline`), `accent` (`white|gold|cyan`), persistidos en `karaoke.lyricStyle`.
- `src/renderer/karaoke/KaraokeLayer.ts`: dibuja los 4 estilos respetando **zonas seguras** (nunca tapar QR, OSD ni promos; ajuste/recorte seguro de líneas largas) y `reduced` (`motionLevel` / `prefers-reduced-motion`).
- `src/renderer/karaoke/KaraokeController.ts`, `lrc.ts`, `useKaraokeStore.ts`: usar `KARAOKE_MAX_OFFSET_MS`; ampliar `titleHasBakedLyrics` (`karaoke|lyrics|letra|con letra|video lyric|canta conmigo`); ocultar automáticamente (`hidden-baked`) con `setForceShowBaked(true)` ("Mostrar de todos modos"); y **`alignFirstLyricNow(playbackSec, setRemote)`** que alinea explícitamente la **primera línea cantada** (`firstLine.timeMs - playbackSec * 1000`, acotado a `±30 s`).
- `src/renderer/components/KaraokeSettings.tsx` + **nuevo `src/renderer/components/SimpleKaraokePanel.tsx`** + `src/renderer/components/SimpleBoothView.tsx`: controles de karaoke sin jerga DJ en Vista Sencilla (Letra ON/OFF, estado, "Mostrar de todos modos", desfase `-1 / -0,2 / +0,2 / +1 s`, "Sincronizar aquí", 4 estilos de letra, Quitar voz, Tono `-4..+4`, QR, Reacciones y Turnos).
- **Pruebas:** `karaokeLyricsService.test.ts`, `karaokeLyricStyle.test.ts` (±30 s punta a punta controlador+servicio, `alignFirstLyricNow`, `forceShowBaked`, zonas seguras, `reduced`) y `simpleBoothView.test.tsx`.

### Bloque P4 (`feat/p39-p4-pulso`) · 6 mejoras de Pulso + Ajustes de Pulso + Sección `Modo Pulso`
1. **Coordinar duración y disparo (`QueueAndAutomixEngine.ts` + `App.tsx`):** calcular `planPulsoTransition` antes del disparo y usar `Math.max(outroTriggerSec, plannedDurationSec)` para que una mezcla de 10 s nunca dispare cuando faltan 3 s.
2. **Proteger ajustes manuales del operador (`transitionCurves.ts` + `App.tsx`):** capturar snapshot de `eq/colorFilter/echo` del deck antes de mezclar y restaurar el snapshot original al finalizar/cancelar; si el DJ mueve un control manualmente, soltar la propiedad de Pulso y respetar su ajuste.
3. **Smart Outro persistente + anti-buffering (`silenceTrim.ts`):** mantener `outroPending = true` hasta confirmar inicio de transición (reiniciar en cambio de pista, seek o al desactivar); ignorar VU bajo si `timeSec` no avanza (`buffering`).
4. **Aplicar `smartCueInEnabled` y `maxCueInSec` (`8|12|18`) en todos los caminos (`silenceTrim.ts` + `App.tsx`):** eliminar el tope duro `18` al cargar, unificar con la preferencia en vivo y explicar en la tarjeta que la primera reproducción aprende el inicio para las siguientes.
5. **Tandas parametrizadas (`tandaPlanner.ts` + `QueueAndAutomixEngine.ts`):** `tandaSize: 'short' (1–2) | 'standard' (2–4)` aplicado en sorteo, `buildTandaStatus` (sin mínimo fijo de 2 en `'short'`) y motor (aplica en la próxima tanda, conservando prioridad QR).
6. **Normalización BPM mitad/doble + cola real en `echo-cut` (`transitionPlanner.ts` + `transitionCurves.ts`):** normalizar `70/140` como compatibles, caer a `smooth-fade` si `transitionMode === 'smooth'` o falta confianza; en `echo-cut`, dejar caer la cola audible del eco antes de silenciar el canal saliente.
7. **Estado breve al operador (`PulsoControl.tsx` + `usePulsoStore.ts`):** mostrar estados claros (`"Preparando siguiente"`, `"Fundido sin BPM"`, `"Recorte omitido (control manual)"`).
- **Ajustes UI (`src/renderer/components/PulsoSettings.tsx` + `SettingsTab.tsx`):** crear `PulsoSettings.tsx` y nueva sección **`Modo Pulso`** (`pulso`) en `SettingsTab.tsx` (agrupando `PulsoSettings` + `VdjHistorySettings`, dejando `Cabina y pedidos` ordenado).
- **Pruebas:** `pulsoSilenceTrim.test.ts`, `pulsoTransitionPlanner.test.ts`, `pulsoTandaPlanner.test.ts`, `pulsoSettings.test.tsx`.

---

## 3. Orden de merges, integración final y cierre v3.9.0

- **Orden:** `P1` → `P2` → `P4` → `P3` (con `typecheck` y `vitest` tras cada merge).
- **Integración mínima en `main`:** conectar `startup`/`before-quit` de `ChatHistoryService` en `src/main/index.ts` y toggle `bassGlowEnabled` en `SettingsTab.tsx` (`Video y pantallas`).
- **QA y publicación:** conservar los worktrees de recuperación, verificar capturas en `1366×768` y Pantalla 2 en `1920×1080`, subir versión a `3.9.0` en `package.json`/lockfile y `AI_CONTEXT.md`, anotar en **Bitácora de `AGENTS.md`** (**Pendiente para Lantify** + **Probar en la cabina**), correr `typecheck` + `test` + `build`, push y tag `v3.9.0` (publicación autorizada por Luis).
