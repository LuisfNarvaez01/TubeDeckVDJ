# AGENTS.md — Proyecta · reglas compartidas para agentes de IA

> **Archivo maestro.** Lo leen **Antigravity (Gemini)**, **Claude Code** y **Codex** antes de tocar este repo.
> `GEMINI.md`, `CLAUDE.md` y `.agent/rules/proyecta.md` solo apuntan aquí.
> Al terminar cada trabajo, **agrega una entrada en la Bitácora** (al final). Así todos comparten el mismo contexto.
> **Cómo trabajar con el orquestador y subagentes (y ahorrar tokens):** `docs/agentes/metodo-de-trabajo.md`.

## 1. Quién trabaja qué

| Herramienta | Proyecto | Carpeta |
|---|---|---|
| **Antigravity** | **Proyecta** (este repo): cabina DJ/VJ, Electron | `D:\Trabajos\Pantallas` |
| Claude Code | Lantify POS (programa principal, nube `cloud/api-worker`) | `C:\Users\Luis\Desktop\pos-system\pos-system` |
| Codex | Página web y marketing de Lantify | `web/` y `docs/comercial/` del repo Lantify |

- No edites el repo de otro agente.
- Si un cambio necesita al otro lado (por ejemplo, la nube de Lantify), déjalo anotado en la Bitácora como **"Pendiente para Lantify"**, con qué hay que cambiar y por qué.

## 2. Qué es Proyecta

- **Qué hace:** la cabina DJ/VJ de bares y karaokes. Tiene 2 decks de video de YouTube o archivos locales, mixer, automix y una "Pantalla 2" que es el video proyectado al público, con overlays.
- **Pedidos de canciones:** los clientes piden desde el QR de la mesa. En la red del local los atiende la página LAN de Proyecta; desde internet, `musica.lantifypos.com/<venueId>`, la nube de Lantify.
- **Cuenta y licencia:** se entra con la cuenta de Lantify (usuario o correo y contraseña). La licencia es un JWS Ed25519. El plan `proyecta` es solo Proyecta; los demás planes son del POS.
- **Usuario:** Luis, en Colombia. Todo texto visible va en **español de Colombia**, corto y claro.
- **Publicación:** repo GitHub `LuisfNarvaez01/TubeDeckVDJ`, instalador `Proyecta-Setup-X.Y.Z.exe` con autoactualización (`electron-updater`).
- **Versión actual:** **3.11.1** (18 dic 2026).

## 3. Stack

- Electron 45, electron-vite 6, React 19, TypeScript 7, Tailwind v4 (`@theme` en `src/renderer/styles/index.css`), zustand, zod (todo IPC validado) y lucide-react (iconos, **sin emojis en la UI**).
- YouTube: `youtubei.js` (Innertube) para búsqueda, radio y playlists. `yt-dlp` (`resources/bin/`) resuelve streams, con Innertube como respaldo.
- Datos: SQLite con `sql.js` (`src/main/services/DatabaseService.ts`, migraciones numeradas).
- Pruebas: vitest + @testing-library/react (jsdom) y Playwright E2E.

## 4. Mapa rápido

El mapa completo está en `AI_CONTEXT.md` §3.

| Zona | Archivos clave |
|---|---|
| Proceso principal | `src/main/index.ts`, `src/main/ipc/registerHandlers.ts`, `src/shared/ipcChannels.ts`, `src/preload/index.ts` |
| Streams | `src/main/services/StreamResolverService.ts` (caché en memoria y en SQLite `stream_cache`, `warm()`) |
| Búsqueda y radio | `src/main/services/YouTubeSearchService.ts`, `src/renderer/dj/RecommendationEngine.ts` |
| Cola y automix | `src/renderer/dj/QueueAndAutomixEngine.ts`, `src/renderer/dj/automix/*` (calidad, géneros, puntaje, semillas del momento), `src/main/services/automixInsights.ts` |
| Audio y video de decks | `src/renderer/audio/*` (`AudioDspEngine`, `DualDeckMediaSync`, `CueLoopTempoController`) |
| Pantalla 2 | `src/renderer/video/OverlayCompositor.ts` (canvas: OSD, QR, "A continuación", promos, capa extra de karaoke), `promoCard.ts`, `motionMath.ts` |
| Pedidos de clientes | `src/main/services/SongRequestsService.ts` (hub), `GuestGateway.ts`, `LocalRequestServer.ts`, `localRequestPage.ts` (página LAN), `CloudMusicConnector.ts` (WebSocket con la nube), `src/renderer/dj/SongRequestBridge.ts` |
| Promos | `src/shared/promo.ts`, `src/main/services/PromoService.ts`, `components/PromosSettings.tsx`, `store/usePromoStore.ts` |
| Karaoke | `src/renderer/karaoke/*` (`KaraokeController`, `KaraokeLayer`, `MicMonitor`, worklet de tono), `src/main/services/karaoke/*` (`KaraokeService`, `VoteSession`, `reactions`, `profanityFilter`, letras LRCLIB) |
| Animación | `src/renderer/motion/*` (`motionLevel` completo/suave/apagado, `useMotionSync`), `styles/motion.css` |
| Cuenta | `src/main/services/LantifyAccountService.ts`, `components/AccountGate.tsx` |
| Ajustes | `components/SettingsTab.tsx`, con secciones Cuenta, Cabina y pedidos, Audio, Video y pantallas, Karaoke, YouTube y caché, MIDI y atajos, Acerca de |

## 5. Reglas de implementación

1. **El cambio más pequeño que resuelva el problema por completo.** Nada de refactors de paso ni dependencias nuevas sin necesidad.
2. **Todo IPC nuevo** se declara en `ipcChannels.ts`, se valida con zod en `registerHandlers.ts` y se expone tipado en `preload/index.ts`.
3. **Pruebas:** cada cambio de comportamiento lleva su prueba en `tests/unit/...`. Antes de dar algo por terminado, deben pasar estos tres comandos:
   ```powershell
   npm run typecheck
   npm test
   npm run build
   ```
4. **Lógica pura en archivos propios**, probada sin DOM. Los archivos grandes compartidos (`App.tsx`, `OverlayCompositor.ts`, `SettingsTab.tsx`, `localRequestPage.ts`) solo reciben cambios pequeños y aditivos.
5. **Rendimiento de Pantalla 2:**
   - Nada de `setState` por frame en `App.tsx`. El render loop (rAF) tiene que seguir a 60 fps.
   - Las animaciones solo usan `transform` y `opacity`.
