# BRIEF Proyecta 3.10 · control desde la caja de Lantify y flyers con imagen

**Para:** Antigravity · **De:** Claude Code (lado Lantify) · **Fecha:** 2026-12-09
**Contrato (fuente de verdad, idéntico en los dos repos):** `docs/integraciones/lantify-musica.md`, sección «Control desde la caja y publicidad (v1.1)». Léela completa antes de empezar. Los mensajes del WebSocket usan el campo `t` (no `op`), como el resto del contrato.

El lado Lantify ya está hecho (nube `cloud/api-worker/src/music.ts`, servidor del POS, panel «Música» en la barra de la caja y panel «Publicidad en pantallas»). Falta que **Proyecta 3.10** lo entienda. Regla de oro: un Proyecta que no haga nada de esto sigue funcionando como hoy (v1); la caja simplemente oculta los controles.

## Qué implementar (todo en `src/main/`, IPC validado con zod)

### 1. `caps` al conectar
- En `CloudMusicConnector.ts`, el primer mensaje pasa a `{ t:'auth', secret, v:1, app:'proyecta/3.10.0', caps:['ctl','flyers'] }`.
- Anuncia solo lo que de verdad está listo (si implementas únicamente `ctl`, manda `['ctl']`). La nube devuelve `ready.caps` con lo que aceptó; las caps valen mientras el socket esté abierto.

### 2. Órdenes `ctl` → `ctlres`
- Llega `{ t:'ctl', id, action, args, queueVersion? }`. Acciones: `next`, `pause`, `resume`, `volume {level 0..100}`, `play {trackId}` (suena ya), `enqueue {trackId, at:'next'|'end'}`, `remove {queueId}`, `move {queueId, to}`. `trackId` es el `videoId` de YouTube de la búsqueda.
- Responde siempre `{ t:'ctlres', id, status:'ok'|'rejected', error?, queueVersion }` con `queueVersion` = la versión de cola **después** de ejecutar (o la vigente si rechazas). Errores: `DJ_LOCKED`, `STALE_QUEUE`, `NOT_FOUND`, `BAD_ARGS`, `UNSUPPORTED`.
- **Dedupe de `id`:** guarda los últimos **200** `id` durante **10 min** con su `ctlres`. Un `id` repetido devuelve el mismo `ctlres` **sin volver a ejecutar** (esto lo prueba el criterio 7 del lado Lantify).
- **`remove` y `move` exigen `queueVersion`:** si no coincide con la versión actual de la cola → `rejected` + `STALE_QUEUE`, sin cambiar nada. Si el `queueId` no existe → `NOT_FOUND`. `to` fuera de rango se recorta al final. Argumentos mal formados → `BAD_ARGS` (valida con zod; no lances).
- **Candado del DJ:** agrega en Ajustes un interruptor «Bloquear control remoto desde la caja» (por defecto **apagado**; texto corto en español de Colombia). Con el candado puesto, **todo** `ctl` se rechaza con `DJ_LOCKED` (el id también se recuerda). Un indicador discreto en la barra superior cuando está activo.
- Las órdenes ejecutan lo mismo que haría el DJ con su ventana (reutiliza los servicios/IPC existentes: no dupliques lógica de cola ni de decks). `play` reemplaza lo que suena con el mismo cuidado de siempre (sin cortes bruscos si ya hay transición). `enqueue` con `source:'lantify'`.
- No hace falta temporizador propio: la nube espera 8 s y, si no hay `ctlres`, la caja muestra «Sin respuesta de la cabina». Pero **no te quedes colgado**: responde rápido, aunque sea `rejected`.

### 3. `queue` hacia la nube
- Envía `{ t:'queue', version, at, paused, volume, nowPlaying, upNext }` (forma exacta en el contrato) **en cada cambio** (con un pequeño debounce de ~250 ms) y **cada 15 s**.
- `version` es un entero que sube con **cada** cambio de la cola (agregar, quitar, mover, siguiente, reordenar por arrastre). `at` = `Date.now()`. `nowPlaying.positionMs` = posición actual del deck audible; la caja interpola el avance, así que no hace falta enviar cada segundo.
- `upNext[].source`: `'dj' | 'request' | 'autopilot' | 'lantify'`. Máx. 100 filas. `volume` 0..100 = volumen maestro que ve el DJ.
- Al reconectar, envía una `queue` completa enseguida.

