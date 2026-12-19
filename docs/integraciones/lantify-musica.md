# Pedidos de canciones por internet · Lantify Música (contrato v1.2)

Contrato compartido entre **Proyecta** (`D:\Trabajos\Pantallas`) y **Lantify POS** (`C:\Users\Luis\Desktop\pos-system\pos-system`, Worker `cloud/api-worker`). Cualquier cambio se hace en los dos repos.

## Por qué así

- El QR tiene que funcionar **desde cualquier red** (datos móviles, otro WiFi): la página del cliente vive en la nube de Lantify.
- El PC de Proyecta **no abre puertos**: mantiene un WebSocket saliente con un Durable Object por local (`MusicRoom`), igual que el relevo de meseros (`relay.ts`, `TenantRelay`). El objeto solo reenvía y guarda un caché pequeño (estado de pedidos, chat).
- La **búsqueda de YouTube la hace Proyecta** (youtubei.js en el PC del DJ). El cliente nunca habla con YouTube.
- Sirve igual para un local **sin Lantify POS** (módulo independiente: Proyecta se registra solo) y para uno **con Lantify POS** (se vincula con un código del POS; la página usa el tema del negocio y el POS puede chatear con el DJ).
- Sin internet, Proyecta sigue ofreciendo el modo **"Solo red del local"** (servidor LAN propio, mismo API y misma página).

Dominio: `api.lantifypos.com` (API y WebSocket) y `musica.lantifypos.com` (página del cliente, mismo Worker, `custom_domain`).

## Identidad del local (`venue`)

| Campo | Qué es |
|---|---|
| `venueId` | 8 caracteres `[a-z0-9]`, va en el QR. Para un local de Lantify es estable por negocio. |
| `hostSecret` | 32 bytes base64url que solo conoce Proyecta. En la nube se guarda solo su SHA-256. |
| `tenantId` | Negocio de Lantify vinculado, o `null` si es independiente. |

D1 (migración nueva):

```sql
CREATE TABLE music_venues (
  id TEXT PRIMARY KEY,              -- venueId
  tenant_id TEXT UNIQUE,            -- NULL = independiente
  name TEXT NOT NULL,
  host_secret_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);
CREATE TABLE music_link_codes (
  code TEXT PRIMARY KEY,            -- 8 caracteres, un solo uso
  tenant_id TEXT NOT NULL,
  expires_at TEXT NOT NULL          -- 15 minutos
);
```

## Endpoints HTTP

Todos JSON, con CORS como el resto del Worker. Errores: `{ error: "texto en español para mostrar" }`.

### Proyecta (registro y vínculo)

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `POST /v1/music/venues` | `{ name }` | `201 { venueId, hostSecret }` — local independiente. Límite: 5 por IP por hora. |
| `POST /v1/music/link` | `{ code }` (código del POS) | `200 { venueId, hostSecret, business: { name, slug } }`. Si el negocio ya tenía venue, se **rota** el secreto (el PC anterior queda fuera). `404` código vencido o usado. |
| `POST /v1/music/venues/:venueId/rotate` | cabecera `Authorization: Bearer <hostSecret>` | `200 { venueId, hostSecret }` nuevo (el QR no cambia). |
| `DELETE /v1/music/venues/:venueId` | `Authorization: Bearer <hostSecret>` | `204` — desvincular / dejar de usar. |
| `POST /v1/music/link-license` | `Authorization: Bearer <licencia de Proyecta>` | Igual que `/link`, sin código: Proyecta entró con la cuenta del negocio (3.7). `402` si el plan no incluye Proyecta. |

### Lantify POS (programa del negocio, licencia del POS)