6. **Movimiento:** toda animación respeta `motionLevel` (`getMotionLevel()`):
   - `completo`: todas las animaciones.
   - `suave`: solo fundidos.
   - `apagado`: sin animación.

   También respeta `prefers-reduced-motion`.
7. **Seguridad de la página del cliente:**
   - Solo `textContent` y `setAttribute`, **nunca `innerHTML`** con datos de clientes.
   - Validar y limitar el tamaño de todo lo que entra.
   - Las reacciones son de una **lista cerrada**: `clap fire heart mic hands star party love`. Nunca texto libre.
   - Los nombres pasan por `profanityFilter`.
   - En la LAN, votos y reacciones se cuentan **por IP**.
8. **Marcadores intocables** en `localRequestPage.ts`. La nube de Lantify copia esta página tal cual, así que no se tocan:
   - `<span class="pnav-by">by Lantify</span>`
   - `<!--nav-extra-->`
   - `<script src="/app.js"></script>`
9. **Contrato con Lantify** (`docs/integraciones/lantify-musica.md`):
   - Es la fuente de verdad y **debe quedar idéntico en los dos repos**. Nunca lo cambies de un solo lado.
   - Todo campo nuevo es **opcional**, para que una nube vieja lo ignore.
   - Si lo cambias aquí, anota en la Bitácora "Pendiente para Lantify: copiar contrato + …".
10. **Si cambias la página del cliente** (`GUEST_HTML`, `GUEST_CSS` o `GUEST_JS` en `localRequestPage.ts`), anota "Pendiente para Lantify: copiar a `cloud/api-worker/src/musicPage.ts`".
11. **Trampas conocidas** (ver también `AI_CONTEXT.md` §6):
    - No declarar `__filename` ni `__dirname` a nivel superior en `src/main`.
    - El preload es `out/preload/index.cjs`.
    - Nunca guardar media de streaming en disco.
    - En PowerShell 5.1 no se usa `&&`.
12. **Git:**
    - Commits con mensajes claros (`feat: …`, `fix: …`).
    - **No hacer commit de `graphify-out/`**, de `node_modules`, ni de archivos personales ajenos al cambio.

## 6. Reglas de diseño

Antes de tocar la UI, leer `PRODUCT.md`, `DESIGN.md` y `.impeccable/surfaces/src-renderer-app-tsx.md`.

- **Estilo visual:** "Muro de streaming de noche". Fondo negro puro; el color lo ponen las miniaturas y el video. Lo enfocado se eleva y lo demás se atenúa.
- **Tokens, nunca hex sueltos en la UI:** `ground`, `surface`, `raised`, `ink`, `ink-2`, `muted`, `faint`, `deck-a #22e1f0` (cian), `deck-b #ff4fa8` (magenta), `live`, `danger`.
- **Tipografía:** Figtree Variable local (la CSP no permite fuentes remotas). Números con `.font-mono-tabular`.
- **Uso del color:** saturado solo en lo accionable o en vivo. Deck A y Deck B son identidad funcional (cian y magenta).
- **Pantalla 2:** tarjetas limpias con esquinas redondeadas, firma "Proyecta · by Lantify", entradas y salidas con easing, y nunca tapar el QR ni el OSD.
- **Calidad visual:** Luis es exigente con lo visual. Todo lo nuevo debe verse **pulido y coherente**. Revísalo en la app con `npm run dev` y toma captura antes de darlo por terminado.
- **Accesibilidad:** labels en todos los controles, foco visible, teclado (Escape cierra los diálogos, flechas en los grupos de opciones) y `aria-live` para avisos.

## 7. Publicar una versión

**Solo con el OK explícito de Luis.**

1. Subir la versión en `package.json` y en la primera línea de `AI_CONTEXT.md`. Agregar a `AI_CONTEXT.md` un resumen de la versión.
2. Comprobar que pasen `typecheck`, `test` y `build`.
3. Subir el commit y el tag:
   ```powershell
   git push origin HEAD:main
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
   El push del tag dispara GitHub Actions (`.github/workflows/release.yml`), que compila y publica `Proyecta-Setup-X.Y.Z.exe`, `latest.yml` y el blockmap.
4. Verificar el release:
   ```powershell
   gh release view vX.Y.Z -R LuisfNarvaez01/TubeDeckVDJ
   ```
5. Si la versión necesita la nube nueva, primero se despliega Lantify. Lo hace Claude Code, también con el OK de Luis.

## 8. Ideas y pendientes conocidos

- **Probar en la cabina real lo de la 3.8.0:**
  - El video ya no se congela con cue y altavoces.
  - El micrófono y el puntaje del karaoke.
  - El tono ± (AudioWorklet) en el build instalado.
  - Cómo se ven la letra, las promos y las animaciones en Pantalla 2.
- **Flyers con imagen en la nube:** el lado Lantify ya está (v1.1, 9 dic 2026); falta que Proyecta los muestre: ver `docs/integraciones/BRIEF-3.10-control-lantify.md`.
- **Tono y quitar voz:** controles en cada deck y en Vista Sencilla desde 3.9.0; validar AudioWorklet en la cabina real.
- **Animación de salida de la cola:** falta, porque choca con el arrastre para reordenar.
- **Léxico de géneros del automix:** está escrito a mano, unos 350 artistas. Hay que ajustarlo con datos reales.

---

## 9. Bitácora (la más reciente arriba)

Formato: `### AAAA-MM-DD · herramienta · versión/rama` y luego 3 a 8 viñetas: qué cambió (archivos), qué falta y cualquier **Pendiente para Lantify**.

