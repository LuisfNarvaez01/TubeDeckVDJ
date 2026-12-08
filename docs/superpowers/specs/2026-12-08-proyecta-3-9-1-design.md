# Proyecta 3.9.1 · Spec de diseño (Sincronía Video/Red, Karaoke Centrado/Preciso, Vista Sencilla + Sugeridas y Pulso DJ Real)

- **Fecha:** 8 dic 2026
- **Versión objetivo:** `3.9.1` (publicación autorizada por Luis tras verificación)
- **Base:** `main` (`cb667fe`, `v3.9.0` publicada con 460 pruebas en verde)
- **Estado:** APROBADO CON AJUSTES por Claude Opus + adiciones confirmadas de Luis (`Sugeridas` y categorías dinámicas en Vista Sencilla).

---

## 1. Causas raíz verificadas en `v3.9.0`

1. **Desfase entre video y audio en conexión lenta (`DualDeckMediaSync.ts:259-260,353-386`):**
   - En `dash-split`, `waitUntilReady()` (`l.259`) solo espera datos reales del audio, no del video.
   - `syncDrift()` (`l.357`) omite la corrección cuando `videoEl.readyState < 3` (justo cuando internet va lento). Nunca debe cambiarse la fuente de audio a mitad de canción (cortaría/saltaría el sonido); el paso a `muxed` (casi siempre 360p en YouTube) solo es seguro al cargar, y durante reproducción solo se degrada la calidad del video vía `checkVideoHealth()` o se oculta el video atrasado en Pantalla 2 mostrando portada/visual.
2. **Letra de karaoke corrida a la izquierda (`lyricStyle.ts:118`, `KaraokeLayer.ts:172`):**
   - `computeLyricSafeBox()` reserva siempre `safeLeft = Math.max(504, w * 0.3 + 64)` (640 px en 1080p) aunque no haya promo visible, desplazando el centro `cx` ~180 px a la izquierda.
3. **Letra desfasada del audio y barrido falso (`App.tsx:1589`, `lrc.ts:67`):**
   - `KaraokeController.tick()` (`App.tsx:1589`) lee `kd.currentTimeSec` del store (~100 ms de atraso) en lugar de leer el tiempo directo del media element en rAF y restar la latencia real (`outputLatency + baseLatency + pitchLatency + speakerLatencyMs`).
   - En cambio de deck durante crossfade, `App.tsx:1572` cambia apenas `gain > 0.1`, faltando histéresis para evitar saltos entre ambos decks.
   - `lrc.ts:67` estira el barrido al 92 % del hueco hasta la siguiente línea (hasta 8 s) y falta aviso si `|durYT - durLRCLIB| > 2 s` o cuenta regresiva visual en intros > 4 s.
4. **Pulso: `Tanda Salsa (4/3)` (`tandaPlanner.ts:85`), Nanpa Básico como Salsa (`QueueAndAutomixEngine.ts:592`), BPM y mezclas:**
   - `genreOf(..., before)` hereda el género anterior cuando no conoce al artista y faltan `'rap-hiphop'` / `'cumbia'`.
   - `App.tsx:1456` estima BPM con paso fijo `0.04 s` cuando la muestra real corre cada ~45 ms (distorsión ~12 %) y solo estima una vez.
   - `tandaPlanner.ts:85` no pone tope superior a `playedInTanda`.
   - `reg-bass-swap` requiere ancla real `estimateBeatAnchor` (`BeatPhase.ts`) cayendo a `clean-outro` si la confianza es baja.
5. **Vista Sencilla (`SimpleBoothView.tsx`, `SimpleKaraokePanel.tsx`):**
   - Arranca `expanded = true` ocupando demasiado espacio y aún no expone la pestaña **`Sugeridas`** ni categorías dinámicas basadas en los géneros configurados / más escuchados.

---

## 2. Reglas comunes

- **Modo ponytail estricto:** cero dependencias nuevas, sin entrenar modelos ML.
- **Separación estricta de archivos:** Bloque 3 **NO edita `App.tsx`**; Bloques 1 y 2 tienen zonas disjuntas en `App.tsx` (Bloque 1: carga de deck + `checkVideoHealth` + `<NetworkBanner>`; Bloque 2: `l.1566-1595` karaoke rAF/histéresis y `<ConnectedSimpleBoothView>`; integración de BPM real `dtSec` y atajos de Pulso en Fase 3).
- **Diseño `3.8.0+` (`DESIGN.md`):** tokens `@theme`, cero emojis en UI, español de Colombia, respetar `motionLevel` y `prefers-reduced-motion`.
- **No tocar:** Lantify POS (`C:\Users\Luis\Desktop\pos-system\pos-system`), marcadores intocables de `localRequestPage.ts`. Al cerrar: declarar explícitamente en la Bitácora **"Sin pendiente para Lantify"**.

---

## 3. Diseño en 3 bloques paralelos

