# Proyecta 3.8.0 · diseño (arreglos, pedidos, automix inteligente, promos, karaoke, animaciones)

Fecha: 4 dic 2026. Se publica todo junto como **3.8.0**, solo con el OK de Luis.
Repo: este worktree (rama `claude/app-recommendations-audit-ffa106`, base v3.7.0).
Decisiones de Luis: flyers se configuran en Proyecta ahora (panel en Lantify POS después); automix acepta "oficial o +1M vistas"; karaoke con todo lo propuesto, **cada función se puede activar o desactivar**; emojis solo de una lista cerrada nuestra; contemplar PC sin micrófono.

Reglas para todos los bloques
- Cambios mínimos y probados (vitest). `npm run typecheck`, `npm test`, `npm run build` en verde al final de cada bloque.
- Textos en español de Colombia, cortos. Toda animación respeta `prefers-reduced-motion` y el ajuste nuevo `motionLevel` (bloque F).
- No tocar `<span class="pnav-by">by Lantify</span>`, `<!--nav-extra-->`, `<script src="/app.js"></script>` en `localRequestPage.ts`.
- Contrato `docs/integraciones/lantify-musica.md`: cada campo nuevo es **opcional** (la nube vieja lo ignora). Se cambia igual en los dos repos (bloque G).
- No commit de `graphify-out/`. No publicar.

---

## A. Arreglos y velocidad

**A1. Video congelado con cue + altavoces.** Una cabina suena en altavoces y la otra se escucha en cue: la imagen proyectada se congela.
Pistas: los `<video>` de cada deck son un solo nodo que se mueve al panel de vista previa (`App.tsx` ~535-551) y también es la fuente de `drawImage`. `CueLoopTempoController.ts:59-80` hace `media.play()`; `DualDeckMediaSync.checkVideoHealth` (:388-440) pausa o re-busca en atascos.
Hacer: depuración sistemática. Registrar `paused`, `readyState`, `currentTime` y `requestVideoFrameCallback` de los dos videos durante el congelamiento, encontrar la causa real y arreglarla (no tapar el síntoma). Prueba que cubra el caso.

**A2. Carga más rápida** (`StreamResolverService.ts`, `QueueAndAutomixEngine.ts`).
- Resolver la URL apenas la canción entra a la cola (no solo en `preloadLeadSec`), máximo 2 resoluciones a la vez y por orden de cola.
- Calentar el primer resultado de búsqueda cuando el DJ pasa el mouse o lo selecciona (debounce 300 ms).
- Guardar las URLs resueltas en SQLite con su expiración real (`expire=` de la URL de googlevideo, menos 10 min de margen), para que sobrevivan reinicios. El caché en memoria se queda.
- Medir: registrar en el log el tiempo de resolución (ms) por canción y la fuente (caché/yt-dlp/innertube).
- No cambiar la selección de formatos.

**A3. Pegar una playlist de YouTube.** `extractPlaylistId` y `getPlaylistTracks` ya existen. Al pegar en el buscador una URL con `list=` (incluye `watch?v=..&list=..`), se muestra una tarjeta "Playlist · N canciones" con dos botones: "Agregar todo a la cola" y "Reproducir ahora".
- Sin duplicados con la cola actual. Tope de 200 canciones.
- Las listas "Mix" (`RD…`) se limitan a 50.
- Las canciones se resuelven poco a poco (A2).

**A4. QR en pantalla 2** (`OverlayCompositor.ts`, sección 5): "Pide tu canción" arriba, QR en el centro, logo o nombre del local abajo. La firma "Proyecta · by Lantify" queda donde está. Esto aplica también a la tarjeta del QR en la página del negocio si se dibuja igual.

**A5. Posición en la cola en el celular del cliente.**
- El renderer informa al proceso principal el orden de la cola, como hace hoy con `reportUpNext`: nuevo IPC `requests:queue-order` con la lista de `requestId` en orden, deduplicado y solo cuando cambia.
- `GuestGateway.status()` agrega `position` (1 = la siguiente) y `ahead` (canciones antes).
- La página local muestra "Tu canción va de 3ª en la cola" y "¡Es la siguiente!". Con estado `playing` muestra "¡Está sonando!".
- En la nube, `CloudMusicConnector` manda `position` en el mensaje de estado del pedido (campo opcional del contrato).