| Método y ruta | Quién | Respuesta |
|---|---|---|
| `POST /v1/music/link-code` | ADMIN | `200 { code, expiresAt }` — el dueño lo ve en **Lantify → Proyecta → Vincular**. |
| `GET /v1/music/mine` | cualquier usuario | `200 { venue: { venueId, name, online, lastSeenAt } \| null, tableUrl, desk: Desk \| null }` |
| `GET /v1/music/mine/chat?since=<msgId>` | cualquier usuario | `200 { messages: ChatMessage[], online, reset? }` (`reset: true` = el `since` ya no existe porque el chat se borró: reemplaza lo que tenías) |
| `POST /v1/music/mine/chat` | cualquier usuario | `{ text, author? }` → `201 ChatMessage` (author = nombre del usuario del POS) |
| `POST /v1/music/mine/decide` | cualquier usuario | `{ id, action: 'approve' \| 'reject' }` → `202`. Solo sin DJ en cabina (`409` con DJ, `404` ya decidido, `503` PC desconectado). |
| `PUT /v1/music/mine/autopilot` | ADMIN | `AutopilotRules` → `200 AutopilotRules` (limpio). Se manda al PC al momento y en cada `ready`. |
| `GET /v1/music/mine/queue` | cualquier usuario | v1.1 · `200 { online, supported, caps, queue: Queue \| null }` (`supported` = PC conectado con `caps` ∋ `ctl`) |
| `GET /v1/music/mine/search?q=` | cualquier usuario | v1.1 · `{ items: GuestTrack[] }` (la búsqueda de Proyecta; `videoId` = `trackId`) |
| `POST /v1/music/mine/control` | cualquier usuario (el POS exige el permiso `music`) | v1.1 · `{ id?, action, args?, queueVersion? }` → `CtlResult` (200 ok · 400 `BAD_ARGS` · 404 `NOT_FOUND` · 409 `DJ_LOCKED` / `STALE_QUEUE` / `UNSUPPORTED` · 429 `RATE_LIMIT` · 503 `HOST_OFFLINE` · 504 `timeout`) |
| `DELETE /v1/music/mine/chat` | ADMIN | v1.2 · `200 { ok }`. Borra el historial del chat y manda `{ t:'chatreset' }` a la cabina. |
| `POST /v1/music/mine/request` | cualquier usuario (el POS exige `music`) | v1.2 · `{ videoId?, query? }` → como el pedido de un cliente (`guest`, mesa «Caja»); el DJ lo decide. Para cuando hay DJ en cabina y la caja no puede controlar la cola. |
| `GET/POST /v1/music/mine/flyers`, `PUT/DELETE …/flyers/:id` | cualquier usuario (el POS exige `music`) | v1.1 · flyers de publicidad (ver abajo) |
| `GET /v1/media/<tenantId>/<sha256>` | público | v1.1 · imagen del flyer, caché inmutable; `404` si el flyer se borró |

```ts
// La cabina vista desde la caja. Con DJ en cabina: pending y alerts vacíos (la caja no recibe avisos).
type Desk = {
  online: boolean; djPresent: boolean;
  pending: { id: string; title: string; artist?: string; table?: string; guest?: string; thumbnailUrl?: string; at: string }[];
  alerts: { id: string; kind: 'load_failed' | 'skipped' | 'info'; text: string; at: string }[];  // últimas 20, 12 h
  autopilot: AutopilotRules;
  lastChat: { id: string; from: 'dj' | 'pos'; at: string } | null;
};
// Lo aplica Proyecta SOLO sin DJ en cabina: aprueba hasta maxPerHour pedidos por hora y maxPerTable por
// mesa (o por nombre si no hay mesa); lo demás espera la decisión de la caja.
type AutopilotRules = { enabled: boolean; maxPerHour: number /* 1–60 */; maxPerTable: number /* 1–20 */; skipOnLoadError: boolean };
```

### Cuenta de Lantify en Proyecta (3.7)

Proyecta abre con la cuenta del negocio. La licencia es la misma JWS Ed25519 del POS con `app: 'proyecta'` en las claims: **solo** sirve para lo de Proyecta (`/v1/license/refresh`, `/v1/music/link-license`); cualquier ruta del POS la rechaza con `403`. Los equipos de Proyecta se cuentan aparte (`devices.app = 'proyecta'`): 3 por negocio con un plan del POS, o los del plan `proyecta`.

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `POST /v1/auth/login` | `{ app: 'proyecta', tenantCode?, username, password, device: { fingerprint, name } }` | `200 { license, user, tenant }`. `402 PLAN_FEATURE_REQUIRED` sin la función `proyecta`. `tenantCode` es opcional: sin él se busca el usuario en todos los negocios; si el mismo usuario existe en varios, `409 CLOUD_TENANT_REQUIRED { businesses: [{ code, name }] }` y Proyecta pide elegir y reintenta con `tenantCode`. |
| `POST /v1/proyecta/handoff` | `Authorization: Bearer <licencia del POS>`, `{ device }` | `200 { license, user, tenant }` — entrada automática desde el POS del mismo equipo. |
| `POST http://127.0.0.1:5000/api/cloud/proyecta-handoff` | `{ device }` | El servidor local del POS (solo desde el mismo equipo, sin `Origin`) usa su licencia más reciente y llama a `/v1/proyecta/handoff`. |
| `GET /v1/plans?product=proyecta` | — | Planes solo de Proyecta (sin `product`: los del POS, como antes). |

