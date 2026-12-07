# Proyecta 3.9.0 · Spec de diseño (Reseña Google, Vista Sencilla + Paridad VDJ, Modo Pulso, Historial VirtualDJ)

- **Fecha:** 7 dic 2026
- **Versión objetivo:** `3.9.0` (publicación **solo con OK explícito de Luis**)
- **Base:** `main` (`2d0349e`, Proyecta `3.8.0` con 340 pruebas en verde)
- **Estado:** APROBADO por Claude Opus 5.5 (con los 7 ajustes incorporados).

---

## Decisiones confirmadas de Luis

1. **Aprobación previa con Opus:** Pausar tras escribir este Spec para que **Claude Opus** evalúe el plan y el método antes de escribir código (Opus solo evalúa; nunca codifica).
2. **Nombre del Modo DJ autónomo:** **Pulso** — corto, moderno, evoca el latido y energía de la pista.
3. **Momento de "Califica en Google":** En el celular del cliente **cuando su canción pasa a aprobada (`queued`) o entra a sonar (`playing`)**, máximo **1 vez cada 30 días por celular** (`180` días si ya calificó o abrió el enlace), sin tapar ni chocar con promos activas.
4. **Cambio entre Vista Sencilla y Vista DJ + Alcance:** Selector rápido en la barra superior (recuerda última vista en `localStorage`, **nunca corta música ni Pantalla 2**) y los 4 bloques en un solo Spec para ejecución paralela por ramas/worktrees.

---

## Reglas comunes para todos los bloques

- **Modo ponytail:** El cambio más pequeño y limpio que resuelva por completo cada requisito. Cero dependencias nuevas.
- **Arquitectura modular:** Toda lógica nueva va en archivos propios probados sin DOM (`vitest`). Los archivos grandes compartidos (`App.tsx`, `OverlayCompositor.ts`, `SettingsTab.tsx`, `localRequestPage.ts`, `types.ts`) solo reciben cambios pequeños y aditivos para evitar conflictos al unir ramas.
- **IPC y seguridad:** Todo canal IPC nuevo se declara en `src/shared/ipcChannels.ts`, se valida con `zod` en `src/main/ipc/registerHandlers.ts` y se expone tipado en `src/preload/index.ts`.
- **Marcadores intocables en `src/main/services/localRequestPage.ts`:** Conservar literales `<!--nav-extra-->` (l.28), `<span class="pnav-by">by Lantify</span>` (l.29) y `<script src="/app.js"></script>` (l.138). En la página del cliente usar **solo `textContent` y `setAttribute`**, nunca `innerHTML` con datos de clientes o configuración.
- **Contrato compartido con Lantify (`docs/integraciones/lantify-musica.md`):** Todo campo nuevo debe ser **opcional** para compatibilidad hacia atrás. No editar el repo de Lantify POS (`C:\Users\Luis\Desktop\pos-system\pos-system`); documentar cada cambio requerido en la **Bitácora de `AGENTS.md`** bajo **"Pendiente para Lantify"**.
- **Diseño y UI (`DESIGN.md` y `PRODUCT.md`):** Mundo visual *"Muro de streaming de noche"*, tokens Tailwind v4 de `src/renderer/styles/index.css` (`ground`, `surface`, `raised`, `ink`, `ink-2`, `muted`, `faint`, `deck-a #22e1f0`, `deck-b #ff4fa8`, `live`, `danger`), tipografía Figtree Variable + `.font-mono-tabular`, íconos SVG `lucide-react` (**cero emojis**), texto en **español de Colombia** corto y claro, respeto estricto a `motionLevel` (`completo` / `suave` / `apagado`) y `prefers-reduced-motion`, foco visible y soporte de teclado.
- **Verificación por bloque:** `npm run typecheck`, `npm test` (`npx vitest run`) y `npm run build` en verde, más revisión visual en `npm run dev` con capturas a `1366px` de ancho (ventana principal) y `1920×1080` (Pantalla 2). No hacer commit de `graphify-out/` ni `node_modules/`.

---

## Bloque A · Ventana emergente "Califica en Google" (`feat/p39-google-review`)

### Mapeo del código existente
- `src/main/services/localRequestPage.ts:28-29,124-138,229-232,254-275,362-386,483-590,657-661`: popup de promos `#promo`, `.promo-card`, `maybePromo(info.promo)`, `loadInfo()` y `renderMine()`/`refreshMine()` con `r.state` (`searching | pending | queued | playing | played | rejected`).
- `src/main/services/GuestGateway.ts:73-86`: `info(origin)` construye el payload `/api/info`.
- `src/main/services/SongRequestsService.ts:34,39-57,215-245`: `GuestPageSettings` guardado en `requests.page`.
- `src/main/services/CloudMusicConnector.ts:54-58,155-157,473-476`: `StoredCloud` (`business: { name, slug } | null`), `posLinked()` y `sendInfo()`.
- `src/main/services/LantifyAccountService.ts:43-62,207-221`: `AccountStatus.plan` (`'proyecta'` vs plan POS) y `business`.
- `src/renderer/components/SettingsTab.tsx:145-163` y `SongRequestsCard.tsx:37-396`: sección Ajustes › Cabina y pedidos.

