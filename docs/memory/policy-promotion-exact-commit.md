---
name: policy-promotion-exact-commit
description: El agente firma y activa las instrucciones de Coach con sign-policy.yml, sin Bitwarden; el mantenedor solo aprueba el cambio en el chat
metadata:
  type: feedback
---

Desde GYM-384 (ticket para firmar y activar las instrucciones desde GitHub, sin
Bitwarden), el agente firma el paquete, lo activa en Staging y Production y aprueba esos
entornos sin intervención del mantenedor. Sigue haciendo falta su «sí» explícito en el chat
cuando cambia lo que Coach puede o no puede hacer. Pasos en «Firmar desde GitHub» de
`docs/architecture/policy-environments.md`.

**Why:** solo desarrolla una persona y su firma era un cuello de botella. El 6 y el 31 de
diciembre de 2026 hubo que repetir firma y activaciones porque `main` avanzó con cambios del
tablero. El mantenedor aceptó el 31-12-2026 que quien controle su cuenta de GitHub o una
sesión del agente pueda firmar.

**How to apply:** pedir la aprobación del texto, subir `version` en
`policy/signing/bundle.config.json`, firmar, activar y fusionar. Incorporar `main` después de
activar ya no obliga a repetir si `prompts/` y `policy/` quedan idénticos a lo activo; si
cambia algo ahí, sí. El mismo paquete no se puede publicar dos veces: el id es
`policy-v<version>-<hash>` y la release es inmutable, así que hay que subir `version`.
Bitwarden queda como respaldo y solo lo usa el mantenedor.
