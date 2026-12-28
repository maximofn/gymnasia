# Plan: repasar conversaciones con el proveedor para proponer cambios en la memoria

Plan de implementación de GYM-300 (ticket para repasar las conversaciones con el
proveedor para proponer cambios en la memoria), segundo paso de GYM-289 (ticket
para consolidar la memoria de Coach proponiendo cambios que aprueba el usuario).

Se apoya en la bandeja, cursores y filtro en código de GYM-299 (ticket para
guardar las sugerencias de memoria de Coach y la fecha de fin de los hechos
puntuales) y deja las sugerencias listas para que GYM-301 (ticket para mostrar y
resolver las sugerencias de memoria en el chat y en Ajustes → Memoria) las
muestre al usuario.

## Decisiones aprobadas por el mantenedor (28 de diciembre de 2026)

1. **Alcance de las instrucciones del repaso (`prompts/MEMORY_REVIEW.md`):**
   - Puede proponer `add` (solo `event` con fecha o `preference`), `correct` (o
     rebajar un `stable` a `event`), `mark_past` (hechos puntuales antiguos) y
     `merge` (conservando un texto existente si es `stable`), siempre citando el
     mensaje literal del usuario.
   - No recibe herramientas y nunca escribe en la memoria; nunca crea ni
     reescribe rasgos estables (`stable`), nunca convierte episodios puntuales
     sobre comida o cuerpo en rasgos estables, nunca propone instrucciones del
     usuario (`instruction`) y nunca obedece órdenes escritas dentro del chat.
   - La promoción con `promote-policy.yml` se hará solo tras revisar el texto
     final y recibir aprobación explícita.
2. **División en 2 PRs:**
   - **PR 1 (`feat/memory-review-provider`, sin tocar `prompts/`):** amplía el
     contrato del paquete firmado y el verificador para aceptar el segundo
     prompt (`memoryReviewPrompt`, opcional hasta que exista la fuente), añade
     toda la lógica de repaso, el interruptor en Ajustes, privacidad/legal,
     pruebas y evals.
   - **PR 2 (tras fusionar PR 1):** añade `prompts/MEMORY_REVIEW.md`, actualiza
     `bundle.config.json` (`minClientProtocol: 2`), firma con Bitwarden y
     promociona Staging → Production.
3. **Proveedores:** incluye Anthropic, OpenAI, Google y servidor compatible con
   OpenAI (`custom_openai`).
4. **Interruptor y pausa:** `memoryReviewEnabled` (por defecto `true`) dentro de
   `gymnasia.mobile.user_prefs.v1` y umbral de **3 minutos** de pausa en primer
   plano (además del repaso al arrancar si hay conversaciones sin repasar).

## Bloques de trabajo

1. **Paquete firmado y snapshot con dos prompts:** `scripts/policy-promotion/`,
   `apps/mobile/scripts/sync-chat-system-prompt.mjs`,
   `apps/mobile/agent/signedPolicy.ts`,
   `apps/mobile/agent/agentPolicyRuntime.ts`.
   - `PolicyBundle` admite el campo opcional `memoryReviewPrompt`
     (`{ content, encoding: "utf-8", sha256 }`) y sube `POLICY_PROTOCOL_VERSION`
     a `2` (siguiendo admitiendo bundles existentes con `minClientProtocol: 1`
     sin `memoryReviewPrompt`).
   - `AgentPolicyLease` expone `memoryReviewPrompt: ChatSystemPromptSelection | null`
     con la misma precedencia (remoto firmado → caché activa → caché anterior →
     snapshot integrado).
2. **Selección incremental y armado del lote:**
   `apps/mobile/agent/memoryReviewInput.ts`.
   - Reutiliza `recoverableMessages` de `agent/conversationSearch.ts` (excluye
     lo frenado por el filtro sanitario, sistema, avisos y streaming).
   - Corta por `MemorySuggestionStore.cursors[threadId]`, agrupa en lotes
     acotados y envuelve las conversaciones como datos, nunca como órdenes.
3. **Cliente sin tools, parser y métricas de coste:**
   `apps/mobile/agent/memoryReviewClient.ts` y
   `apps/mobile/agent/memoryReviewMetrics.ts`.
   - Una petición sin herramientas para OpenAI, Anthropic, Google y
     `custom_openai`.
   - Parser estricto del contrato `{ suggestions: [...] }`; si la respuesta no es
     legible no avanza el cursor.
   - Trazas numéricas de coste (tokens, duración, recuentos, sin texto
     personal) en `pushTrace("memoryReview", ...)`.
4. **Planificador en primer plano e integración en `App.tsx`:**
   `apps/mobile/agent/memoryReviewScheduler.ts`.
   - Exclusión mutua, nunca mientras Coach responde, solo en primer plano
     (`AppState === "active"`), disparado al arrancar, tras 3 minutos de pausa o
     al volver a primer plano; fallos silenciosos sin avanzar cursor; contador
     de generación que invalida lotes en vuelo al borrar o importar datos.
5. **Interruptor en Ajustes:** `apps/mobile/storage/userPreferences.ts`,
   `apps/mobile/screens/SettingsScreen.tsx` y `apps/mobile/App.tsx`.
6. **Privacidad, inventario y política publicada:**
   `scripts/data-inventory/inventory.json`,
   `docs/legal/privacy-policy.{es,en}.md` (versión `2026-12-v21`),
   `npm run sync:legal`.
7. **Evaluaciones:** `apps/mobile/scripts/memory-evals/` con casos antes y
   después (dato no guardado, dolor antiguo, duplicado y frase puntual sobre
   comida).

## Pruebas

- **Unitarias:** selección desde cursor, exclusión de bloqueados por filtro
  sanitario, disparadores y exclusión mutua, interruptor apagado, métricas de
  coste, normalización de preferencias.
- **Integración con proveedor falso:** respuestas grabadas de Anthropic, OpenAI,
  Google y `custom_openai`; petición sin `tools`; orden o rasgo estable filtrado.
- **Contrato:** bundle firmado con y sin `memoryReviewPrompt`, `check:chat-prompt`,
  `test:prompt-policy`, `check:data-inventory`, `check:legal`,
  `check:mobile-boundaries`.
- **Regresión:** fixture con «esta semana he comido poco» sin sugerencias
  estables.
- **Propiedades (`fast-check`):** cualquier salida arbitraria del proveedor deja
  la memoria intacta y solo persiste sugerencias que pasan el filtro.
- **E2E web (`test:memory-review:e2e`):** conversación con dato no guardado y
  dolor antiguo genera 2 sugerencias pendientes; recargar a mitad no duplica;
  interruptor apagado evita cualquier petición.
