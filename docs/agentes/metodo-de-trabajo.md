# Método de trabajo con agentes (orquestador + subagentes, ahorro de tokens)

Es el método que usamos en Lantify POS con Claude Code, adaptado al orquestador de Antigravity para Proyecta.
Se probó en Lantify Fase 11 (13 hallazgos, 4 Coders en paralelo, 1860 pruebas, publicación 3.12.0) y en Proyecta 3.8.0 (7 bloques en paralelo, 3 revisores, 340 pruebas).
**La meta es gastar poco sin bajar ni la precisión ni la calidad.**

Léelo junto con `AGENTS.md`, que tiene las reglas del proyecto, el diseño y la bitácora.

---

## 1. Roles: el modelo caro solo piensa

| Rol | Modelo en Antigravity (sugerido) | Hace | No hace |
|---|---|---|---|
| **Orquestador** | El más fuerte (Gemini Pro alto, o Claude si está disponible) | Entiende el pedido, pregunta a Luis lo que cambia el diseño, escribe el spec y los briefs, reparte, revisa reportes y 1-2 capturas, une ramas, commit y publicación (con OK de Luis) | Leer código a fondo, escribir código |
| **Evaluador de Plan (Opus)** | Claude Opus (revisión directa del Spec o vía `/swarm`) | Evalúa el Spec y el cumplimiento del método antes de iniciar los Coders; aprueba o pide ajustes | **Nunca escribe código ni implementa archivos** (ahorro estricto de tokens) |
| **Explorador** | Rápido y barato (Gemini Flash / `flash`) | **Una sola pasada** de mapeo con todos los puntos juntos. Primero consulta `graphify-out/graph.json` si existe. Devuelve `archivo:línea` y 1-2 líneas por punto | Editar, opinar sobre diseño |
| **Coder** | Intermedio (Gemini Pro normal o Sonnet) | Escribe el código del brief, corre `typecheck`, pruebas y build, y saca capturas | Cambiar el alcance, tocar archivos de otro grupo |
| **Revisor** | Intermedio, con contexto limpio | Revisa el diff con un enfoque (seguridad, errores de integración, React/UX). Máximo 5-8 hallazgos reales con `archivo:línea` | Corregir: solo reporta |

Regla de oro: **cada agente arranca sin el historial del orquestador.** Todo lo que necesita va en su brief.

---

## 2. Flujo

1. **Preguntar (orquestador).** Solo lo que cambia el diseño, en una sola tanda de 2 a 4 preguntas con opciones. Lo demás lo decide el orquestador y lo anota como supuesto.
2. **Mapear (explorador).** Una pasada con la lista numerada de puntos. Si existe `graphify-out/graph.json`, primero `graphify query "<pregunta>"` y luego leer solo las líneas ubicadas.
3. **Spec (orquestador).** Un archivo `docs/superpowers/specs/AAAA-MM-DD-<tema>.md` con:
   - Reglas comunes.
   - Un bloque por tema (A, B, C…), cada uno con qué hacer, archivos clave citados del mapeo, criterio de "terminado" y pruebas esperadas.
   - Decisiones de Luis, copiadas tal cual.
3b. **Compuerta de aprobación del Spec (Evaluador Opus).** Ningún Coder arranca ni se crean worktrees hasta que el Evaluador (**Claude Opus**) revise el Spec y el método, verifique vacíos o riesgos y dé su aprobado explícito. Opus solo evalúa planes; **nunca escribe código**.
4. **Briefs en archivos, no en el chat.**
   - `.superpowers/sdd/<tema>/common.md`: reglas comunes, escritas una sola vez.
   - `X-brief.md` por bloque: cita las líneas que encontró el explorador.
   - El prompt de cada Coder queda en 3-5 líneas, por ejemplo: "Lee common.md y tu brief X. Graphify primero. Verifica con typecheck/test/build. Commit solo tus archivos en tu rama. Resumen de máx. 15 líneas."