### 2026-12-18 · Antigravity · Proyecta 3.11.1 · publicación · cierre de integración nube (cancelación propia, `pendingReason` y sync de `info`)
- **Soporte `op:'cancel'` y deduplicación de `info` (`src/main/services/CloudMusicConnector.ts`):** `onGuestRequest` ahora atiende `{ t:'req', rid, op:'cancel', id, clientKey }` delegando en `gateway.cancel('cloud', ...)`; se unificó la suscripción a `hub.onInfoChange(() => this.sendInfo())` y se deduplica `sendInfo()` con `lastSentInfoJson` (reseteado al reconectar en `ready`).
- **Push de `pendingReason` y cambios de límites/cola (`src/main/services/SongRequestsService.ts`):** agregado `'PENDING'` a `RequestStatusUpdate['status']`; `markPendingReason` ahora reporta al conector para actualizar la vista en la nube; nuevo `onInfoChange` disparado desde `setPageSettings`, `setMoment`, `setQueuedVideoIds`, `setPrefs`, `setDjPresent` y `setAutopilot`.
- **Página del cliente (`src/main/services/localRequestPage.ts`):** el `DELETE` de cancelación ahora envía `?client=<id>` (requerido por la nube ya desplegada `878f4684`), y `renderLimits` muestra `máx X/h` cuando `tableUsedLastHour` no viene en `info` (nube) en vez de `0/X/h` (conservando los 3 marcadores intocables y cero `innerHTML`).
- **Contrato y pruebas (`docs/integraciones/lantify-musica.md`, `cloudMusicConnector.test.ts`, `localRequestPage.test.ts`):** documentada la fila `op:'cancel'` y aclarado que `limits` en la nube solo lleva los campos del local; nuevas pruebas para `op:'cancel'` (200/403), push de `pendingReason`, sync deduplicado de `info` y `?client=` en `DELETE`.
- **Verificación:** `npm run typecheck`, `npm run build` y suite unitaria en verde.
- **Pendiente para Lantify:** copiar el ajuste de `localRequestPage.ts` (`?client=` en `DELETE` y texto `máx X/h` en `renderLimits`) a `cloud/api-worker/src/musicPage.ts` y copiar `docs/integraciones/lantify-musica.md` (con la fila `op:'cancel'`).

### 2026-12-18 · Claude Code · Lantify nube para Proyecta 3.11.0 · desplegada
- **Hecho (commit `3df45bb` en `feat/v4` de pos-system):** `GUEST_HTML`, `GUEST_CSS` y `GUEST_JS` de 3.11.0 copiados tal cual a `cloud/api-worker/src/musicPage.ts`; `docs/integraciones/lantify-musica.md` copiado (idéntico); `music.ts` deja pasar limpios `limits` (solo los campos del local: los de un celular como `lockedSeat` u `openByClient` no van a la `info` compartida), `moment` (60/140/8×32), `queuedVideoIds` (≤ 200 ids válidos) y `pendingReason`; cancelar con `DELETE /api/requests/:id?client=` o `POST /api/requests/:id/cancel {client}` solo si el pedido es del mismo `client` y está `pending`/`searching`, reenviado al PC como `{ t:'req', op:'cancel', id, clientKey }`. Un Proyecta que responde 400 «operación desconocida» se muestra como 501 con texto claro. Pruebas en `tests/cloud-music.test.ts` (43 en verde) y typecheck de la nube en verde.
- **Desplegada** con el OK de Luis (versión del Worker `878f4684`). Falta en Proyecta para que cancelar funcione por internet: la página debe mandar `?client=` al cancelar y `CloudMusicConnector` debe atender `op:'cancel'` (más esa línea en el contrato, en los dos repos).

### 2026-12-18 · Antigravity · Proyecta 3.11.0 · publicación · mejoras de clientes, momentos Pulso, emojis animados, Vista Sencilla y cola
- **Vista Sencilla y "Poner como siguiente" (`QueueAndAutomixEngine.ts`, `App.tsx`, `SearchBrowserTab.tsx`, `LocalLibraryTab.tsx`, `SuggestionsTab.tsx`):** agregado `promoteToNext(queueId, inactiveDeck?)` para devolver a `pending` el ítem precargado en el otro deck y liberar su claim (incluso `MANUAL_DECK_CLAIM`), colocando la canción elegida realmente en índice `0`; `App.tsx` cancela cargas en vuelo y limpia el deck inactivo desalojado; botón compacto **Siguiente** habilitado en `simpleMode` en las 3 pestañas.
- **Emojis animados en Pantalla 2 (`src/renderer/karaoke/reactionAnimation.ts`, `KaraokeLayer.ts`):** entrada con pop elástico, animación propia por emoji (latido en corazón/amor, parpadeo en fuego, sacudida en aplauso/manos, giro y destellos en estrella/fiesta, péndulo en micrófono), halo suave y salida con expansión y fade (respetando `motionLevel` / `reducedMotion`).
- **Límites, bloqueo de mesa/nombre, estado claro y cancelación propia (`types.ts`, `ipcChannels.ts`, `preload/index.ts`, `registerHandlers.ts`, `SongRequestsService.ts`, `GuestGateway.ts`, `LocalRequestServer.ts`, `songRequestsModule.ts`, `SongRequestBridge.ts`, `RequestsTab.tsx`):** primer registro obligatorio de mesa + nombre fijado por dispositivo/IP (`lockedSeats`, en LAN por IP), botón en cabina para desbloquear mesas, `info()` expone campos opcionales `limits`, `moment` y `queuedVideoIds`, `pendingReason` (`limit_table`/`limit_hour`), y `DELETE /api/requests/:id` (+ `POST .../cancel`) para que el cliente cancele su pedido pendiente y recupere su cupo.
- **Momentos musicales en Modo Pulso (`schedulePlanner.ts`, `PulsoSettings.tsx`, `App.tsx`, `CloudMusicConnector.ts`):** cada franja horaria permite activar aviso al cliente (`guestNoticeEnabled`, título y mensaje con sugerencias en preset de bar) y chips rápidos de géneros; se sincroniza con Main vía `requests:set-moment` solo al cambiar.
- **Página del cliente (`src/main/services/localRequestPage.ts`):** onboarding obligatorio sin `"No estoy en una mesa"` ni `"Cambiar"`, barra fija `#seat-bar` con cupo y modal `#rules-modal`, banner `#moment` + `#moment-chips`, insignia preventiva de duplicados, cuenta regresiva de cooldown, mensajes claros por `pendingReason`, botón `"Cancelar"` en pedidos pendientes, y reacciones movidas a un botón flotante esquinero `#k-react-fab` + `#k-react-tray` (conservando los 3 marcadores intocables y cero `innerHTML`).
- **Apartado inferior y cola en pantallas pequeñas (`App.tsx`, `PulsoControl.tsx`, `QueueTab.tsx`, `SimpleBoothView.tsx`, `SearchBrowserTab.tsx`):** mayor ancho proporcional para la cola + botón para expandirla sobre el buscador, `PulsoControl` compacto en 1 línea con popover, miniaturas de `60px`/`80px`, y jerarquía de acciones por fila (`Siguiente`/`Quitar` visibles, secundarias en hover/focus o al expandir).
- **Verificación:** `npm run typecheck`, `npm run build` y **101 archivos / 530 pruebas unitarias** (`npx vitest run --maxWorkers=2` + 5 archivos actualizados con `table`/`guest` obligatorio, incluyendo nuevas pruebas `moveToNext.test.ts`, `reactionAnimation.test.ts`, `guestGatewayEnhancements.test.ts`, `localRequestPage.test.ts` y caso en `pulsoSchedulePlanner.test.ts`) en verde.
- **Pendiente para Lantify:** copiar `GUEST_HTML`, `GUEST_CSS` y `GUEST_JS` de `src/main/services/localRequestPage.ts` → `cloud/api-worker/src/musicPage.ts`; copiar `docs/integraciones/lantify-musica.md`; y permitir/reenviar en `MusicRoom` los campos opcionales `limits`, `moment`, `queuedVideoIds` en `info`, `pendingReason` en `view` y el endpoint opcional `DELETE /api/requests/:id`.
- **Probar en la cabina:** validar visualmente las nuevas animaciones de emojis en Pantalla 2 real, el dock inferior y expansión de cola en 1366×768, y el flujo de pedidos/desbloqueo de mesas desde celulares en la red local.