---

## B. Automix inteligente (solo automix; el DJ y los pedidos no se filtran)

Base existente: `QueueAndAutomixEngine.ensureRadioSuggestionQueued`, `radioSeedCandidates`, `RecommendationEngine` (perfil de gusto, filtros por regex), `scoreRecommendationCandidate`, y tablas `history_entries`, `track_feedback` y `blocked_channels`.

**B1. Filtro de calidad.** Se acepta un candidato si cumple al menos una de estas condiciones:
- Es oficial: canal que termina en `- Topic`, contiene `VEVO`, viene de la radio de YouTube Music (tipo canción), `author.is_verified_artist`/`is_verified` de youtubei.js, o el canal coincide con el artista del título.
- Tiene ≥ 1.000.000 de vistas. Escribir `parseViews()` para "1,2 M de vistas", "1.2M views", "345 mil vistas" y "1.234.567 vistas", con pruebas.

Si no es oficial y no se conocen sus vistas, se descarta. Nunca se filtran los pedidos ni lo que pone el DJ.

**B2. Perfil del momento.** El siguiente tema se calcula con varias fuentes, no solo la última canción:
- Semillas ponderadas: la canción actual (0,45), los artistas más puestos del turno (0,30) y lo que más sonó en este local el mismo día de la semana ±1 h en las últimas 8 semanas (0,25), tomado de `history_entries`.
- La energía y el género del turno se toman de lo que ya sonó y de la hora.

**B3. Géneros sin saltos bruscos.**
- Clasificador `genreOf(track)`: primero un léxico de artistas (archivo `genreLexicon.ts`, unos 300 artistas latinos, anglo y populares en Colombia), luego palabras del título ("salsa", "vallenato", "remix reggaeton"…), luego el género heredado de la semilla.
- Géneros: reggaeton/urbano, pop latino, salsa, merengue, bachata, vallenato, popular/despecho, balada/romántica, rock en español, pop anglo, electrónica, regional mexicano, champeta/afro, crossover/otros.
- Una matriz de vecindad define qué cambios se permiten. Ejemplos: reggaeton ↔ pop latino ↔ electrónica; salsa ↔ merengue ↔ bachata; balada ↔ pop latino ↔ rock en español; vallenato ↔ popular; reggaeton ↛ balada.
- Tras 4 a 6 canciones del mismo género se permite girar hacia un vecino. Nunca se salta a un género no vecino.

**B4. Riesgo medido.**
- Alrededor del 20 % de las elecciones del automix son canciones que nunca han sonado en el local pero son famosas (≥ 10 M de vistas u oficiales con ≥ 1 M) y del mismo género o uno vecino.
- No se repite un artista en las últimas 4 canciones ni una canción en las últimas 3 h.

**B5. Aprende del DJ.** Si el DJ salta una sugerencia del automix en los primeros 30 s, eso cuenta como feedback negativo (`track_feedback`). Si la deja completa, cuenta como positivo. Ya existe la tabla; usarla en el puntaje.

Todo es puro y probado: `scoreCandidate(context, candidate)` con pruebas de los casos reggaeton→balada (rechazado), novedad famosa (aceptada), video sin vistas no oficial (rechazado) y semillas del mismo día y hora.

---

## C. Promos del negocio (flyers y promos generadas)

Configuración en Proyecta: Ajustes → "Video y pantallas" → sub-sección **"Promos del negocio"**. Funciona con cualquier plan. El panel equivalente en Lantify POS queda para después.