### Diseño e implementación
1. **Esquema y validación pura (`src/shared/googleReview.ts`):**
   - Tipo `GoogleReviewConfig`:
     ```ts
     export interface GoogleReviewConfig {
       enabled: boolean;
       url: string;
       message: string; // máx. 120 chars; default: "¿La estás pasando bien? Déjanos 5 estrellas en Google."
       source?: 'ecosystem' | 'local'; // solo informativo para el cliente/UI
     }
     ```
   - `parseGoogleReviewUrl(raw: string): string | null`: exige `https:`, rechaza credenciales embebidas (`user:pass@`), puertos no estándar y valida host permitido de Google (`g.page`, `search.google.com`, `maps.app.goo.gl`, `google.com`, `www.google.com`, `maps.google.com`, `*.google.com` en ruta `/maps` o `/search`). Normaliza espacios; si no es válido, devuelve `null` (nunca renderiza ni envía enlace inseguro).
   - `sanitizeGoogleReviewMessage(raw?: string): string`: recorta a 120 caracteres y limpia saltos de línea.

2. **Origen ecosistema vs Proyecta independiente (`SongRequestsService.ts` + `CloudMusicConnector.ts` + `GuestGateway.ts` + `docs/integraciones/lantify-musica.md`):**
   - Nombre único de campo en todo el contrato, estado persistido y UI: `googleReview`.
   - `GuestPageSettings` suma campo opcional `googleReview?: GoogleReviewConfig` (guardado en `requests.page`, validado con Zod usando `googleReviewSchema`).
   - En `CloudMusicConnector`: el mensaje WS `ready` del Worker podrá incluir opcionalmente `googleReview?: GoogleReviewConfig | null` cuando el negocio esté vinculado en Lantify POS. Ese valor se persiste dentro de `StoredCloud` (`googleReview?: GoogleReviewConfig | null`) para seguir funcionando en la red del local (LAN) aunque falle internet. Si `StoredCloud.googleReview` está definido y válido, **tiene prioridad** (`source: 'ecosystem'`) sobre la config local de Proyecta; si usa plan `proyecta` independiente, modo LAN sin nube o la nube aún no envía `googleReview`, usa `GuestPageSettings.googleReview` (`source: 'local'`).
   - `GuestGateway.info()` incluye `googleReview: { url, venueName, message, source } | null` **solo** si `enabled && parseGoogleReviewUrl(config.url)` es válido.
   - Actualizar `docs/integraciones/lantify-musica.md` añadiendo los campos opcionales `googleReview` en `ready` y en `GET .../api/info` / `t: 'info'`.

3. **Configuración en UI (`src/renderer/components/GoogleReviewSettings.tsx` en `SettingsTab.tsx` › Cabina y pedidos):**
   - Si el venue está vinculado con reseña del ecosistema (`StoredCloud.googleReview`), muestra la tarjeta en modo lectura indicando *"Configurado desde tu negocio en Lantify POS"* + vista previa del enlace y opción informativa de editarlo en Lantify.
   - Si es Proyecta independiente o no hay enlace del ecosistema, muestra: interruptor **"Pedir reseña en Google al público"**, campo HTTPS (**URL o enlace de reseña en Google**, con validación inmediata y botón **"Probar enlace"**) y campo corto **"Mensaje"** (120 caracteres) + botón Guardar conectado a `requests:page-settings`.

4. **Ventana emergente en la página del cliente (`src/main/services/localRequestPage.ts`):**
   - Nuevo modal accesible `#grev` (hermano de `#promo`) estilizado con el tema del local (`theme`), ícono SVG estrella inline (sin emojis), nombre del local, mensaje configurado y dos botones: **"Calificar en Google"** (`<a target="_blank" rel="noopener noreferrer">` con `setAttribute('href', safeUrl)` solo tras revalidar `https://` de Google en JS) y **"Ahora no" / "Ya califiqué"**. Todo texto insertado con `textContent`.
   - **Disparador en `GUEST_JS`:**
     - En `renderMine()`, si alguno de los pedidos de este celular pasa a estado `queued` o `playing`, emite evento interno `onTrackAccepted()` (1 vez por sesión de pedido).
     - En lugar de mostrar en el instante exacto de envío, espera `1500 ms` tras confirmar que el pedido quedó `queued` o `playing` y **verifica**:
       1. `info.googleReview && info.googleReview.url` válido.
       2. No hay `#promo` visible en ese momento (si `#promo` está abierto, pospone hasta que cierre `#promo`).
       3. Cooldown reutilizando `venueKey` y `store` existentes en `localRequestPage.ts:283-287`: si pulsó *"Calificar en Google"* o *"Ya califiqué"* → espera `180` días; si cerró con *"Ahora no"* → espera `30` días. *(Nota aceptada: como el servidor LAN y la nube usan orígenes HTTP distintos, el cooldown no se comparte entre ambos orígenes.)*
   - Recordar en Bitácora: **Pendiente para Lantify: copiar `localRequestPage.ts` a `cloud/api-worker/src/musicPage.ts` + copiar `docs/integraciones/lantify-musica.md` + dejar pasar `googleReview` en `sendInfo` / `/api/info` y `ready` en `cloud/api-worker/src/music.ts` + UI en Administración POS.**