### 2026-12-11 · Antigravity · Proyecta 3.10.1 · publicación
- **Filtro estricto de canciones individuales en Modo Pulso y Radio YT (`src/shared/songQuality.ts`, `qualityFilter.ts`, `RecommendationEngine.ts`, `QueueAndAutomixEngine.ts`, `scoreCandidate.ts`):** `isIndividualSong()` rechaza videos en vivo, tracks fuera de `90–540 s` (1,5–9 min), compilaciones multipipe (`||`), mixes/megamixes/sets/enganchados/popurrís/playlists/colecciones/videos de 1+ horas y canales granja (`COMPILATION_CHANNEL_RE`) sin bloquear `Remix` ni canciones reales como `"24 Horas"`; integrado incluso cuando `!smart` y prohibiendo `genre === 'otros'` dentro de horarios estrictos en `scoreCandidate`.
- **Búsquedas por artistas reales en Modo Pulso (`src/renderer/dj/pulso/schedulePlanner.ts`, `App.tsx`):** `GENRE_ARTIST_QUERIES` + `pickGenreSearchQuery()` rotan entre 5–6 artistas icónicos por género (sin palabras imán como `mix`, `top hits` o `exitos`) y filtran resultados con `passesQuality`.
- **Panel BPM VirtualDJ, velocidad real y Centro de Notificaciones:** incluidos en esta publicación (`ed79e84`).
- **Verificación en `3.10.1`:** `npm run typecheck`, `npm run build`, **98 archivos / 515 pruebas unitarias** (`npx vitest run --maxWorkers=2`) y **2 pruebas E2E Playwright** en verde.
- **Sin pendiente para Lantify:** no cambió el contrato ni `localRequestPage.ts`. Tag `v3.10.1` publicado en GitHub.

### 2026-12-11 · Antigravity · main (post-3.10.0, sin publicar) · panel BPM estilo VirtualDJ, velocidad real y Centro de Notificaciones
- **Velocidad real de audio/video en `SYNC`, calidad y cargas (`src/renderer/audio/DualDeckMediaSync.ts`, `App.tsx`):** `applyEffectivePlaybackRate` ahora asigna `defaultPlaybackRate` y `playbackRate` en ambos elementos, y reaplica la tasa + `preservesPitch` tras `load()`, `switchToMuxedBeforePlay()`, `hotSwapVideoQuality()`, `play()` y después de corregir fase con `seek()` (antes Chromium volvía `playbackRate` a `1.0`).
- **Corrección real de `TAP`, `÷2`, `×2`, editor manual y octavas en `SYNC` (`BpmAndWaveformEngine.ts`, `tempoAndLoudness.ts`, `App.tsx`):** agregado plegado automático de medio tempo `< 76 BPM` (ej. `68.5 → 137 BPM`), energía `low * 0.65 + mid * 0.35`, `computeSmartSync` (ajusta ×2 / ÷2 al sincronizar entre octavas), `computeOriginalBpmFromTap` (compensa el pitch activo), bloqueo `bpmManualRef` para que la detección automática no pise ajustes manuales, persistencia en `upsertTrackMeta`, recalculo en vivo si ya está `SYNC`, y `Reanalizar`.
- **Recuadro BPM compacto estilo VirtualDJ (`DeckPanel.tsx`, `SimpleBoothView.tsx`):** muestra BPM actual, BPM original + desfase exacto (`%` y `BPM`), **Normalizar** siempre visible, `÷2` y `×2` siempre visibles (antes ocultos en `< @2xl`), feedback inmediato `TAP·N` desde el primer toque y popover al hacer clic en el BPM para escribirlo a mano o reanalizar.
- **Centro de Notificaciones compacto (`NotificationsCenter.tsx`, `App.tsx`):** reemplazados los banners de ancho completo (`Conexión lenta detectada`, `Sin conexión`, bloqueo YouTube y calidad) por un botón campana con insignia en la barra superior, toast flotante temporal de 6 s y panel desplegable con todas las acciones en 1 clic e historial de eventos.
- **Verificación:** `npm run typecheck`, `npm run build`, **98 archivos / 513 pruebas unitarias** (`npx vitest run --maxWorkers=2`, nuevas en `dualDeckMediaSync.test.ts`, `tempoAndLoudness.test.ts`, `deckPanel.test.tsx` y `notificationsCenter.test.tsx`) y **2 pruebas E2E Playwright** en verde.
- **Sin pendiente para Lantify:** no se tocó `docs/integraciones/lantify-musica.md` ni `localRequestPage.ts`. Pendiente confirmar visualmente en `npm run dev` y autorizar publicación (`3.10.1`).