Plan `proyecta` (migración `0026`): un negocio que paga solo Proyecta entra a Proyecta pero no al punto de venta (`403 CLOUD_PLAN_PROYECTA_ONLY`). Registro: `lantifypos.com/registro?producto=proyecta`. Todos los planes del POS traen la función `proyecta`.

### Cliente (página del QR, público)

Base: `https://musica.lantifypos.com/<venueId>` (la página) y `https://api.lantifypos.com/v1/music/<venueId>/api/…` (el API). La página usa una variable `API_BASE` (en la nube la inyecta el Worker; en la red local es `/api/`).

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET …/api/info` | — | `{ venueName, online, accepting, nowPlaying: { title, artist } \| null, upNext: { title, artist } \| null, promo: PromoCard \| null, karaoke: Karaoke \| null, googleReview: GoogleReviewInfo \| null, theme: Theme \| null }` (`promo` y `karaoke`, 3.8.0; `googleReview`, 3.9.0: `null` si el PC no los manda o está desconectado) |
| `GET …/api/search?q=` | — | `{ items: GuestTrack[] }` (máx. 12, ya filtrados: 90–600 s, sin basura). `503` si el DJ no está conectado. |
| `POST …/api/requests` | `{ client, table?, guest?, videoId?, query?, singer? }` | `201 GuestRequestView` · `429 { error }` límite · `400 { error }`. `singer: { name, table? }` (3.8.0) = turno para cantar: es el pedido normal más el cantante (`name` ≤ 20, `table` ≤ 40); sin nombre válido se ignora. |
| `POST …/api/react` | `{ client, id }` (3.8.0) | `202 { ok }` · `400` id fuera de la lista o `client` inválido · `409` si `info.karaoke.reactions` no es `true` · `429` más de 1 cada 2 s por dispositivo · `503` sin DJ |
| `POST …/api/vote` | `{ client, kind, value }` (3.8.0) | `202 { ok }` · `400` valor inválido o `kind` distinto al de la votación · `409` sin votación abierta o ya votó en esa votación · `503` sin DJ |
| `GET …/api/requests/:id?client=` | — | `GuestRequestView` (del caché del objeto, no despierta a Proyecta) |

- `client`: id aleatorio que la página guarda en el celular (`localStorage`), 16–64 caracteres. Junto con un hash de la IP lo usa Proyecta para los límites (1 pedido cada 30 s, 3 abiertos).
- Si viene `videoId`, debe ser uno que Proyecta devolvió en una búsqueda de los últimos 15 min; si no, se trata como `query` (texto libre).

```ts
type Theme = { primary: string; accent: string; logoUrl: string | null };  // del tema de la página del negocio
type GuestTrack = { videoId: string; title: string; channel: string; durationSec: number; thumbnailUrl: string };
type GuestRequestView = {
  id: string; state: 'searching' | 'pending' | 'queued' | 'playing' | 'played' | 'rejected';
  query: string; title?: string; artist?: string; thumbnailUrl?: string;
  reason?: string;          // texto para el cliente si fue rechazado
  position?: number | null; // puesto en la cola cuando está "queued" (1 = la siguiente); null = sin puesto (3.8.0)
  ahead?: number | null;    // cuántas canciones suenan antes que esta (3.8.0)
  singer?: true;            // el pedido es un turno de karaoke (3.8.0); position 0 = está cantando
};
// 3.8.0 (todo opcional: una nube vieja o un Proyecta viejo lo ignoran)
type PromoCard = { kind: 'card'; type: '2x1' | 'percent' | 'coupon' | 'happyhour' | 'text'; title: string /* ≤60 */; detail: string /* ≤140 */; code?: string /* ≤24 */; until?: string /* ISO */; accent?: string /* #rrggbb */ };
type Singer = { name: string /* ≤20 */; table?: string };
type Karaoke = { signup: boolean; reactions: boolean; singer: Singer | null; nextSinger: Singer | null; voting: { kind: 'stars' | 'duel'; endsAt: number /* ms epoch */; a?: string; b?: string } | null };
// Reacciones: clap | fire | heart | mic | hands | star | party | love
// 3.9.0 (opcional: una nube vieja o un Proyecta viejo lo ignoran)
type GoogleReviewConfig = { enabled: boolean; url: string; message: string; source?: 'ecosystem' | 'local' };
type GoogleReviewInfo = { url: string; venueName: string; message: string; source: 'ecosystem' | 'local' };
type ChatMessage = { id: string; from: 'dj' | 'pos'; author: string; text: string; at: string };
```

## WebSocket de Proyecta

`GET wss://api.lantifypos.com/v1/music/<venueId>/host` (upgrade). Primer mensaje en ≤ 5 s: `{ t:'auth', secret, v:1, app:'proyecta/<versión>', caps?: ['ctl','flyers'] }` (`caps`, v1.1: lo que Proyecta sabe hacer; sin `caps` se comporta como v1). Una sola conexión de host por local (la nueva cierra la vieja con código `4001`).