- **Flyers**: subir imágenes (JPG/PNG/WebP). Se redimensionan a 1080 px de lado mayor y se pasan a JPEG ~80 %. Cada flyer tiene un título opcional, días y horas en que aplica (por ejemplo vie-sáb 20:00-23:00) y un interruptor.
- **Promo generada** (si no hay flyer activo): plantilla configurable con tipo (2x1, % de descuento, cupón, happy hour, texto libre), título, detalle, código de cupón opcional, vigencia y colores tomados del local. Proyecta la dibuja como tarjeta: en canvas para la pantalla 2 y en HTML/CSS para el celular.
- **En el celular**: al abrir la página del QR aparece una ventana emergente con el flyer o la promo activa. Se cierra con X o tocando fuera, se muestra una vez por sesión del navegador, es accesible (foco, Escape) y lleva animación suave.
  - La página local la toma de `/api/info` → `promo: { kind:'flyer', id, title } | { kind:'card', … } | null`, y la imagen de `/api/promo/:id.jpg`.
  - En la nube, `info.promo` viaja sin la imagen (solo la tarjeta). El flyer en la nube queda pendiente del bloque G, porque necesita almacenamiento en la nube.
- **En la pantalla 2**: la promo activa aparece cada N minutos (por defecto 10), durante 12 s. Nunca aparece en los últimos 20 s de una canción ni durante una transición. Respeta las zonas del QR y del OSD. Se puede desactivar.

---

## D. Karaoke (cada función con su interruptor en Ajustes → nueva sección "Karaoke")

**D1. Letra sincronizada.**
- Se busca en LRCLIB (`https://lrclib.net/api/get?artist_name&track_name&album_name&duration`, sin clave) y se guarda en SQLite.
- En la pantalla 2 se ven dos líneas: la actual se ilumina con barrido según el tiempo del deck al aire y la siguiente aparece atenuada.
- Hay un ajuste de desfase de ±0,1 s por canción, que se guarda.
- Si el título contiene "karaoke" o "lyrics", no se dibuja la letra, porque el video ya la trae.
- Si no se encuentra letra, no se muestra nada.

**D2. Turnos de cantantes.**
- En la página del QR, un botón "Quiero cantar" pide nombre (máximo 20 caracteres, pasa por el filtro de palabras) y canción, que se busca y prefiere la versión karaoke.
- El DJ ve la lista de turnos en la pestaña de pedidos, con opciones para aceptar, rechazar o reordenar.
- La pantalla 2 muestra "Ahora canta: Ana" y una tarjeta de entrada animada "Prepárate, Ana · Mesa 4" con cuenta regresiva de 5 s. Abajo se lee "Sigue: Carlos".
- El celular del cantante muestra su turno ("Faltan 2 cantantes").

**D3. Puntaje y aplausómetro.**
- Con micrófono, se elige en Ajustes y se usa `getUserMedia` solo cuando el karaoke está activo. El puntaje del show se calcula con:
  - Presencia de voz durante las líneas de letra.
  - Afinación: la clase de tono de la voz (detección de tono YIN) contra el croma dominante de la pista, que se toma del analizador de audio del deck.
  - El aplauso al final (nivel del mic 8 s después de terminar).
  - El resultado es 0-100, con una tarjeta animada al final y el ranking "Estrella de la noche".
  - Se presenta como juego, no como evaluación profesional.
- **Sin micrófono** (no hay dispositivo de entrada o se negó el permiso), el puntaje es solo del público: al terminar, los celulares conectados votan de 1 a 5 estrellas durante 20 s. Ajustes lo indica: "Sin micrófono: el puntaje lo da el público".

**D4. Duelo y reacciones.**
- **Duelo**: dos cantantes, uno después del otro, y luego votación de 30 s desde el celular, con un voto por dispositivo. El resultado se anima en la pantalla 2.
- **Reacciones**: lista cerrada definida por nosotros: 👏 🔥 ❤️ 🎤 🙌 ⭐ 🎉 😍.
  - El servidor solo acepta los IDs de la lista (`clap, fire, heart, mic, hands, star, party, love`) y nunca texto libre.
  - Límite de 1 reacción cada 2 s por dispositivo y máximo 12 en pantalla a la vez.
  - Las reacciones suben flotando en la pantalla 2. El DJ las apaga con un interruptor.
- **Filtro de palabras** (`profanityFilter.ts`): lista en español de Colombia e inglés, normaliza acentos, números por letras (`3`→e, `0`→o) y repeticiones. Se aplica a nombres de cantantes y a cualquier texto que el cliente vea en pantalla.

