---
trigger: always_on
---

Lee y sigue **AGENTS.md** (raíz del repo): reglas, diseño, contexto y bitácora compartida entre Antigravity, Claude Code y Codex. Al terminar un trabajo, agrega tu entrada en su Bitácora.

Sigue siempre el flujo optimizado de **`docs/agentes/metodo-de-trabajo.md`**:
- Orquestador (no codifica) → Preguntar en 1 tanda → Explorador en 1 pasada (solo lectura, `graphify` primero si existe) → Spec → **Evaluador Claude Opus aprueba el Spec antes de escribir código (Opus no escribe código)** → Briefs + Git worktrees por bloque en paralelo (Coders con modo ponytail) → Revisión final en paralelo → Bitácora en `AGENTS.md`.