| Dirección | Mensaje | Uso |
|---|---|---|
| objeto → PC | `{ t:'ready', chat: ChatMessage[], autopilot: AutopilotRules, caps: string[], googleReview?: GoogleReviewConfig \| null }` | tras autenticar; últimos 50 mensajes, piloto automático vigente y reseña de Google del negocio (3.9.0, opcional; Proyecta la guarda en disco para seguir usándola en LAN sin internet) |
| objeto → PC | `{ t:'req', rid, op:'search', q }` | búsqueda del cliente (responder en ≤ 8 s) |
| objeto → PC | `{ t:'req', rid, op:'request', body, clientKey }` | pedido nuevo; `clientKey` = sha256(ip + client). Desde 3.8.0 `body` puede traer `singer: { name, table? }` (turno para cantar) y la respuesta `201` el mismo `GuestRequestView` con `position` / `ahead` |
| objeto → PC | `{ t:'req', rid, op:'cancel', id, clientKey }` | (3.11.0) el cliente cancela su propio pedido mientras siga `pending`/`searching`; responde `{ t:'res', rid, status, body }` |
| objeto → PC | `{ t:'react', id, client? }` | (3.8.0) reacción de un huésped; `id` ∈ `clap\|fire\|heart\|mic\|hands\|star\|party\|love`. La nube descarta ids fuera de la lista y aplica 1 cada 2 s por dispositivo; solo llega con `info.karaoke.reactions === true`. Campo opcional `client`: clave opaca del dispositivo (SHA-256 hex del identificador de la nube, 24 caracteres como máximo) para que el PC limite por dispositivo en vez de usar cubos anónimos; si falta, el PC usa el cubo anónimo. Sin respuesta |
| objeto → PC | `{ t:'vote', kind, value, client? }` | (3.8.0) voto de un huésped: `stars` con `value` 1–5 o `duel` con `'a'\|'b'`. Solo mientras `info.karaoke.voting` esté abierto (`endsAt` futuro y mismo `kind`); un voto por dispositivo en cada votación (la identifica `kind` + `endsAt`). Campo opcional `client`: clave opaca del dispositivo (SHA-256 hex del identificador de la nube, 24 caracteres como máximo) para que el PC limite por dispositivo en vez de usar cubos anónimos; si falta, el PC usa el cubo anónimo. La nube además limita por IP pública (120 eventos/min y 40 votos por votación). Sin respuesta |
| objeto → PC | `{ t:'chat', msg: ChatMessage }` | mensaje del POS |
| objeto → PC | `{ t:'decide', id, action: 'approve' \| 'reject', by }` | la caja decidió un pedido (solo sin DJ). `id` = id del pedido en el relevo |
| objeto → PC | `{ t:'autopilot', rules: AutopilotRules }` | la caja cambió el piloto automático |
| PC → objeto | `{ t:'res', rid, status, body }` | respuesta (`status` HTTP que verá el cliente) |
| PC → objeto | `{ t:'view', view: GuestRequestView }` | estado nuevo de un pedido (caché para `GET requests/:id`); desde 3.8.0 puede traer `position` y `ahead` (número o `null`); opcional `pendingReason?: 'limit_table' \| 'limit_hour' \| 'manual'` |
| PC → objeto | `{ t:'info', info: { venueName, accepting, nowPlaying, upNext?, promo?, karaoke?, googleReview?, limits?, moment?, queuedVideoIds? } }` | cada cambio de canción, de la que sigue, de momento o de nombre. `upNext` (26 nov 2026) es la siguiente canción de la cola (`{ title, artist }` o `null`); un PC viejo que no la manda queda en `null`. `promo` y `karaoke` (3.8.0, `PromoCard` / `Karaoke`, ver arriba), `googleReview` (3.9.0, `GoogleReviewInfo \| null`), `limits` (`{ maxOpenPerClient, maxPerTable, maxPerHour, cooldownSec, autoApprove, openByClient?, cooldownLeftSec?, lockedSeat?, tableUsedLastHour? }`; en la nube solo viajan los campos del local, los de un celular son solo LAN), `moment` (`{ title, body, genres: string[] } \| null`) y `queuedVideoIds` (`string[]`) son opcionales y compatibles hacia atrás. En la nube **solo** viaja la tarjeta (`kind:'card'`): un flyer o cualquier imagen / URL de imagen / `data:` se descarta entero (`promo` queda `null`). El flyer con imagen solo existe en la LAN (`info.promo = { kind:'flyer', id, title? }`, `/api/promo/:id.jpg`) |
| PC → objeto | `{ t:'chatreset' }` | v1.2 · el DJ borró el chat en cabina: la nube vacía el historial (la caja lo ve vacío en su próximo `GET …/chat`) |
| objeto → PC | `{ t:'chatreset' }` | v1.2 · la caja (ADMIN) borró el chat: Proyecta vacía su chat local y lo muestra vacío (no responder con otro `chatreset`) |
| PC → objeto | `{ t:'chat', text }` | mensaje del DJ (el objeto le pone id, `from:'dj'`, hora y lo guarda) |
| PC → objeto | `{ t:'desk', desk: { djPresent, pending } }` | solo vinculado a un negocio, cuando cambia. Con DJ, `pending: []` |
| PC → objeto | `{ t:'queue', … }` · `{ t:'ctlres', … }` · `{ t:'caps', caps }` | v1.1, ver «Control desde la caja y publicidad» |
| objeto → PC | `{ t:'ctl', … }` · `{ t:'promos', items }` | v1.1, ver «Control desde la caja y publicidad» |
| PC → objeto | `{ t:'alert', alert: { kind, text } }` | una canción no cargó o se saltó; el objeto la guarda solo sin DJ |
| ambos | `{ t:'ping' }` / `{ t:'pong' }` | cada 30 s |