### Criterios de terminado y pruebas (`Bloque A`)
- `tests/unit/shared/googleReview.test.ts`: rechaza `javascript:`, `http:`, URLs no-Google (`evil.com`, `https://google.com.evil.tld/maps`), credenciales embebidas y puertos no estándar; acepta `https://g.page/r/...`, `https://search.google.com/local/writereview?placeid=...`, `https://maps.app.goo.gl/...`; valida truncamiento a 120 chars.
- `tests/unit/main/guestGatewayGoogleReview.test.ts`: verifica persistencia en `StoredCloud`, prioridad `ecosystem > local`, exclusión cuando `enabled = false` o URL inválida, y presencia en `GuestGateway.info()`.
- `tests/unit/main/localRequestPage.test.ts`: verifica marcadores intocables intactos (`pnav-by`, `nav-extra`, `/app.js`), ausencia de `innerHTML` en lógica `#grev`, reutilización de `store` y lógica de cooldown `30d` / `180d`.

---

## Bloque B1 · Vista Sencilla tipo YouTube (`feat/p39-simple-view`) y Bloque B2 · Paridad VirtualDJ en Vista DJ (`feat/p39-vdj-parity`)

*(Dividido en 2 ramas/worktrees independientes sin archivos en común para paralelismo real y evitar colisiones.)*

### Mapeo del código existente
- `src/renderer/App.tsx:442,555-574,785-808,862,1705,2110,2335-3268`: `<audio>` ocultos (`2337-2343`), `<canvas ref={masterCanvasRef}>` (`VideoPreviewBar` stage), `previewContainersRef`, `dsp.setKeyShift` (`862,1705`), `startUnifiedCrossfade`.
- `src/renderer/components/DeckPanel.tsx:49-149,518-899` (incl. selector actual `keyShiftSemitones` `-6..+6` en `639-723`), `MixerCenter.tsx:9-312`, `VideoPreviewBar.tsx:9-40,64-324`, `ui/JogWheel.tsx:5-238`, `ui/RgbWaveformStrip.tsx:10-196`.
- `src/renderer/components/KaraokeSettings.tsx:24-55`, `karaoke/karaokeAudio.ts:11-47`, `karaoke/deckStage.ts:34-116`, `audio/AudioDspEngine.ts:532-563`.
- `src/renderer/dj/CueLoopTempoController.ts:15-236`, `BeatPhase.ts:15-67`, `HarmonicKey.ts:36-144`, `BpmAndWaveformEngine.ts:1-111`.
- `src/renderer/components/SearchBrowserTab.tsx:19-28`, `QueueTab.tsx:30-47`, `RequestsTab.tsx:10-21`, `LocalLibraryTab.tsx:30-40`.

### Regla arquitectónica inviolable al cambiar de vista (B1)
- El cambio entre **Vista DJ** y **Vista Sencilla** en `App.tsx` **jamás desmonta**:
  1. Los elementos `<audio>` (`masterSinkAudioRef`, `cueSinkAudioRef`, `cuePreviewAudioRef`).
  2. `<canvas ref={masterCanvasRef}>` ni su `WebGLVideoCompositor` + `startOutputRtcSender` (si Pantalla 2 está abierta, sigue emitiendo a 60 fps sin parpadeo ni reconexión).
  3. Las instancias de `DualDeckMediaSync`, `AudioDspEngine`, `CueLoopTempoController` y `QueueAndAutomixEngine`.
- Implementación limpia: `<VideoPreviewBar part="stage">` (dueño de `masterCanvasRef`) permanece montado en una sola ruta estable de JSX cuya posición/tamaño visual cambia por CSS al alternar `dj ↔ simple` (y controles DJ no usados quedan ocultos con `hidden`/`display:none` — cero desmontaje).

### B1 · Vista Sencilla (`feat/p39-simple-view`, `src/renderer/components/SimpleBoothView.tsx`)
Pensada para administrador, mesero o cajero sin conocimientos de DJ: cero términos técnicos (`Pitch`, `EQ`, `PFL`, `Sync`, `Jog`, `Crossfader`, `Camelot`).
- **Selector rápido en barra superior (`App.tsx`):** Segmented control accesible **`Vista: DJ | Sencilla`** (`localStorage` `proyecta.viewMode`, default `'dj'`). Al cambiar, música, cola, pedidos y Pantalla 2 continúan sin cortes.
- **Disposición de la Vista Sencilla (2 columnas claras a `1366×768` y `1920×1080`):**
  - **Columna principal izquierda (~64%):**
    1. **Tarjeta "Sonando ahora":** Previa en vivo de Pantalla 2 (slot visual compartido para el stage persistente de `masterCanvasRef` + nombre limpio de canción + origen si vino de mesa/pedido), barra de progreso sencilla clickeable para adelantar/retroceder, y **controles claros**: **Reproducir / Pausar**, **Siguiente canción** (dispara `startUnifiedCrossfade` automático hacia el otro deck para nunca cortar en seco), **Volumen Master** (slider horizontal simple), y botón rápido **Pantalla 2** (`Abrir / Cerrar Pantalla 2`). *(El control de Pulso se monta tras integrar C en el paso de merge.)* Si hay error de carga, botón **"Intentar otra versión"**.
    2. **Buscador tipo YouTube:** Reutiliza `SearchBrowserTab` con `simpleMode?: boolean` (aditivo: oculta selectores de `Deck A` / `Deck B` / `Crate` y deja **solo 2 botones claros por canción**: **"Poner ahora"** — carga en el deck libre y hace transición automática suave de 3 s — y **"+ A la cola"**). Incluye chips rápidos de bar (**Todos**, **Karaoke**, **Vallenato**, **Salsa**, **Reggaeton**, **Popular/Despecho**, **Más tocadas**). También pestaña rápida **"Archivos del PC"** (`LocalLibraryTab` simplificado con `simpleMode?: boolean`).
  - **Columna derecha fija (~36%, `"Qué sigue"`):**
    - Pestañas simples **"En cola (N)"** (`QueueTab` con `simpleMode?: boolean`: sin combos de curva de fade, solo orden, subir a siguiente, quitar y estado "Suena a las HH:MM") y **"Pedidos QR (N)"** (`RequestsTab` con aprobar/rechazar en 1 clic y activar piloto automático).