### Bloque 1 · Sincronía Video/Audio, Red Lenta, Precarga y Respaldo Local (`feat/p391-sync-network`)
- **Archivos:** `src/shared/types.ts`, `src/main/services/StreamResolverService.ts`, `src/main/services/RamStreamProxy.ts`, `src/renderer/audio/DualDeckMediaSync.ts`, `src/renderer/store/useSettingsStore.ts`, `src/renderer/components/NetworkStatus.tsx`, `src/renderer/components/SettingsTab.tsx` (solo sección `video`), y en `src/renderer/App.tsx` (solo zonas `loadTrackOntoDeck`, `checkVideoHealth` + ocultar video en Pantalla 2, precarga `stream:warm` de siguientes 2–3 canciones ante red lenta, `<NetworkBanner>`).
- **Reglas clave:**
  1. **Paso a `muxed` (360p) SOLO al cargar (`load()`/`waitUntilReady()`):** si el video en `dash-split` no llega a tiempo y existe `muxedFallbackUrl` (`RamStreamProxy` `?variant=muxed`), conmuta antes de iniciar sonido. **Nunca cambiar fuente de audio a mitad de canción.**
  2. **Durante reproducción:** audio intacto; ampliar `checkVideoHealth()` para detectar desfase/buffering sostenido, degradar calidad de video (`downgraded`) y, si sigue atrasado, retornar estado `'hide-video'` para que Pantalla 2 oculte el video atrasado y muestre portada/visual. Conservar la prueba de regresión del arreglo de congelamiento `3.8.0`.
  3. **Red lenta y precarga:** `NetworkBanner` sobrio (**"Conexión lenta detectada"** + **"Usar solo locales ahora"**) + toggle persistido `avoidSlowYouTube` y **registro de degradaciones** (sincronía y red) visible en Ajustes › Video y pantallas. **`avoidSlowYouTube` nunca reemplaza pedidos de mesa ni la cola manual; solo cambia lo que elige el Automix** y, cuando hay red lenta, dispara precarga (`stream:warm`) de las 2–3 siguientes canciones de la cola.
- **Pruebas:** `dualDeckMediaSync.test.ts` (regresión anti-congelamiento 3.8.0 + `muxed` solo en carga + audio intacto en vivo + `'hide-video'`), `streamResolverService.test.ts` (`muxedFallbackUrl`).

---

### Bloque 2 · Karaoke Centrado/Preciso, Calibración, Sugeridas y Vista Sencilla (`feat/p391-karaoke-simple`)
- **Archivos:** `src/shared/types.ts`, `src/main/services/karaoke/LyricsService.ts`, `src/renderer/video/OverlayCompositor.ts`, `src/renderer/karaoke/lyricStyle.ts`, `src/renderer/karaoke/KaraokeLayer.ts`, `src/renderer/karaoke/lrc.ts`, `src/renderer/karaoke/KaraokeController.ts`, `src/renderer/karaoke/useKaraokeStore.ts`, `src/renderer/components/KaraokeSettings.tsx`, `src/renderer/components/SuggestionsTab.tsx`, `src/renderer/components/SimpleKaraokePanel.tsx`, `src/renderer/components/SimpleBoothView.tsx`, y en `src/renderer/App.tsx` (exclusivamente `l.1566-1595` y paso de `suggestionsContent` / categorías dinámicas a `ConnectedSimpleBoothView`).
- **Reglas clave:**
  1. **Centrado simétrico (`lyricStyle.ts` + `OverlayCompositor.ts` + `KaraokeLayer.ts`):** `computeLyricSafeBox(w, h, { promoVisible, qrVisible })` centra exacto en `cx = w / 2` cuando `!promoVisible`, elevando `safeBottom` si `qrVisible`; desplaza a la derecha solo mientras `promoVisible === true`. En intros largas (> 4 s antes de la primera línea), mostrar **cuenta regresiva de puntos** antes de empezar a cantar.
  2. **Sincronía rAF + Latencia de parlantes:** `App.tsx:1589` lee directo `syncs[deck].getCurrentTime()`, con **histéresis de ganancia (`+0.08`)** al cambiar de deck en crossfade. Restar `outputLatency + baseLatency + pitchLatency + speakerLatencyMs` (ajuste global **"Latencia de parlantes (ms)"** con calibración por toque en `KaraokeSettings.tsx`).
  3. **Ajustar a esta frase + Aviso de duración + LRC:** `"Ajustar a esta frase"` promedia 2 toques del DJ y lo guarda por `videoId`. Si `|durYT - durLRCLIB| > 2 s` (`LyricsService` → `durationDiffSec`), mostrar aviso **"La letra puede ir corrida"** con sugerencia de desfase. En `lrc.ts`: soporte Enhanced LRC (`<mm:ss.xx>`) y barrido realista acotado cuando solo hay LRC por línea.
  4. **Vista Sencilla mejorada + Pestaña `Sugeridas` + Categorías dinámicas:**
     - `SimpleKaraokePanel` colapsado por defecto (`expanded = false`) como barra limpia de 1 línea (`Letra`, `Sin voz`, `Tono ±`, `QR en P2`, `Ajustes ▾`).
     - Nueva pestaña **`Sugeridas`** (`SuggestionsTab` con `simpleMode?: boolean` + botón `Poner ahora`) junto a `Buscar en YouTube` y `Archivos del PC` en `SimpleBoothView`.
     - **Categorías dinámicas:** calcular chips de género a partir de los géneros configurados / más escuchados en el historial y gustos del local (fallback limpio por defecto si aún no hay historial).