Cerrar con `4003` = secreto inválido (Proyecta muestra "Vincula de nuevo"). El objeto guarda en su almacenamiento: últimos 200 `view` (24 h), último `info`, últimos 200 mensajes de chat.

## Página del cliente

- Una sola página (HTML+CSS+JS sin dependencias, CSP estricta). La fuente está en Proyecta: `src/main/services/localRequestPage.ts`; el Worker sirve **la misma** (copiada en `cloud/api-worker/src/musicPage.ts`) con `API_BASE` inyectado.
- **Mesa fija (actualizado dic 2026):** la primera vez se exigen mesa y nombre obligatorios (si llega `?mesa=` se prellena la mesa) y quedan fijados para la sesión; el botón "Cambiar" se eliminó para evitar saltarse el límite por mesa. El DJ puede desbloquear mesas desde cabina.
- **Cancelación propia (opcional):** `DELETE /api/requests/:id` (o `POST /api/requests/:id/cancel` en LAN) cancela un pedido propio mientras siga en `pending` o `searching` y libera su cupo.
- **Buscador** tipo YouTube: resultados con miniatura, título, canal y duración; el cliente elige el video exacto. Si no aparece, "Pedir por nombre".
- **Tema**: si `info.theme` existe (local de Lantify POS) usa `primary`/`accent` y el logo del negocio; si no, el tema de Proyecta (negro, acentos cian/magenta).
- **Barra de Proyecta** (`<nav class="pnav">`): marca de Proyecta, "by Lantify" y un hueco `<!--nav-extra-->` donde el Worker pone el botón de la carta.
- **Ahora y lo que sigue**: la tarjeta "Sonando" muestra `nowPlaying` y, debajo, "Sigue: <título> · <artista>" con `upNext` cuando no es `null`.
- En un local de Lantify POS, la página del negocio (`/m/<slug>?mesa=<código de la mesa>`) enlaza a "Pedir canciones" → `https://musica.lantifypos.com/<venueId>?mesa=<mesa>&carta=<código de la mesa>`.
- **Un solo QR por mesa (solo Lantify POS):** si el negocio tiene el pedido desde la mesa activo, el QR de la mesa es el de la página del negocio (carta + "Pedir canciones"). Si no, el QR es el de la página de música.
- **Botón "volver a la carta" (lo pone el Worker, no la página de Proyecta):** en un local vinculado con página publicada, el Worker pone un `<a class="lf-carta">` en el hueco `<!--nav-extra-->` de la barra de Proyecta y suma sus estilos a `/app.css`. Con `carta=<código>` dice "Pedir de la carta" y vuelve a `/m/<slug>?mesa=<código>`; sin él, "Ver la carta" → `/m/<slug>`. Un local independiente no lo lleva. La página de Proyecta no cambia; en la red local (sin nube) no hay botón.
- **Publicidad de Lantify (la pone el Worker, en todos los locales):** el "by Lantify" de la barra pasa a ser `<a class="pnav-by" href="https://lantifypos.com/" target="_blank">` y antes del `<script src="/app.js">` va una tarjeta `<aside class="lf-promo">` ("¿Tienes un restaurante o un bar?" → lantifypos.com, en otra pestaña para no perder el pedido). Para que funcione, la página de Proyecta debe conservar literal `<span class="pnav-by">by Lantify</span>` y `<script src="/app.js"></script>`. En la red local no aparece.
- **Califica en Google (3.9.0):** si `info.googleReview` trae un enlace HTTPS válido de Google, el modal `#grev` aparece 1,5 s después de que un pedido del celular pase a `queued` o `playing` (nunca encima de `#promo`). Guarda `grevUntil` en `localStorage` bajo el mismo `venueKey` (30 días si cierra o pulsa "Ahora no", 180 días si pulsa "Calificar en Google" o "Ya califiqué"). Como el servidor LAN y la nube usan orígenes distintos, ese cooldown es independiente entre LAN y nube.