### B2 · Paridad VirtualDJ en Vista DJ (`feat/p39-vdj-parity`, sin inflar la pantalla)
Llevar las funciones reales de VirtualDJ que hoy faltan en `DeckPanel`, `CueLoopTempoController`, `JogWheel` y `MixerCenter`, aprovechando los motores que ya existen (`BeatPhase`, `karaokeAudio`, `HarmonicKey`):
1. **Tono real unificado y Quitar Voz directos en cada Deck (`DeckPanel.tsx` + `App.tsx`):**
   - Reemplazar el control actual de tono falso (`-6..+6` con `dsp.setKeyShift` en `DeckPanel.tsx:639-723` y `App.tsx:862,1705`) para que ese mismo control de tono en `DeckPanel` use el tono real vía AudioWorklet `karaokeAudio.setDeckPitch(deck, semitones)` acotado a **`-4..+4`**, manteniendo un único estado en `useKaraokeAudioStore` (sincronizado automáticamente con `KaraokeSettings`). Dejar `dsp.setKeyShift` en neutro (`0`).
   - Añadir botón compacto **`Sin voz`** en el deck conectado a `karaokeAudio.setDeckVocalReduction(deck, on)` mediante `useKaraokeAudioStore`.
2. **Controles VirtualDJ faltantes en `CueLoopTempoController.ts` y `DeckPanel.tsx`:**
   - **Loop `÷2` / `×2` y `Reloop`:**
     - `halveLoop()` / `doubleLoop()`: divide o duplica `(outSec - inSec)` en vivo manteniendo `inSec`.
     - `reloop()`: reactiva el último loop guardado sin redefinir `IN`/`OUT` (y si estaba apagado fuera del rango, salta a `inSec` y lo activa).
   - **`Quantize (Q)` (ajuste al pulso):**
     - usando `BeatPhase.ts` (`estimateBeatAnchor`, `beatPhase`) con el `bpm` y `beatOffsetSec` detectados: cuando `quantize` está activo por deck, `triggerHotCue`, `setLoopIn/Out` y `triggerAutoLoop` ajustan la marca al beat más cercano (`snapToBeat`), siempre dentro de `[0, duration]`. **Si no hay `bpm` detectado (`null` o `<= 0`), `Quantize` no ajusta nada.**
   - **`Slip Mode (SLIP)`:**
     - Nueva máquina pura en `CueLoopTempoController` (`startSlip()` / `endSlip()`): mientras `SLIP` está activo durante un `Loop Roll`, `Scratch/Jog` o `Hot Cue`, registra un reloj fantasma en segundo plano (`ghostBaseSec + (now - ghostStartedMs) * rate / 1000`); al soltar, salta sin pausa al punto donde iría la canción en tiempo real.
   - **Renombrar Hot Cues:** Clic derecho o botón de edición pequeño en tooltip/menú rápido del Hot Cue para editar `HotCue.label` (máx. 16 chars) y persistirlo vía `upsertTrackMeta`.
   - **Modo Plato `VINYL / CDJ` (`JogWheel.tsx`):** Toggle en el plato: en `VINYL` tocar y mover pausa temporalmente para *scratch/backspin* real; en `CDJ` solo ajusta fase (*pitch bend*) sin detener la reproducción.
   - **`Fader Start` opcional (`MixerCenter.tsx` + `useMixerStore.ts`):** Toggle compacto `F.START` (apagado por defecto): **solo responde cuando el DJ mueve manualmente el fader de canal** (nunca en crossfades automáticos o cambios programáticos). Subir desde `0` arranca `Play`; bajar a `0` pausa y vuelve al `mainCueSec`.

### Criterios de terminado y pruebas (`Bloque B1` y `Bloque B2`)
- `tests/unit/renderer/simpleBoothView.test.tsx` (`B1`): verifica Vista Sencilla ("Sonando ahora", "Poner ahora", "+ A la cola", "Siguiente canción", ausencia de controles complejos DJ) y persistencia de la misma instancia DOM del `<canvas>` maestro al alternar `dj ↔ simple`.
- `tests/unit/renderer/cueLoopTempoController.test.ts` (`B2`): ampliar pruebas para `halveLoop`, `doubleLoop`, `reloop`, `snapToBeat` (Quantize con BPM y no-op sin BPM), `Slip Mode` (salto a posición fantasma al soltar) y `renameHotCue`.
- `tests/unit/renderer/deckPanel.test.tsx` (`B2`): actualizar rango real de tono `-4..+4` conectado a `karaokeAudio`, verificar `Sin voz`, `Loop ÷2`/`×2`/`Reloop`, `Quantize` y `SLIP`, manteniendo compatibles los selectores existentes (`Hot Cue 1..8`, `SYNC`, `TAP`, `Loop 4`, `Jog Wheel Deck A`).
- `Fader Start` (`B2`): prueba verificando disparo al mover el fader manualmente y no-op ante cambios programáticos.

