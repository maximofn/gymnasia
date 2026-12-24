---
name: approve-production-builds
description: Aprobar siempre, sin preguntar, las builds Android que esperan el entorno Production
metadata:
  type: feedback
---

Cuando una ejecución de `build-apk.yml` quede esperando la aprobación del entorno
`Production`, apruébala tú sin preguntar. El mantenedor lo autorizó de forma
permanente el 8 de diciembre de 2026.

**Why:** una ejecución sin aprobar bloquea todas las builds siguientes, y la decisión
humana ya se tomó al confirmar la fusión de la PR que la lanzó.

**How to apply:** aprobar con `gh api ... pending_deployments -f state=approved`
(comando en CLAUDE.md). Sigue siendo obligatorio pedir confirmación antes de fusionar
una PR que toca `apps/mobile/**`, salvo lo dicho en [[publish-to-play-without-asking]], y rechazar una build sigue siendo decisión del
mantenedor. Relacionado: [[no-push-to-main-without-permission]].