## Chat DJ ↔ POS

Mensajes cortos (≤ 280 caracteres) entre el DJ (Proyecta → botón **Mensajes** de la barra superior, con contador y aviso) y el personal del POS (Lantify → Proyecta, y un aviso en cualquier pantalla de la caja). El objeto guarda los últimos 200. Límite: 20 mensajes por minuto por lado.

## Control desde la caja y publicidad (v1.1)

Cambios que **no rompen v1**: un Proyecta viejo no manda `caps` y la caja oculta los controles ("Actualiza Proyecta a 3.10"). Los mensajes del WebSocket usan el campo `t`, como el resto del contrato.

### Capacidades (`caps`)

Proyecta las anuncia en `auth.caps` (o después con `{ t:'caps', caps }`); la nube las devuelve en `ready.caps`. Valores: `'ctl'` (control remoto), `'flyers'` (publicidad con imagen). Valen **mientras el socket del host está conectado**: al desconectarse se borran, las órdenes pendientes fallan con `HOST_OFFLINE` y la caja desactiva los controles. Sin `ctl`, la nube responde `UNSUPPORTED` sin molestar al PC.

### Órdenes (`ctl`)

Nube → Proyecta: `{ t:'ctl', id:<uuid>, action, args, queueVersion? }`

| `action` | `args` |
|---|---|
| `next`, `pause`, `resume` | `{}` |
| `volume` | `{ level: 0..100 }` |
| `play` | `{ trackId }` (suena ya; `trackId` = `videoId` de una búsqueda) |
| `enqueue` | `{ trackId, at: 'next' \| 'end' }` |
| `remove` | `{ queueId }` — exige `queueVersion` · v1.2: `{ now: true }` quita **la que suena** (sin `queueVersion`): salta a la siguiente y esa canción no vuelve a sonar |
| `move` | `{ queueId, to: int }` — exige `queueVersion` (`to` = índice nuevo, 0 = la siguiente) |

Proyecta → nube: `{ t:'ctlres', id, status:'ok'|'rejected', error?:'DJ_LOCKED'|'STALE_QUEUE'|'NOT_FOUND'|'BAD_ARGS'|'UNSUPPORTED', queueVersion }`

