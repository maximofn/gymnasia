---
name: merge-board-only-prs
description: Las PR que solo actualizan el tablero se fusionan siempre, sin preguntar
metadata:
  type: feedback
---

Toda PR que solo actualice el tablero (`arquitectura-agente/data/board.json`) se
fusiona sin preguntar, con las comprobaciones en verde.

**Why:** lo decidió el mantenedor el 27-12-2026. Es un espejo de Linear: no compila
Android ni cambia la app, y preguntar solo retrasaba que se publicara.

**How to apply:**
- Vale para las que abre el asistente y para las de la conciliación automática.
- Tras fusionar, comprobar que `Deploy architecture board` termina bien.
- Si la PR toca otro fichero (también el código del tablero, `CLAUDE.md` o la
  memoria), no entra aquí.

Relacionado: [[approve-production-builds]], [[publish-to-play-without-asking]].
