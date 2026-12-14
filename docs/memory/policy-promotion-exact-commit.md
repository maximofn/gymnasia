---
name: policy-promotion-exact-commit
description: La promoción firmada de la política vale solo para el commit exacto de la PR; actualizar la rama con main antes de firmar y promocionar
metadata:
  type: feedback
---

El check `gymnasia/policy-promotion` solo pasa a verde si hay un despliegue
Production con `sourceCommit` igual al **head exacto** de la PR
(`evaluatePolicyPromotion` en `scripts/prompt-policy/policy.mjs`). Y el ruleset
de `main` exige que la rama esté al día con `main` para fusionar.

**Why:** el 6-12-2026, en la PR de Coach con ejercicios del catálogo, se promocionó
staging y producción y después se pulsó «Update branch» porque la PR iba por detrás
de `main` (solo commits del tablero). El nuevo commit de merge invalidó la promoción
y el mantenedor tuvo que firmar staging y producción otra vez con Bitwarden.

**How to apply:** antes de pedir al mantenedor que firme y promocione, actualizar la
rama con `main` y esperar a que los checks pasen. Entre la promoción y la fusión no
hacer ningún push ni update-branch. Si `main` avanza en medio, fusionar enseguida no
es posible: habrá que repetir la promoción. Firmar exige la sesión de Bitwarden del
mantenedor (en wallabot: `bw` en `~/.local/bin`, ids en `~/.zshrc`); el agente no
puede hacerlo. Las aprobaciones de los entornos Staging/Production sí las puede dar
el agente cuando el mantenedor lo dice en el chat.

Repetir la promoción del mismo paquete no funciona: el id del candidato es
`policy-v<version>-<hash del prompt>` y `publish-staging` crea una release
inmutable con ese nombre, así que falla con «asset under the same name already
exists». Hay que subir `version` en `policy/signing/bundle.config.json`, volver a
firmar (`policy:bundle:sign`) y promocionar staging y producción de nuevo.