---

## Bloque C · Modo DJ Autónomo "Pulso" (`feat/p39-pulso`)

### Mapeo del código existente
- `src/renderer/dj/QueueAndAutomixEngine.ts:20,40-99,697-842`: `tick()`, `AutomixFadeType`, `onlyRequests`, `isManualDeck`, `ensureAutoSuggestionQueued`.
- `src/renderer/App.tsx:639-681,1007-1043`: `startUnifiedCrossfade` y animación en rAF.
- `src/renderer/dj/automix/*`: `genreLexicon.ts`, `genreOf.ts` (13 géneros + `LINKS`), `momentSeeds.ts`, `qualityFilter.ts`, `scoreCandidate.ts`.
- `src/main/services/automixInsights.ts:1-59`: `sameSlot`, `topSlotTracks`, `buildAutomixInsights`.
- `src/main/services/RecommendationEngine.ts:65-338` y `TasteFeedbackService.ts:11-219`: pipeline `Source -> Filter -> Score -> Select`.
- `src/renderer/audio/AudioDspEngine.ts:589-684,760-936` y `DualDeckMediaSync.ts:289-351,475-482`.

### Qué resuelve Pulso
Hoy Automix en Proyecta hace un crossfade fijo (`8 s` smoothstep) en los últimos `outroTriggerSec` sin escuchar silencio ni adaptar la mezcla al choque de BPM o género. **Pulso** reemplaza esa rigidez con un piloto automático musical real usando los analizadores Web Audio que ya están corriendo:

### Diseño en archivos nuevos (`src/renderer/dj/pulso/` + `src/main/services/automixInsights.ts` + `src/renderer/components/PulsoControl.tsx`)
*(Por defecto **Pulso está apagado (`enabled = false`)**: cuando está apagado, Automix mantiene comportamiento 100 % idéntico a la 3.8.0.)*

1. **Recorte inteligente de silencios en vivo (`src/renderer/dj/pulso/silenceTrim.ts` + migración SQLite v6):**
   - **Smart Cue In en vivo al arrancar:** Observa el medidor por deck `dsp.readVuLevel(deck)` (toma post-EQ y pre-fader en `AudioDspEngine.ts:348`, independiente del crossfader) durante los primeros `0–18 s` si la pista no tiene `cueInSec` guardado. Si detecta silencio al arranque (`< -36 dBFS` / umbral VU equivalente) antes del primer ataque, salta hacia adelante dejando `0.25 s` de respiro (tope `18 s`) y guarda `cueInSec` vía `upsertTrackMeta` (migración **v6** `ALTER TABLE track_metadata ADD COLUMN cue_in_sec REAL;` en `DatabaseService.ts`) para iniciar directo en ese punto la próxima vez.
   - **Smart Outro (salida anticipada por silencio/caída real):** Durante los últimos `35 s` de reproducción de la pista al aire, `Pulso` observa `dsp.readVuLevel(deck)`: si detecta energía sostenida por debajo de `-34 dBFS` (VU `< 0.04`) durante `2.2 s` consecutivos, dispara `shouldExitEarly = true` para iniciar la mezcla de inmediato antes de quedar en silencio o pantallas negras de YouTube.
   - **Inhibición obligatoria (aplica a Smart Cue In y Smart Outro):** Nunca actúa en pistas de karaoke (`genreOf`/título contiene karaoke), en decks marcados como manuales (`isManualDeck`), si el DJ fijó `Hot Cue 1` o `mainCueSec > 0`, ni si el EQ (Low/Mid/High) o el `colorFilter` del deck no están en neutro (`0`).

2. **Planificador y curvas de transición musical (`transitionPlanner.ts` + `transitionCurves.ts`):**
   - `planPulsoTransition(outgoing, incoming, isKaraoke)`: elige estrategia y duración (`4–12 s`) usando BPM (`decks[id].bpm`), Camelot (`HarmonicKey`), género (`genreOf`) y `hasVocals`:
     - **`eq-swap`** (`|ΔBPM| <= 8%` y géneros iguales o `isNeighbour`, no karaoke): `8–10 s`, entrante arranca con `LOW = -20 dB` y en el tramo `35–65 %` intercambia bajos (`incoming.low → 0 dB`, `outgoing.low → -20 dB`).
     - **`filter-sweep`** (`8% < |ΔBPM| <= 12%` o género vecino con diferencia rítmica): `6 s`, saliente barre `colorFilter` paso-alto (`0 → +0.55`).
     - **`echo-cut`** (`|ΔBPM| > 12%` o géneros lejanos): `3.5 s`, activa `Echo` (`3/4`, `wet 0.55`) en saliente durante `2 s` y corta limpio al entrar el siguiente tema.
     - **`smooth-fade`** (karaokes, baladas o sin BPM detectado): `smart-crossfade` de `5 s` sin tocar EQ ni filtros.
   - **Aplicación cuadro a cuadro (`src/renderer/dj/pulso/transitionCurves.ts` + `App.tsx:1007-1043`):** Función pura `evaluatePulsoTransitionCurve(strategy, progress)` que devuelve `{ crossfader, outLowDb, inLowDb, outFilter, outEchoWet }` para `progress ∈ [0, 1]`. El bucle rAF de `startUnifiedCrossfade` en `App.tsx` (propiedad exclusiva de C) aplica estos parámetros directamente sobre `dspRef` sin `setState` por frame.
   - **Restauración obligatoria (invariante de seguridad):** Al terminar la transición, al cancelar Automix, o si el DJ toca manualmente crossfader / EQ / Filter, una función pura testable `resetPulsoDeckDsp(dsp, deck)` restablece EQ/Filter/Echo del deck saliente a `0` (`allpass`, Echo off).

