---
name: publish-to-play-without-asking
description: Si el mantenedor pide subir algo a Google Play, hacer todo el recorrido sin volver a pedir confirmación
metadata:
  type: feedback
---

Cuando el mantenedor diga que se suba un cambio a Google Play («súbelo a Google Play»,
«publícalo»), esa frase ya es la confirmación. Haz sin preguntar:

1. Sacar la PR de borrador si hace falta y fusionarla con las comprobaciones en verde.
2. Aprobar la build en `Production` y comprobar que la versión llega a Google Play.
3. Coordinar wallabot: pedir la pausa antes y avisar a `articulator` al terminar.

**Why:** lo decidió el mantenedor el 24-12-2026, al publicar la 1.84.1. Ya había dado la
orden y repetirle las preguntas solo retrasaba la publicación.

**How to apply:**
- Vale para el cambio del que se está hablando, no para otras PR abiertas ni para
  publicaciones futuras. Sin esa orden, se sigue preguntando antes de fusionar una PR que
  toca `apps/mobile/**`.
- Si queda algún riesgo, como una prueba pendiente en el móvil, se cuenta en una frase y
  se sigue adelante.
- No cubre rechazar una build, reintentar o sustituir una versión fallida, cambiar países
  o permisos, ni promocionar `prompts/` o `policy/health-safety/`.
- Esperar a que wallabot esté libre no es preguntar: se espera igual.

Relacionado: [[approve-production-builds]], [[wallabot-gpu-coordination]],
[[no-push-to-main-without-permission]].