- **Pruebas:** `karaokeLyricStyle.test.ts` (`cx === w/2` sin promo, desplazamiento con promo, puntos en intro > 4 s), `karaokeLrc.test.ts` (ELRC `<mm:ss.xx>`, barrido acotado, `speakerLatencyMs`, 2 toques, aviso `> 2 s`), `simpleBoothView.test.tsx` (barra colapsada, pestaña `Sugeridas`, categorías dinámicas).

---

### Bloque 3 · Pulso DJ Real, Géneros sin Herencia, Fin del `4/3` y Atajos (`feat/p391-pulso-dj`)
- **Archivos (CERO edits a `App.tsx`):** `src/renderer/dj/automix/genreLexicon.ts`, `src/renderer/dj/automix/genreOf.ts`, `src/renderer/dj/automix/scoreCandidate.ts`, `src/renderer/dj/pulso/energyCurve.ts`, `src/renderer/dj/pulso/tandaPlanner.ts`, `src/renderer/dj/pulso/transitionPlanner.ts`, `src/renderer/dj/pulso/transitionCurves.ts`, `src/renderer/dj/QueueAndAutomixEngine.ts`, `src/renderer/store/usePulsoStore.ts`, `src/renderer/components/PulsoControl.tsx`.
- **Reglas clave:**
  1. **Géneros sin herencia (`genreLexicon.ts` + `genreOf.ts`):** añadir `'rap-hiphop'` y `'cumbia'` con artistas colombianos/latinos reales (*Nanpa Básico, Alcolirykoz, Canserbero, Residente, Afaz Natural, Crudo Means Raw, Santa Fe Klan, Gera MX, Alemán, Trueno, Wos, Duki, Rels B, Pastor López, Sonora Dinamita, Los Ángeles Azules, Los Corraleros de Majagual*, etc.). **Eliminar herencia del género anterior** en `QueueAndAutomixEngine` y `transitionPlanner` (`'otros'` si es desconocido). El BPM normalizado mitad/doble **solo desempata artistas fuera del léxico; nunca contradice al léxico**.
  2. **Fin del `4/3` y reglas DJ:** `buildTandaStatus` nunca devuelve `playedInTanda > targetInTanda`; cuando una tanda alcanza el tope, fuerza transición de género vecino en Automix. Regla de **no repetir artista en 45 min** en Pulso; pedidos QR al cerrar tanda salvo urgentes/prioritarios. Atajos en `PulsoControl`: **"Mantener género"** y **"Siguiente tanda: X"**.
  3. **Mezclas por técnica real de DJ:**
     - **`reg-bass-swap`** (`reggaeton`/`champeta` con ΔBPM ≤ 6 % y ancla `BeatPhase` confiable): mezcla en frase corta (5–7 s), entra sin bajos (`-24 dB`), filtro paso-alto suave en saliente (`0 → +0.35`) e intercambio nítido de bajos en el golpe; **si falta confianza de beat, cae a `clean-outro`**.
     - **`clean-outro`** (`salsa`, `merengue`, `vallenato`, `popular`, `regional-mx`, `cumbia`, `rap-hiphop`, `bachata`): mezcla limpia corta (`2.8–4 s`) sin estirar tempos > ±3 % ni encimar voces.
     - **`eq-swap`** (`electronica`, `8–11 s`); **`echo-cut`** (salto de género / ΔBPM > 8 %, ~2.2 s con cola audible).
- **Pruebas:** `automixSmart.test.ts` (*Nanpa Básico – Inseguridad* = `'rap-hiphop'`, desconocido tras salsa = `'otros'`, léxico nunca contradicho por BPM), `pulsoTandaPlanner.test.ts` (nunca `4/3`, no repetir artista 45 min), `pulsoTransitionPlanner.test.ts` (`reg-bass-swap` vs `clean-outro` según confianza, `eq-swap`, `echo-cut`).

---

## 4. Integración BPM real (`dtSec`), merges y publicación `v3.9.1`

- **Orden de merges en `main`:** `Bloque 3` → `Bloque 1` → `Bloque 2`.
- **Integración final en `App.tsx`:** medir `dtSec` real entre muestras de BPM en `App.tsx:1456`, re-estimar cada ~30 s cuando mejora confianza, usar `estimateBeatAnchor` en `reg-bass-swap`, pasar energía medida de pista al ranking de tandas, usar ancla de beat en el destello/viñeta visual cuando Pulso está activo, y conectar atajos `Mantener género` / `Siguiente tanda: X`.
- **Cierre `v3.9.1`:** `npm run typecheck`, `npm test`, `npm run build`, QA visual en Electron (`1366×768` + `1920×1080`), actualizar `package.json` (`3.9.1`), `AI_CONTEXT.md`, y **Bitácora de `AGENTS.md`** (**"Sin pendiente para Lantify"** + **"Probar en la cabina"**), push y tag `v3.9.1`.