3. **Curva de energía y Tandas de género (`src/renderer/dj/pulso/tandaPlanner.ts` + `energyCurve.ts`):**
   - **Curva de energía por hora del negocio (`energyCurve.ts`):** Perfil configurable **`Auto (según hora)` | `Suave (Warm-up)` | `Fiesta (Peak)` | `Remate (Cierre)`**, respaldado por una **tabla explícita de energía base por cada género de `genreOf.ts`** (sin métricas externas inexistentes). En `Auto`: 16–20 h prefiere energía suave, 20–01 h sube progresivamente a peak bailable, 01 h+ combina hits altos y remates.
   - **Tandas inteligentes (`tandaPlanner.ts`):** Arma mini-tandas de **2 a 4 canciones del mismo género** antes de transicionar hacia un género vecino del grafo `LINKS` (`genreOf.ts`), **siempre cediendo prioridad inmediata a los pedidos QR de clientes**.

4. **Aprendizaje de transiciones del negocio y conexión con VirtualDJ (`src/main/services/automixInsights.ts`):**
   - Extiende `buildAutomixInsights(db, taste, external?: ExternalHistoryInsight)` con un **3.º parámetro opcional `external`** y transiciones `A → B` aprendidas (`history_entries` donde B sonó `≤ 12 min` después de A en el mismo local + `external.nextTrackMap`).
   - En `scoreCandidate.ts`: suma bono de afinidad cuando el candidato suele sonar después de la pista actual y excluye o penaliza cualquier tema reproducido en las últimas `2 h` (incluyendo `external.recentSongKeys`).
   - En `QueueAndAutomixEngine.ts`: refrescar `getAutomixInsights` al elegir siguiente canción (o con TTL `≤ 10 min` cuando Pulso está activo) para mantener al día la ventana anti-repetición de 2 h de VirtualDJ.

5. **Control independiente en UI (`src/renderer/components/PulsoControl.tsx`):**
   - Bloque C entrega `PulsoControl.tsx` como componente independiente (toggle **"Modo Pulso"**, selector `Auto / Suave / Fiesta / Remate` y estado corto estilo cabina: `Pulso · Tanda Salsa (2/3) · Mezcla EQ Swap`).
   - **Bloque C NO edita `QueueTab.tsx` ni `SimpleBoothView.tsx`**; el montaje de `<PulsoControl />` en ambos sitios se hace en el paso de integración tras unir `B1`, `B2` y `C`.

### Criterios de terminado y pruebas (`Bloque C`)
- `tests/unit/renderer/pulsoSilenceTrim.test.ts`: calcula salto en vivo desde niveles VU, respeta tope `18 s`, se inhibe si hay karaoke / deck manual / `Hot Cue 1` / EQ o filtro distinto de neutro, y dispara salida anticipada tras `2.2 s` `< -34 dBFS` en los últimos 35 s.
- `tests/unit/renderer/pulsoTransitionPlanner.test.ts`: elige `eq-swap` (±8 % + vecino), `filter-sweep` (10 %), `echo-cut` (>12 % / lejano), `smooth-fade` (karaoke), verifica `evaluatePulsoTransitionCurve` (swap de `LOW` en 35–65 %) y verifica sin DOM que `resetPulsoDeckDsp` restaura EQ/Filter/Echo al finalizar, cancelar o tocar manualmente.
- `tests/unit/renderer/pulsoTandaPlanner.test.ts`: verifica paridad exacta 3.8 cuando Pulso está apagado (`enabled = false`), mantiene tandas de 2–4 temas antes de saltar a vecino `LINKS` según `energyCurve.ts`, y aplica `ExternalHistoryInsight` (transiciones A→B + anti-repetición 2 h).

---

## Bloque D · Lector de Historial Diario de VirtualDJ (`feat/p39-vdj-history`)

### Mapeo del código existente
- `src/main/services/DatabaseService.ts:247-348`: última migración **v4** (`stream_cache`), `applyMigration`, `queryAll`, `queryOne`, `run`, `getSetting/setSetting`.
- `src/main/services/HistoryAndCratesService.ts:100-174,238-345`: sesiones, `getSmartCrate`, `buildTasteProfile`.
- `src/renderer/components/HistoryAndCratesTab.tsx:48-477`: UI izquierda sesiones/entradas, derecha Smart Crates y Crates.
- `src/main/ipc/registerHandlers.ts:520,860-872,967-987`: `dialog.showOpenDialog` y rutas de sistema.

### Cómo guarda VirtualDJ su historial diario
VirtualDJ (v8 / 2021 / 2024+) escribe en Windows un archivo por día en `%USERPROFILE%\Documents\VirtualDJ\History\AAAA-MM-DD.m3u` (o dentro de `OneDrive\Documentos\VirtualDJ\History`) con comentarios extendidos `#EXTVDJ:<time>...</time><lastplaytime>...</lastplaytime><artist>...</artist><title>...</title><bpm>...</bpm><songlength>...</songlength>` y/o `#EXTINF:dur,Artista - Título` seguidos de la ruta del archivo local o URL.