5. **Paralelo por archivos.**
   - Cada bloque va en su propio **git worktree y rama**: `git worktree add ../p-<bloque> -b feat/<bloque> HEAD`. Para no reinstalar todo, `node_modules` puede ser un *junction* al de la carpeta principal (`New-Item -ItemType Junction`).
   - La lógica nueva va en **archivos nuevos**. Los archivos grandes compartidos (`App.tsx`, `OverlayCompositor.ts`, `SettingsTab.tsx`, `localRequestPage.ts`, `types.ts`) solo reciben cambios **pequeños y aditivos**. Así los conflictos al unir son triviales: casi siempre "quedarse con los dos lados".
   - Si dos bloques necesitan el mismo formato de datos (por ejemplo, contrato con la nube), el orquestador lo fija primero en un archivo de notas y los dos lo siguen al pie de la letra.
6. **Unir (orquestador).**
   - Hacer `git merge` de cada rama en cuanto termine, sin esperar a las demás.
   - Resolver conflictos conservando ambos lados.
   - Después de cada unión, correr `typecheck` y las pruebas.
7. **Revisión final en paralelo.**
   - Lanzar 2 o 3 revisores a la vez, cada uno con un enfoque:
     - seguridad (entradas de clientes, IPC, límites)
     - errores de integración entre bloques
     - React/UX y accesibilidad
   - Los hallazgos van a un archivo `review-findings.md`, numerados.
   - Un Coder los corrige todos de una vez y agrega una prueba por cada arreglo de comportamiento.
8. **Cerrar.**
   - Subir la versión y actualizar `AI_CONTEXT.md`.
   - Escribir la entrada en la **Bitácora de `AGENTS.md`**.
   - Pedir el OK de Luis para publicar.

---

## 3. Modo ponytail (va en todos los briefs)

> "Desarrollador senior perezoso: el mejor código es el que no se escribe. Se resuelve todo el problema con el mínimo código nuevo."

1. **¿Hace falta?** No agregues opciones, configuraciones ni flexibilidad que nadie pidió. Nómbralas en una línea y sigue.
2. **¿Ya existe en el repo?** Si hay un helper, componente, servicio o patrón, úsalo igual que el código vecino.
3. **¿Lo da la plataforma o una dependencia ya instalada?** Úsala. **Nunca agregues una dependencia por unas pocas líneas.**
4. **¿Cabe en una línea que se entienda de un vistazo?** Que sea una línea.
5. Si no, escribe el mínimo código que funcione.

- Ser perezoso con la solución, **nunca con el cambio**: hay que terminar todo lo que la tarea toca (llamadores, pruebas, fixtures, tipos, IPC, preload).
- **Borrar es mejor que agregar.** Respeta las capas y convenciones que ya existen.
- **Para arreglar un bug,** busca todos los llamadores de la función y corrige la causa raíz una sola vez, en el código compartido. Barre el mismo error en toda el área.
- **Comenta solo el porqué** que el código no muestra, en una línea. Si un atajo tiene límite, déjalo así: `// shortcut: <el límite>, <cuándo mejorarlo>`.
- **La lógica nueva no trivial lleva su prueba pequeña:** una rama, un parser, seguridad o dinero.
- **Nunca se recorta:** validación en las fronteras de confianza, manejo de errores que evita perder datos, seguridad, accesibilidad, ni lo que Luis pidió.

---

## 4. Reglas de gasto

- **Reportes de largo fijo** (10-25 líneas): qué cambió (archivos), comportamiento, conteo de pruebas, qué no se probó o quedó pendiente. Si hay más detalle, va a `X-report.md`, que solo se abre si hace falta.
- **Lo largo va en segundo plano** (agentes, instaladores, builds). No se hace polling, ni se lee el transcript completo de un agente.
- **No releer** lo que ya está en el contexto, en el spec o en la bitácora. No recapitular.
- **Las respuestas a Luis** dicen qué cambió, qué no se probó y la pregunta que falta. No repiten el plan.
- **Agrupar los pedidos pequeños** en lotes de 10 a 15 puntos. Un lote cuesta mucho menos que 15 conversaciones sueltas.
- **Dar la ruta de pantalla** en el pedido (por ejemplo, "Ajustes › Karaoke"): le ahorra la mitad del trabajo al explorador.
- **Ajustar el esfuerzo al paso:** bajo para orquestar y unir, alto solo para planear algo nuevo o revisar seguridad.
- **Ver fallar primero las pruebas de servidor y seguridad.** El reporte dice "la vi fallar: sí/no".