### 2026-12-11 · Antigravity · Proyecta 3.10.0 · publicación
- **Correcciones pre-publicación de la auditoría de Claude:**
  1. **Progreso en vivo en `queue` periódico (`CloudMusicConnector.ts`):** `reportQueueState()` guarda `lastQueueReceivedAt` y cada `sendQueueFrame()` (cada 15 s) recalcula `positionMs` con el tiempo transcurrido (acotado a `durationMs`, congelado si `paused: true`) para que la barra en la caja nunca retroceda.
  2. **Retorno de ganancia tras transición (`tempoAndLoudness.ts`, `App.tsx`, `AudioDspEngine.ts`):** `stepGainReturn` desliza el multiplicador de nivelación de vuelta a `1.0` (`autoGainDb: 0`) en 3 s al terminar la mezcla (y restaura de inmediato al cancelar, cargar o expulsar), con guard en `AudioDspEngine.setDeckAutoGain` cuando DSP aún no inicia.
  3. **Reseteo de chat conservando historial (`CloudMusicConnector.ts`, `ChatHistoryService.ts`, `MessagesCenter.tsx`):** `chatreset` (entrante y saliente) limpia únicamente el chat activo con `clearActiveSession('manual')`, eliminando `clearAll` para preservar el archivo por fecha en SQLite y aclarando esto en el diálogo de confirmación.
  4. **Ajustes menores cerrados:** `QueueAndAutomixEngine.ts` sube `queueVersion` al descartar duplicados de radio en `tick()`; `lantifyControlBridge.ts` y `App.tsx` rechazan `next` con `NOT_FOUND` si el salto no avanzó; `src/main/index.ts`, `songRequestsModule.ts` y `CloudMusicConnector.ts` dejan pasar los timeouts reales (8,5 s / cierre de ventana) sin emitir falso `UNSUPPORTED` ni envenenar `ctlDedupe`; `CloudFlyersService.ts` añade `readBoundedResponseBody` y validación temprana de `content-type` para abortar descargas que superen 2 MB durante el stream.
- **Verificación unitaria, carga/estrés y E2E:** `npm run typecheck`, `npm run build`, **97 archivos / 510 pruebas unitarias** (incluyendo ráfagas de 250 `ctl` + 20 ticks de cola, 50 ciclos de estrés de ganancia/pitch, aborto de streams de flyers y 10 `replaceItems` concurrentes) y **2 pruebas E2E Playwright** (`appFlow.spec.ts` y `polish.spec.ts`) en verde.
- **Sin pendiente para Lantify:** nube v1.2 ya desplegada y contrato idéntico en los dos repos. Release `v3.10.0` subido a GitHub.

### 2026-12-11 · Antigravity · main (pre-publicación 3.10) · sync BPM, detección con red lenta y volumen en transiciones
- **Sync temporal en transiciones y retorno a tempo original (`src/renderer/dj/tempoAndLoudness.ts`, `App.tsx`):** `beatMatchRef` ahora valida con `shouldAutoBeatMatchTransition` que ambos decks tengan BPM confiable (`bpmConfidence >= 0.45`, rango `60–200` BPM y diferencia `<= ±6 %`), aplica ajuste temporal (`synced: false`) sin dejar `SYNC` clavado y al finalizar el crossfade desliza el pitch suavemente de vuelta a `0 %` en 4 s (`stepTempoReturnPitch`), salvo ajuste manual del DJ. Además, cargar una canción limpia `pitchPercent: 0` / `synced: false`, y volver a pulsar `SYNC` cuando ya está activo normaliza el deck.
- **Detección de BPM protegida contra buffering/red lenta (`src/renderer/dj/tempoAndLoudness.ts`, `BpmAndWaveformEngine.ts`, `App.tsx`):** `evaluateBpmSampleGate` descarta cuadros donde el reloj de la canción (`getCurrentTime()`) se estanca por buffering y reinicia la ventana tras saltos o pausas `> 400 ms`; la autocorrelación por flujo de ataques positivos rechaza buffers con `> 45 %` de huecos de silencio (`<= 0.5 %` del pico), normaliza por lag y desambigua doble tempo (`> 142 BPM`).
- **Botón Normalizar y visibilidad del desfase (`DeckPanel.tsx`, `SimpleBoothView.tsx`, `App.tsx`):** cuando el pitch está movido, se muestra el desfase exacto en BPM y `%` (con tooltip del BPM original) junto al botón **Normalizar** (y acceso `0%` en el fader) tanto en Vista DJ como en Vista Sencilla.
- **Nivelación de volumen entre canciones en transición (`src/renderer/dj/tempoAndLoudness.ts`, `App.tsx`):** durante los crossfades (cuando el `autoGain` continuo está apagado), `computeTransitionGainMatch` mide el nivel de salida vs. entrada y ajusta gradualmente la ganancia del deck entrante (tope `0.78×–1.28×`) para evitar saltos bruscos de volumen entre pistas.
- **Verificación:** `npm run typecheck`, `npm run build` y **97 archivos / 505 pruebas unitarias** (`npx vitest run --maxWorkers=2`) en verde, incluyendo `tempoAndLoudness.test.ts` (6 pruebas) y la nueva prueba de desfase/Normalizar en `deckPanel.test.tsx`.
- **Sin pendiente para Lantify:** no se tocó `docs/integraciones/lantify-musica.md` ni `localRequestPage.ts`. Versión en `package.json` se mantiene en espera de revisión con Claude antes de publicar 3.10.
- **Probar en la cabina:** validar que el retorno suave de BPM y la compensación de volumen en mezcla suenen naturales con pistas reales de YouTube/locales en parlantes, y que con red inestable el BPM no se dispare.