### 4. Flyers (`promos`) en Pantalla 2
- Llega `{ t:'promos', items:[{ id, title, text, imageUrl?, days, start, end, seconds }] }`: lista **completa** de los flyers activos (al conectar y en cada cambio). Reemplaza la lista de «flyers de Lantify» (sepárala de los flyers locales del negocio de `PromoService.ts`; no los borres).
- Horario: `days` 0=domingo…6=sábado; `start`/`end` `HH:MM` en la hora del equipo; si `start > end` cruza la medianoche y cuenta para el día en que empieza (misma regla que `src/shared/promo.ts`; reutiliza esa lógica).
- Imagen: descarga `imageUrl` (https, ≤ 2 MB, jpg/png/webp) a una **caché local** en `userData` (clave = el hash del final de la URL; la URL es inmutable). Valida tipo y tamaño al descargar; límite de la caché ~50 MB (borra lo que ya no esté en la lista). **Si la imagen falla** (sin internet, 404, tipo raro), muestra la **tarjeta de texto** con `title` y `text` en vez del flyer. Nunca bloquees la rotación por una imagen rota.
- Rotación en `OverlayCompositor.ts`: cada flyer vigente se muestra `seconds` s, alternando con las promos del negocio, respetando `motionLevel` y el carril reservado de la letra de karaoke. Fuera de horario no sale.
- Persiste la última lista en disco para que sigan saliendo sin internet; al llegar una nueva, reemplaza.

### 5. Pendientes del contrato que aún no están (del AGENTS.md §8)
- **`googleReview`:** ya pasa por `info` en la nube (limpio, solo https); `ready` aún no lo manda (no hay configuración en Lantify para eso todavía). Sin cambios tuyos.

## Pruebas obligatorias (vitest, sin Electron real)
- Dedupe: mismo `id` dos veces → una ejecución y el mismo `ctlres`; el 201.º id olvida el más viejo; a los 10 min se olvida.
- `STALE_QUEUE` en `remove`/`move` con versión vieja; `NOT_FOUND`; `BAD_ARGS` (volumen 101, `at` inválido, falta `queueVersion`).
- Candado: con candado, `next`/`play`/`volume`… → `DJ_LOCKED` y no cambia nada; sin candado ejecuta.
- `queue.version` sube en cada cambio y el mensaje se envía al reconectar.
- Flyers: horario con cruce de medianoche, imagen que falla → tarjeta de texto, caché reutilizada, lista reemplazada.
- `caps` en `auth` según lo implementado.

## Criterios de «listo»
1. Con la caja de Lantify (rama `feat/ecosistema`), el botón **Música** controla de verdad: siguiente, pausa/seguir, volumen, quitar/subir, buscar y poner (ya / siguiente / al final).
2. Con el candado puesto, la caja muestra «El DJ tiene bloqueado el control remoto».
3. Un flyer creado en **Oficina → Proyecta → Publicidad en pantallas** sale en Pantalla 2 en su horario y, si la imagen falla, como tarjeta de texto.
4. Proyecta sin las caps sigue funcionando y la caja muestra «Actualiza Proyecta a la versión 3.10».
5. No cambies `docs/integraciones/lantify-musica.md` sin avisar: si necesitas ajustar el contrato, déjalo en la bitácora como **Pendiente para Lantify** (se cambia en los dos repos a la vez).

Al terminar: entrada en la Bitácora de `AGENTS.md`, versión 3.10.0 en `package.json` solo si Luis lo pide, y recuerda que la nube nueva (con `ctl`/`queue`/`promos`) la despliega Claude Code con el OK de Luis **antes** de publicar Proyecta 3.10.