---

## 5. Diseño y capturas (Luis es exigente con lo visual)

- Cada brief de interfaz incluye esta lista de calidad:
  - Acciones importantes arriba.
  - Agrupar y filtrar las listas largas.
  - Estados vacíos compactos.
  - Reutilizar los componentes y tokens de `DESIGN.md`. Nada de colores sueltos.
  - Foco visible y uso con teclado.
  - Textos en español de Colombia.
- **Capturas mínimas:**
  - Proyecta corre con `npm run dev` (Electron). El orquestador lo arranca **una sola vez** y los Coders lo reutilizan, sin abrir varias instancias.
  - Las capturas de la ventana principal se sacan a 1366 px de ancho, y las de Pantalla 2 a 1920×1080.
  - El orquestador revisa 1 o 2 capturas clave, no todas.
- **Lo que no se puede probar sin hardware** (micrófono, cue y altavoces, segunda pantalla) se anota como **"probar en la cabina"** en el reporte y en la bitácora. Nunca se da por probado.

---

## 6. Plantillas

### `common.md`
```markdown
# Reglas comunes · <tema>
- Repo/rama base: <ruta> · <commit>. Spec: docs/superpowers/specs/<archivo>.md
- Lee AGENTS.md (reglas, diseño) y aplica modo ponytail.
- Graphify primero si existe graphify-out/graph.json.
- Lógica nueva en archivos nuevos; cambios pequeños y aditivos en App.tsx, OverlayCompositor.ts, SettingsTab.tsx, localRequestPage.ts y types.ts.
- No tocar: marcadores de localRequestPage.ts (`pnav-by`, `nav-extra`, `/app.js`), graphify-out/, node_modules.
- Contrato con Lantify: solo campos opcionales; anota "Pendiente para Lantify".
- Verificación: npm run typecheck, npm test y npm run build en verde.
- Commit solo de tus archivos en tu rama. Sin subir versión ni publicar.
- Reporte de máx. 15 líneas: archivos, comportamiento, pruebas, qué no se probó.
```

### `X-brief.md`
```markdown
# Bloque X · <nombre>
Objetivo: <1-2 líneas>.
Dónde (del mapeo): `archivo.ts:120-180` (qué hay ahí), `otro.ts:45`.
Hacer:
1. …
2. …
Terminado cuando: <criterio observable>.
Pruebas: <casos concretos que deben existir>.
Fuera de alcance: <lo que NO se toca>.
```

### Prompt del Coder (3-5 líneas)
```text
Worktree: <ruta> (rama feat/<bloque>). Lee .superpowers/sdd/<tema>/common.md y X-brief.md.
Implementa el bloque X con modo ponytail. Verifica typecheck/test/build.
Commit solo tus archivos. Reporta en ≤15 líneas.
```

### Prompt del revisor
```text
SOLO LECTURA. Repo <ruta>, diff `git diff <base>..HEAD -- src`. Enfoque: <seguridad | integración | React/UX>.
Reporta solo problemas reales verificados, máx. 8: severidad, archivo:línea, escenario que falla, arreglo.
```

---

## 7. Coordinación con las otras herramientas

| Herramienta | Repo |
|---|---|
| Antigravity | Proyecta (este repo) |
| Claude Code | Lantify POS y su nube |
| Codex | Web y marketing |

- **Contexto compartido:** la Bitácora de `AGENTS.md`. Cada trabajo terminado deja su entrada.
- **Lo que toca la nube o el contrato** se anota como **"Pendiente para Lantify"** y lo hace Claude Code. El contrato `docs/integraciones/lantify-musica.md` queda idéntico en los dos repos.
- **Nada se publica ni se despliega sin el OK explícito de Luis.**