- **Dedupe:** Proyecta recuerda los últimos 200 `id` durante 10 min. Un `id` repetido devuelve el mismo `ctlres` **sin volver a ejecutar**. La nube también lo recuerda y no lo reenvía.
- `remove` y `move` con un `queueVersion` distinto al vigente → `rejected` / `STALE_QUEUE` (nada cambia).
- **Candado del DJ:** con "bloquear control remoto" activo, todo `ctl` → `rejected` / `DJ_LOCKED`.
- **Tiempo:** la nube espera 8 s. Sin respuesta, la caja muestra "Sin respuesta de la cabina" (`status:'timeout'`) y **no reintenta sola**. Proyecta no necesita su propio temporizador.
- **Límite:** 30 `ctl` por minuto por negocio (`429 RATE_LIMIT`). El POS exige el permiso `music` y audita cada orden.

```ts
type CtlResult = { id: string; status: 'ok' | 'rejected' | 'timeout'; error?: string; message?: string; queueVersion: number | null };
```

### Cola (`queue`)

Proyecta → nube, en cada cambio y cada 15 s:

```ts
{ t:'queue', version: number /* int, sube con cada cambio */, at: number /* epoch ms */, paused: boolean, volume: number /* 0..100 */,
  nowPlaying: { trackId, title, artist, durationMs, positionMs, startedAt } | null,
  upNext: { queueId, trackId, title, artist, durationMs, source: 'dj' | 'request' | 'autopilot' | 'lantify' }[] }
```

La nube guarda la última (máx. 100 filas en `upNext`) y la sirve en `GET /v1/music/mine/queue`; la caja calcula el avance con `positionMs` + el tiempo desde `at`.

### Flyers (`promos`)

- Formato jpg/png/webp, ≤ 2 MB, máx. 1920 px de lado (la caja los reduce en el navegador), máx. **20 activos** por negocio.
- Se guardan en el KV de la nube con clave `media/<tenant>/<sha256>`; la URL pública es `https://api.lantifypos.com/v1/media/<tenant>/<sha256>` y es permanente mientras el flyer exista (al borrarlo da `404`).
- Nube → Proyecta (solo si `caps` ∋ `flyers`; al conectar y en cada cambio, lista completa de los activos):

```ts
{ t:'promos', items: { id: string; title: string /* ≤60 */; text: string /* ≤140 */; imageUrl?: string /* https */;
                       days: number[] /* 0 = domingo … 6 */; start: 'HH:MM'; end: 'HH:MM'; seconds: number /* 3..60 */ }[] }
```

- Proyecta guarda cada imagen en caché local; si la imagen falla, muestra una tarjeta de texto. `start > end` cruza la medianoche (ej. 20:00–02:00: cuenta para el día en que empieza). Horas en el huso del negocio (las evalúa Proyecta con su reloj).
- Es independiente de `info.promo` (la tarjeta de la página del celular, que en la nube nunca lleva imagen).

### googleReview

`googleReview` (3.9.0) pasa tal cual dentro de `info` (limpio: solo `https`) y se devuelve en `GET …/api/info` solo cuando existe (ausente = `null`).

## v1.2 (diciembre 2026)

Cambios que **no rompen v1.1**: un Proyecta que no los entienda los ignora y la caja sigue funcionando.

- **Reseteo del chat.** La caja (solo ADMIN) llama `DELETE /v1/music/mine/chat`: la nube vacía el historial y manda `{ t:'chatreset' }` al PC. El DJ también puede borrarlo desde la cabina: manda `{ t:'chatreset' }` PC → nube. Quien tenga un cursor `since` viejo recibe `reset: true` con la lista (vacía) y debe reemplazar la suya.
- **Quitar la que suena.** `ctl` `remove` con `args: { now: true }`, sin `queueVersion`. Proyecta pasa a la siguiente canción y la quitada no vuelve (ni se repone por autollenado). Sigue sujeto al candado (`DJ_LOCKED`) y al dedupe de `id`.
- **Pedir canción con DJ en cabina.** `POST /v1/music/mine/request` entra como un pedido normal de cliente (`table: 'Caja'`, `guest` = nombre del usuario). Con DJ presente la caja oculta los controles de cola y solo pide y chatea; sin DJ sigue controlando la cola.
- **Permisos de la caja.** El POS exige la función `music` (ADMIN y CAJERO por defecto) para cola, búsqueda, control, flyers y pedir; el candado del DJ manda sobre todo. Borrar el chat es solo de ADMIN. Los meseros no controlan la música.