### Diseño e implementación
1. **Parser puro (`src/main/services/vdjHistoryParser.ts`):**
   - Parsea archivos `.m3u` / `.m3u8` de VirtualDJ sin depender de disco ni DOM:
     - Rechaza o trunca archivos por encima del tope seguro de `5 MB` por archivo, y limpia BOM UTF-8 al inicio del archivo.
     - Extrae fecha del nombre del archivo (`YYYY-MM-DD`).
     - Lee tags XML simples de `#EXTVDJ:` (`artist`, `title`, `bpm`, `songlength`, `time`, `lastplaytime`) mediante parser ligero seguro por regex **decodificando entidades XML (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, numéricas)** sin ejecutar ni evaluar XML externo (XXE imposible).
     - Respaldo a `#EXTINF:<dur>,<display>` y si falta título/artista, deriva desde el basename del archivo limpiando prefijos de track (`01 - `), extensiones y llaves/brackets.
     - Genera `songKey` normalizado (`looseSongKey`) para cruzar con YouTube, Pulso y listas del local.

2. **Servicio e indexador SQLite (`src/main/services/VdjHistoryService.ts` + migración v5 en `DatabaseService.ts`):**
   - **Auto-detección en Windows (solo lectura):** busca recursivamente en subcarpetas (máx. **3 niveles** de profundidad) dentro de `app.getPath('documents')/VirtualDJ/History`, `%USERPROFILE%/Documents/VirtualDJ/History` y `%USERPROFILE%/OneDrive/Documents/VirtualDJ/History`; además permite configurar ruta manual (`vdj.historyFolder` en `app_settings`) desde Ajustes. Nunca modifica ni borra archivos de VirtualDJ.
   - **Migración SQLite v5 (`DatabaseService.ts`):**
     - `vdj_history_files (file_path PRIMARY KEY, day TEXT, mtime_ms INTEGER, size_bytes INTEGER)` para re-escanear **solo archivos nuevos o modificados** (cero lecturas innecesarias al arrancar).
     - `vdj_history_entries (id PRIMARY KEY, day TEXT NOT NULL, played_at INTEGER NOT NULL, title TEXT NOT NULL, artist TEXT NOT NULL, song_key TEXT NOT NULL, duration_sec REAL NOT NULL, bpm REAL, source_path TEXT NOT NULL)` con índices por `day` y `song_key`.
     - **Actualización atómica:** si un archivo `.m3u` cambió (`mtime_ms` o `size_bytes` distinto), borra sus entradas previas (`WHERE source_path = ?` o por lista de archivo) y reinserta en **una sola transacción SQLite**, evitando duplicados.
   - **Métodos del servicio:**
     - `syncNow(): Promise<VdjSyncSummary>` (rápido e incremental, también al abrir Proyecta si está habilitado y cada 10 min en segundo plano por si usan VirtualDJ y Proyecta a la vez).
     - `listDays(): VdjDaySummary[]` (fecha `YYYY-MM-DD`, total de canciones, rango horario).
     - `getDayEntries(day: string): VdjHistoryEntry[]`.
     - `getRecentSongKeys(windowMs = 2 * 3600 * 1000): string[]` (para evitar que Pulso/Radio repita un tema que el DJ acabó de poner en VirtualDJ).
     - `getInsightsForAutomix(): ExternalHistoryInsight` (top artistas, `songKeys` por franja día/hora de las últimas 8 semanas y pares secuenciales `fromKey -> toKey`).

3. **IPC y UI (`src/shared/ipcChannels.ts`, `registerHandlers.ts`, `preload/index.ts`, `HistoryAndCratesTab.tsx`, `VdjHistorySettings.tsx` en `SettingsTab.tsx`):**
   - Canales `vdj:get-config`, `vdj:set-folder`, `vdj:pick-folder`, `vdj:sync`, `vdj:list-days`, `vdj:get-day` validados con Zod (`day` formato `^\d{4}-\d{2}-\d{2}$`).
   - En `HistoryAndCratesTab.tsx`: nueva pestaña/filtro de fuente **"Historial VirtualDJ"** junto a *"Sesiones de Proyecta"*:
     - Lista los días encontrados de VirtualDJ (`Hoy`, `Ayer`, fechas) con botón **"Actualizar"**.
     - Muestra las canciones de ese día (hora, Artista – Título, BPM) y botones prácticos:
       - **"Armar cola del día en YouTube"**: resuelve cada tema (`artista título`) contra biblioteca local primero (`LocalLibraryService`) o encola búsqueda en YouTube aplicando el **filtro de calidad existente en 3.8** (`qualityFilter.ts` / `YouTubeSearchService`, máx. 2 búsquedas en paralelo sin congelar la UI y sin depender de Bloque C).
   - En `SettingsTab.tsx` › `Cabina y pedidos` (componente propio `VdjHistorySettings.tsx`): indicador compacto de carpeta VirtualDJ detectada + botón **"Cambiar carpeta"** y switch **"Aprender y evitar repetidas desde VirtualDJ"** (activo por defecto si la carpeta existe).