### 2026-12-11 · Antigravity · Proyecta 3.10 en main (sin publicar) · control desde Lantify y flyers
- Implementados en Proyecta los contratos **v1.1 y v1.2** de `docs/integraciones/BRIEF-3.10-control-lantify.md` y `docs/integraciones/lantify-musica.md` (sin modificar el contrato ni subir versión aún).
- **Capacidades y control remoto (`src/shared/lantifyControl.ts`, `CloudMusicConnector.ts`, `SongRequestsService.ts`, `songRequestsModule.ts`, `registerHandlers.ts`, `preload/index.ts`, `main/index.ts`):** `caps: ['ctl', 'flyers']` en `auth`; validación Zod de órdenes `ctl` → `ctlres` (`next`, `pause`, `resume`, `volume`, `play`, `enqueue`, `remove`, `move`, más v1.2 `remove { now: true }` sin `queueVersion`); dedupe de los últimos 200 `id` por 10 min (incluyendo peticiones concurrentes en vuelo via `ctlInFlight`); candado del DJ («Bloquear control remoto desde la caja» en `SettingsAccount.tsx` + badge discreto en la barra superior) que responde `DJ_LOCKED`.
- **Cola y puente de ejecución (`QueueAndAutomixEngine.ts`, `lantifyControlBridge.ts`, `App.tsx`):** `queueVersion` incremental en cada mutación de cola; envío `{ t:'queue' }` con debounce 250 ms, cada 15 s y al reconectar (`ready`), con `source: 'lantify'` y hasta 100 filas; `remove { now: true }` descarta la canción activa de la sesión y reutiliza el salto a la siguiente.
- **Flyers de la nube en Pantalla 2 (`CloudFlyersService.ts`, `usePromoStore.ts`, `promoCard.ts`, `promoDriver.ts`):** descarga validada (https, ≤ 2 MB, jpg/png/webp) a caché local en `userData/cloud-flyers-cache` (límite 50 MB, limpieza de archivos huérfanos), persistencia offline, rotación según `days`/`start`/`end` (con cruce de medianoche) y `seconds` propios alternando con promos locales, con caída automática a tarjeta de texto si falla la imagen.
- **Chat y pedidos v1.2 (`ChatHistoryService.ts`, `CloudMusicConnector.ts`, `MessagesCenter.tsx`):** `chatreset` entrante limpia memoria y SQLite sin responder otro `chatreset`; botón «Borrar chat» en cabina con confirmación (`¿Borrar todo el chat? También se borra en la caja.`); pedidos `table: 'Caja'` con `client` `pos-caja-<tenant>` aceptados y mostrados como `Caja · <nombre>`.
- **Verificación:** `typecheck`, **96 archivos / 498 pruebas unitarias** y `build` en verde (incluyendo `lantifyControl.test.ts`, `cloudFlyersService.test.ts`, `lantifyControlBridge.test.ts` y `messagesCenter.test.tsx`).
- **Recordatorio de publicación:** Claude Code despliega la nube nueva de Lantify (con el OK de Luis) **antes** de subir `package.json` a `3.10.0` y publicar el release de Proyecta 3.10. Sin pendiente nuevo para Lantify (el contrato queda idéntico).

### 2026-12-10 · Claude Code · contrato v1.2 (reseteo del chat, quitar la que suena, pedir con DJ) · para Antigravity
- **Contrato v1.2** en `docs/integraciones/lantify-musica.md` (idéntico en los dos repos): `chatreset` en ambos sentidos, `ctl remove {now:true}` y `POST /v1/music/mine/request`.
- **Lantify ya hecho:** nube (`DELETE /mine/chat`, `/mine/request`), POS (pestañas En vivo/Pedidos/Pantallas/Mesas/Conexión, «Borrar chat», «Quitar la que suena», pedir canción con DJ).
- **Pendiente para Proyecta (Antigravity):** sección «v1.2» de `docs/integraciones/BRIEF-3.10-control-lantify.md` (más todo lo de 3.10 que sigue pendiente): manejar `chatreset`, botón «Borrar chat» en la cabina y `remove {now:true}`.

### 2026-12-09 · Claude Code · contrato v1.1 (control desde la caja y flyers) · para Antigravity
- **Contrato v1.1** en `docs/integraciones/lantify-musica.md` (idéntico en los dos repos; ya incluye `googleReview` de 3.9.0): `caps`, `ctl`/`ctlres`, `queue`, `promos` y los flyers con imagen. Los marcos usan `t`.
- **Lantify ya hecho:** nube (`music.ts`, `0042_music_ctl_flyers.sql`, imágenes en el KV `media/<tenant>/<sha256>`), servidor del POS (`/api/proyecta/control|queue|search|flyers`, permiso `music`, auditoría), botón **Música** en la barra de la caja y tarjeta **Publicidad en pantallas** en Oficina → Proyecta.
- **Pendiente para Proyecta (Antigravity):** implementar todo lo de `docs/integraciones/BRIEF-3.10-control-lantify.md`: `caps` en `auth`, `ctl`/`ctlres` con dedupe de `id` (200 ids, 10 min), candado del DJ (`DJ_LOCKED`), versión de cola (`STALE_QUEUE`), `queue` en cada cambio y cada 15 s, y flyers en Pantalla 2 con caché local y caída a tarjeta de texto.
- **No se tocó código de Proyecta.** La nube nueva se despliega antes de publicar Proyecta 3.10 (Claude Code, con el OK de Luis).

### 2026-12-08 · Antigravity · Proyecta 3.9.2 · publicación
- **Calidad de audio Master vs PFL:** en `AudioDspEngine.ts` el limitador Master pasó a techo transparente (`threshold: -0.3`, `ratio: 4`, `knee: 6`, `attack: 0.006`, `release: 0.25`) y los filtros neutros (`colorFilter === 0`, `keyShift === 0`) usan `peaking` con `gain: 0` (ganancia unitaria sin desfase en vez de `allpass`); en `useMixerStore.ts` `autoGainEnabled` arranca apagado (`false`) y en `App.tsx` usa curva suave (`[0.82, 1.25]`) cuando se activa, además de resincronizar EQ/filtro/eco al cargar pista o apagar Pulso; `reg-bass-swap` suavizado en `transitionCurves.ts` (`-18 dB`, filtro máx. `0.22`).
- **Horarios de géneros en Modo Pulso:** creado `src/renderer/dj/pulso/schedulePlanner.ts` con franjas por hora (soporte de cruce de medianoche, ej. `22:00` a `02:00`, preset de 3 horarios de bar, rotación entre 2+ géneros o permanencia en 1), persistencia `scheduleSlots` en `usePulsoStore.ts`, UI completa en `PulsoSettings.tsx` (`Horarios y géneros`) y badge en vivo en `PulsoControl.tsx`.
- **Mejoras del motor Pulso:** `scoreCandidate.ts`, `QueueAndAutomixEngine.ts` y `App.tsx` aplican los géneros del horario activo, permiten saltos directos entre géneros dentro del horario, suman afinidad armónica Camelot y progresión suave de BPM (con normalización mitad/doble), y usan `searchGenreTracks` (`searchYouTube`) como puente si la radio de YouTube no trae canciones del género programado.
- **Sin pendiente para Lantify:** no cambió `docs/integraciones/lantify-musica.md` ni `localRequestPage.ts`.
- **Probar en la cabina:** comparar salida Master vs PFL con bajos pesados en parlantes reales, y validar cambio automático entre franjas horarias con 1 y 2+ géneros.