**D5. Extras útiles.**
- **Tono ±**: transporta de −4 a +4 semitonos sin cambiar la velocidad (AudioWorklet de pitch-shift), para que el cantante se acomode. El video sigue en sincronía.
- **Quitar voz**: reduce la voz con cancelación del canal central (L−R con filtro de bandas), para canciones sin versión karaoke. Interruptor por deck.
- **Preferir versión karaoke**: para los turnos se buscan primero las versiones karaoke de canales conocidos.
- **Resumen de la noche**: al cerrar el turno, la pantalla 2 puede mostrar el top 3 de cantantes y las canciones más pedidas.

---

## E. Requisitos del sistema

Crear `docs/requisitos-del-sistema.md` y mostrar el resumen en Ajustes → "Acerca de".

| | Mínimo | Recomendado |
|---|---|---|
| Sistema | Windows 10 64-bit | Windows 11 64-bit |
| CPU | Intel Core i3 8ª gen / Ryzen 3 2200G | Intel Core i5 10ª gen / Ryzen 5 3600 o superior |
| RAM | 8 GB | 16 GB |
| Gráficos | Integrados con decodificación H.264/VP9 por hardware | Iris Xe, Radeon Vega 8 o tarjeta dedicada |
| Disco | 2 GB libres (SSD preferido) + caché | SSD con 10 GB libres |
| Internet | 10 Mbps estables | 25 Mbps o más, por cable |
| Pantallas | 1 pantalla + TV/proyector por HDMI | Igual, a 1080p |
| Audio | Salida del PC | Tarjeta USB o controladora con 2 salidas (altavoces + cue) |
| Karaoke | Opcional | Micrófono USB o interfaz de audio |

Con `motionLevel: 'suave'` y video a 720p, Proyecta funciona en el equipo mínimo.

---

## F. Animaciones e identidad

Nuevo ajuste `motionLevel: 'completo' | 'suave' | 'apagado'`. Por defecto es 'completo'. Con `prefers-reduced-motion` pasa a 'suave'.

- **Pantalla 2** (canvas):
  - Tarjeta de cambio de canción con barrido de luz.
  - Borde o resplandor suave que sigue los graves del deck al aire, con baja opacidad.
  - Entradas y salidas con easing en todas las tarjetas (QR, promo, letra, turnos).
  - Pantalla de espera con el logo "respirando".
  - Reacciones flotando.
- **App principal** (CSS/Tailwind, sin librerías nuevas salvo que sea necesario):
  - Disco del deck que gira mientras suena.
  - Brillo en la forma de onda mientras carga.
  - Elementos de la cola que entran y salen con transición.
  - Indicador de "resolviendo" en la cola.
  - Micro-interacciones en los botones de deck (presión).
  - Pulso del VU en el encabezado.
- Siempre con `transform`/`opacity`, sin animar layout, y sin bajar los FPS del render de salida.

---

## G. Lado Lantify (repo `C:\Users\Luis\Desktop\pos-system\pos-system`) — después de A-F

- Contrato: agregar los campos opcionales `position`/`ahead` en el estado del pedido, `promo` (tarjeta) en `info`, `karaoke` en `info` (`singer`, `nextSinger`, `duel`, `voting`) y los mensajes huésped → local `{t:'sing'}`, `{t:'react', id}` y `{t:'vote', …}`. Se copia idéntico en los dos repos.
- `cloud/api-worker/src/music.ts`: retransmitir los campos y mensajes nuevos, con validación, la lista cerrada de reacciones y el límite por dispositivo.
- `musicPage.ts`: copiar `GUEST_HTML`, `GUEST_CSS` y `GUEST_JS` de Proyecta.
- La nube se despliega solo con el OK de Luis.

## Orden de trabajo

A → B → C → D → F → E → G. Cada bloque lo hace un Coder; Opus revisa. Al final: pruebas completas, subir la versión a 3.8.0, actualizar `AI_CONTEXT.md` y pedir el OK de Luis.
