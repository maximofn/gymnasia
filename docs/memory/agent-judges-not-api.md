---
name: agent-judges-not-api
description: Los correctores de las evaluaciones son agentes (un subagente propio y Codex), no llamadas a la API
metadata:
  type: feedback
---

Para corregir los resultados de una evaluación no se llama a la API de un modelo. Se lanza un
subagente propio y, además, Codex desde la terminal (`codex exec "PROMPT"`), con el mismo
contexto que habría recibido el corrector por API.

**Why:** lo pidió el mantenedor el 1 de enero de 2027. En esa medición los dos agentes
coincidieron en el 97 % de los veredictos; los dos correctores por API, en el 75 %.

**How to apply:** sigue `docs/testing/agent-judges.md`.