### 2026-12-08 · Antigravity · Proyecta 3.9.1 · publicación
- Spec aprobado con ajustes de Claude Opus (`docs/superpowers/specs/2026-12-08-proyecta-3-9-1-design.md`) e implementado en 3 worktrees paralelos (`B1`, `B2`, `B3`) integrados en `main` junto con la medición real de `dtSec` y ancla de beat en `App.tsx` (`2f7138b`).
- **Bloque 1 (Sincronía y red lenta):** `DualDeckMediaSync` solo usa `muxed` al cargar y nunca cambia la fuente de audio en vivo; `checkVideoHealth()` degrada calidad y oculta video atrasado (`hide-video`) manteniendo la prueba de no-congelamiento 3.8.0; aviso `Conexión lenta detectada` con `Usar solo locales ahora`, `avoidSlowYouTube` solo para Automix, precarga `stream:warm` de 3 pistas e historial en Ajustes › Video y pantallas.
- **Bloque 2 (Karaoke centrado, sincronía y Vista Sencilla):** centrado simétrico real en Pantalla 2 (`cx === w/2` sin promo) con cuenta regresiva de 4 puntos en intros >4 s; reloj directo en rAF con histéresis de crossfade (+0,08), Enhanced LRC `<mm:ss.xx>`, compensación `outputLatency + baseLatency + pitchLatency + speakerLatencyMs` con calibración por toque en `KaraokeSettings`, ajuste a frase en 2 toques y aviso de desfase >2 s con LRCLIB; Vista Sencilla con pestaña `Sugeridas`, chips dinámicos de género y panel de karaoke colapsado a 1 línea.
- **Bloque 3 (Pulso DJ real y géneros):** léxico ampliado (`rap-hiphop` incl. Nanpa Básico, `cumbia`), eliminada la herencia de género `'before'`, tope `playedInTanda <= targetInTanda` (sin `4/3`), guardia anti-repetición de artista 45 min, medición real `dtSec` y normalización mitad/doble de BPM (desempate sin contradecir léxico), `estimateBeatAnchor` para `reg-bass-swap` con respaldo `clean-outro` y controles `Mantener género` / `Siguiente`.
- **Verificación:** `typecheck`, **92 archivos / 478 pruebas unitarias**, `build` y **2 pruebas E2E** de Playwright en verde sobre `3.9.1`.
- **Sin pendiente para Lantify:** no cambió `docs/integraciones/lantify-musica.md` ni `localRequestPage.ts`.
- **Probar en la cabina:** centrado de letra en Pantalla 2 física, calibración de `Latencia de parlantes` en parlantes/Bluetooth reales, transiciones `reg-bass-swap` en pista y degradación automática de video con red lenta real.