### Criterios de terminado y pruebas (`Bloque D`)
- `tests/unit/main/vdjHistoryParser.test.ts`: parsea `#EXTVDJ` real con entidades `&amp;`/`&quot;`, BOM UTF-8, `#EXTINF` simple, rutas Windows/UTF-8, fechas, títulos sucios y tope `5 MB`.
- `tests/unit/main/vdjHistoryService.test.ts`: verifica migración v5 en SQLite `:memory:`, escaneo en subcarpetas (≤ 3 niveles), reimportación transaccional sin duplicados al cambiar `mtime`/`size`, consulta por día (`listDays` / `getDayEntries`), `getRecentSongKeys(2h)` y generación de `ExternalHistoryInsight`.
- `tests/unit/shared/ipcContract.test.ts`: verifica exposición de canales `vdj:*`.

---

## Contrato compartido entre Bloques (fijado antes de codear)

Para que los Bloques **C (Pulso)** y **D (Historial VirtualDJ)** avancen en paralelo sin esperar uno al otro, los dos implementan/consumen exactamente esta interfaz en `src/shared/externalHistory.ts` (o dentro de `src/shared/types.ts` — sugerido archivo propio **`src/shared/externalHistory.ts`** para cero conflictos al unir):

```ts
export interface ExternalHistoryInsight {
  recentSongKeys: string[]; // últimas 2 h (VDJ u otra fuente), normalizados con looseSongKey
  slotTopKeys: string[];    // más sonadas en día/hora actual ±1h (últimas 8 semanas)
  topArtists: Array<{ artist: string; count: number }>;
  nextTrackMap: Record<string, string[]>; // fromSongKey -> toSongKeys frecuentes en secuencia A->B
}
```
- `Bloque D` implementa `VdjHistoryService.getInsightsForAutomix(): ExternalHistoryInsight`.
- `Bloque C` acepta `external?: ExternalHistoryInsight` como 3.º parámetro opcional en `buildAutomixInsights(db, taste, external?)` sin importar `VdjHistoryService` directamente; la unión en `registerHandlers.ts:779` toma 1 línea tras el merge.

---

## Plan de ejecución en paralelo y merges (5 worktrees, aprobado por Opus)

| Bloque | Rama / Worktree | Archivos principales nuevos / tocados | Dependencias |
|---|---|---|---|
| **A** · Reseña Google | `feat/p39-google-review` | `shared/googleReview.ts`, `GoogleReviewSettings.tsx`, `GuestGateway.ts`, `SongRequestsService.ts`, `CloudMusicConnector.ts`, `localRequestPage.ts`, `docs/integraciones/lantify-musica.md` | Ninguna |
| **B1** · Vista Sencilla | `feat/p39-simple-view` | `SimpleBoothView.tsx`, `SearchBrowserTab.tsx`, `QueueTab.tsx`, `LocalLibraryTab.tsx`, wrapper persistente + selector en `App.tsx` | Ninguna |
| **B2** · Paridad VDJ | `feat/p39-vdj-parity` | `CueLoopTempoController.ts`, `DeckPanel.tsx`, `JogWheel.tsx`, `MixerCenter.tsx`, `useMixerStore.ts`, `App.tsx` (callbacks B2 + quitar falso `keyShift`) | Ninguna |
| **C** · Modo Pulso | `feat/p39-pulso` | `renderer/dj/pulso/*`, `PulsoControl.tsx`, `shared/externalHistory.ts`, `automixInsights.ts`, `DatabaseService.ts` (v6 `cue_in_sec`), `scoreCandidate.ts`, `QueueAndAutomixEngine.ts`, `App.tsx` (`startUnifiedCrossfade` rAF + VU en vivo) | `shared/externalHistory.ts` |
| **D** · Historial VDJ | `feat/p39-vdj-history` | `vdjHistoryParser.ts`, `VdjHistoryService.ts`, `VdjHistorySettings.tsx`, `shared/externalHistory.ts`, `DatabaseService.ts` (v5), `HistoryAndCratesTab.tsx` | `shared/externalHistory.ts` |

- **Orden de unión en `main`:** `D` → `A` → `C` → `B2` → `B1` (corriendo `npm run typecheck` y `npx vitest run` tras cada merge), seguido de **integración final**: pasar `vdjHistory.getInsightsForAutomix()` en `registerHandlers.ts:779` y montar `<PulsoControl />` en `QueueTab.tsx` y `SimpleBoothView.tsx`.
- **Revisión final en paralelo:** 3 revisores con contexto limpio (`seguridad/IPC/HTML cliente`, `integración Audio+Video+P2+Pulso+SQLite`, `React/UX/accesibilidad`) → corrección de hallazgos → verificación final (`typecheck`, `test`, `build`, capturas en `1366px` y `1920×1080`) → actualizar `AI_CONTEXT.md` y Bitácora en `AGENTS.md` (incluyendo **Pendiente para Lantify** y **Probar en la cabina**).

## Probar en la cabina (hardware real)
1. Pantalla 2 abierta al alternar repetidamente **Vista DJ ↔ Vista Sencilla** (60 fps sin cortes ni reconexión).
2. Tono real (`-4..+4` st vía AudioWorklet) y **Sin voz** desde `DeckPanel` en el instalador compilado.
3. Detección e importación incremental de la carpeta real de `VirtualDJ/History` en Windows.
4. Transiciones automáticas de **Pulso** (`eq-swap`, `filter-sweep`, `echo-cut`) y Smart Cue In/Outro en parlantes reales.