### 2026-12-07 · Codex · Proyecta 3.9.0 · integración y cierre
- Retomado el trabajo de Antigravity por instrucción de Luis, sin usar Claude Code: P1 ya estaba en `main`; completados e integrados P2 Mensajes (`470b1e2`), P4 Pulso (`cd11499`) y P3 Karaoke (`bfc8151`). Spec reevaluado por Codex y publicación autorizada por Luis.
- Mensajes: archivo local SQLite v7, historial por fecha paginado, reconciliación de IDs provisionales 1:1, limpieza de turno inmediata al iniciar/cerrar, a medianoche y manualmente. Karaoke: ±30 s punta a punta, sincronizar primera línea, rebúsqueda, estados claros, cuatro estilos con zonas seguras y panel en Vista Sencilla.
- Pulso: duración y disparo coordinados, salida pendiente hasta confirmación y protección de buffering, límites de recorte en todos los caminos, tandas cortas/normales, BPM mitad/doble con confianza real o confirmación manual. Las intervenciones manuales liberan efectos sin saltar la curva ni restaurar ajustes viejos al terminar.
- Revisión cruzada cerrada con regresiones: respuestas antiguas de letras no pisan refresh/desfase manual; energía constante no inventa BPM; atajos no interfieren con diálogos; viñeta conectada al compositor y persistida. Iconos incluidos en el instalador, foco/teclado y movimiento respetado desde el arranque. Versión y lockfile actualizados a `3.9.0`.
- Verificados `typecheck`, **91 archivos / 460 pruebas** y `build`. QA en Electron dev con video y letras sintéticos: DJ/Sencilla/Ajustes/Mensajes a 1366×768 y cuatro estilos en Pantalla 2 a 1920×1080; mismo canvas maestro y tres audios al alternar vistas. Capturas locales en `.impeccable/review/39-*.png`; no se agregan al repo.
- **Probar en la cabina:** micrófono, cue/altavoces, tono y quitar voz del instalador, eco/mezclas en parlantes y proyector físico. La medición local ~60 cuadros/s no sustituye esa prueba.
- **Pendiente para Lantify (heredado de la base 3.9):** copiar contrato `docs/integraciones/lantify-musica.md` y página `localRequestPage.ts` a `cloud/api-worker/src/musicPage.ts`; permitir `googleReview` opcional en `info`/`ready`. No se editó el repo de Lantify ni se añadió un protocolo nuevo para el historial de mensajes.
- **Publicación verificada:** tag `v3.9.0` en `d0b4591`, [CI en verde](https://github.com/LuisfNarvaez01/TubeDeckVDJ/actions/runs/47942923379) y [release estable](https://github.com/LuisfNarvaez01/TubeDeckVDJ/releases/tag/v3.9.0) con instalador, `latest.yml` y blockmap completos; versión/ruta/tamaño de actualización coinciden. También pasaron las **2 pruebas E2E** de Electron. Worktrees conservados para recuperación.

### 2026-12-07 · Codex · feat/p39-p4-pulso
- Pulso coordina el disparo con la duración planeada, conserva el recorte de salida hasta confirmar transición e ignora el VU detenido por buffering; seek y desactivación reinician el detector.
- Se restauran los ajustes originales de EQ, filtro y eco al completar o cancelar; los cambios manuales liberan Pulso. BPM mitad/doble, fundido por falta de BPM/confianza y cola de eco gradual.
- Nueva sección Ajustes › Modo Pulso con cinco preferencias persistentes e historial VirtualDJ; tandas cortas desde la próxima tanda y prioridad QR conservada. Verificados typecheck, 414 pruebas y build; captura pendiente de integración para reutilizar la instancia Electron del orquestador. Probar en la cabina: eco audible, buffering real y restauración de DSP con hardware.

### 2026-12-07 · Antigravity · Proyecta 3.9.0 en main (sin publicar)
- Spec aprobado por Claude Opus 5.5 (`docs/superpowers/specs/2026-12-07-proyecta-3-9-design.md`) e implementado en 5 worktrees paralelos (`A`, `B1`, `B2`, `C`, `D`) + revisión final con 3 revisores y corrección de los 15 hallazgos (`e11a9d3`). Pruebas actuales en verde: **81 archivos / 400 pruebas**, `typecheck` y `build` OK.
- **Bloque A (Reseña Google):** `src/shared/googleReview.ts`, `GoogleReviewSettings.tsx`, `SongRequestsService.ts`, `CloudMusicConnector.ts`, `GuestGateway.ts`, `localRequestPage.ts` (modal `#grev`, cooldown `30d`/`180d`, marcadores intocables intactos) y `docs/integraciones/lantify-musica.md`.
- **Bloque B1 (Vista Sencilla):** `SimpleBoothView.tsx`, `simpleMode` en `SearchBrowserTab.tsx`/`QueueTab.tsx`/`LocalLibraryTab.tsx`, selector `Vista: DJ | Sencilla` en `App.tsx` sin desmontar `<audio>` ni `<canvas ref={masterCanvasRef}>` (verificado en Electron: `sameCanvas: true` y captura 1366×768 OK).
- **Bloque B2 (Paridad VirtualDJ):** `CueLoopTempoController.ts` (`÷2`/`×2`/`Reloop`, `Quantize` con `BeatPhase`, `Slip Mode` y renombrar Hot Cues), `DeckPanel.tsx` (tono real `-4..+4` AudioWorklet + `Sin voz` sincronizado con `useKaraokeAudioStore`), `JogWheel.tsx` (`VINYL | CDJ`), `MixerCenter.tsx` + `faderStart.ts` (`F.START` manual).
- **Bloque C (Modo Pulso):** `src/renderer/dj/pulso/*` (`silenceTrim.ts`, `transitionPlanner.ts`, `transitionCurves.ts`, `energyCurve.ts`, `tandaPlanner.ts`), `PulsoControl.tsx`, `usePulsoStore.ts`, `automixInsights.ts`, `QueueAndAutomixEngine.ts` (apagado por defecto = paridad 3.8) y migración SQLite v6 (`cue_in_sec`).
- **Bloque D (Historial VirtualDJ):** `vdjHistoryParser.ts`, `VdjHistoryService.ts` (solo lectura incremental, SQLite v5), `VdjHistoryPanel.tsx`, `VdjHistorySettings.tsx`, `vdjQueueBuilder.ts`, `shared/externalHistory.ts` conectado a `buildAutomixInsights` en `registerHandlers.ts:795`.
- **Pendiente para Lantify:**
  - Copiar `docs/integraciones/lantify-musica.md` al repo de Lantify POS (mantener idéntico).
  - Copiar `src/main/services/localRequestPage.ts` (`GUEST_HTML`, `GUEST_CSS`, `GUEST_JS`) a `cloud/api-worker/src/musicPage.ts`.
  - En `cloud/api-worker/src/music.ts` (`MusicRoom` / endpoints `/v1/music/*`): dejar pasar el campo opcional `googleReview` dentro de `t: 'info'` (`GET .../api/info`) y enviarlo en `t: 'ready'` cuando el negocio vinculado configure su enlace de reseñas en Administración de Lantify POS.
- **Probar en la cabina (hardware real):** (1) Pantalla 2 a 60 fps al alternar `DJ ↔ Sencilla`; (2) tono real `-4..+4` y `Sin voz` en el instalador empaquetado; (3) detección real de carpeta `VirtualDJ/History` en Windows; (4) Smart Cue In/Outro y curvas `eq-swap` / `filter-sweep` / `echo-cut` de Pulso en parlantes. *(Nota: `src/renderer/styles/index.css` tenía cambios locales sin commitear previos al arranque — se dejaron intactos.)*

### 2026-12-07 · Claude Code · 3.8.0 publicada
- Este archivo `AGENTS.md` se creó como contexto compartido con Antigravity y Codex.
- 3.8.0 en `main` (`b6a02dc`, tag `v3.8.0`), con el instalador publicado. La nube de Lantify está desplegada (`b0e037d3`).
- Lo que trae la 3.8.0:
  - Se recupera el video congelado.
  - Precarga de streams con caché en SQLite.
  - Pegar una playlist de YouTube.
  - QR con texto arriba y logo abajo.
  - Posición en la cola en el celular.
  - Automix inteligente: oficial o ≥ 1M vistas, géneros vecinos, novedad.
  - Promos del negocio: flyers y tarjeta generada, ventana emergente en el celular y rotación en Pantalla 2.
  - Karaoke completo: letra LRCLIB, turnos, puntaje con o sin micrófono, duelo, reacciones, tono ± y quitar voz.
  - `motionLevel`.
  - Requisitos del sistema en `docs/requisitos-del-sistema.md`.
- El diseño de la 3.8 está en `docs/superpowers/specs/2026-12-04-proyecta-3-8-design.md`.
- El contrato es idéntico en los dos repos. La página del cliente se copió a la nube.

### 2026-12-07 · Codex · feat/p39-p3-karaoke
- Completado P3: desfase ±30 s persistido, primera línea sincronizable y búsqueda LRCLIB con identidad/versiones, texto sin tiempos y rebúsqueda.
- Cuatro diseños de letra con carril reservado para promos/QR/OSD, ajuste de líneas largas y modo reducido; controles de Karaoke en Vista Sencilla sobre el deck audible.
- Corregidas carreras de respuesta al cambiar pista/rebuscar y conservación del desfase mientras llega la letra; «Mostrar de todos modos» solo aplica a la pista actual.
- Pruebas de SQLite real, IPC, controlador, canvas y controles de Vista Sencilla. Probar en la cabina: tono/sin voz, micrófono y Pantalla 2 física. Capturas e integración visual final a cargo del orquestador, con una sola instancia Electron.
