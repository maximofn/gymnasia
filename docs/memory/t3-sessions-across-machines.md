---
name: t3-sessions-across-machines
description: Cómo escribir desde una sesión de T3 Code del Mac a otra de wallabot (y al revés), enlazando los dos entornos por Tailscale
metadata:
  type: reference
---

Las sesiones de T3 Code de otra máquina no salen en `ListAgents`. Se llega a ellas con
las tools de T3 y el `environmentId` de esa máquina:

1. `t3_environment_links`: si wallabot aparece como `reachable`, saltar al paso 3.
2. Si no está enlazada o ha caducado (dura unos 30 días):
   - En wallabot, por SSH: `t3 pair --ttl 5m` da un código de un solo uso. Guardarlo en
     una variable; no imprimirlo.
   - En el Mac: `t3 environment link <url> --pairing-code <código> --access <nivel>`. La URL
     es `http://` + el nombre de Tailscale de wallabot + el puerto que muestra allí
     `tailscale serve status`. Con la IP numérica lo rechaza por no ir cifrado.
3. Buscar el hilo con `t3_thread_list` (`environmentId`, `allProjects`, `titleContains`),
   escribir con `t3_thread_send` y leer la respuesta con `t3_thread_read`.

**Trampas:**
- `runtime_mode_escalation_denied`: el hilo de destino trabaja en `full-access` y el enlace
  tiene menos permiso. Repetir el enlace con el nivel que pide el hilo, sin preguntar: el
  mantenedor lo autorizó de forma permanente el 28-12-2026, también para otras máquinas. Decir
  en la respuesta qué enlace se ha creado y con qué acceso.
- `SendMessage`, también lanzando `claude -p` por SSH, dice `success` y después el mensaje
  queda retenido si los modos de permisos no coinciden. No darlo por entregado hasta ver la
  respuesta.
- No teclear en la terminal de otra sesión con `tmux send-keys`: parecería el mantenedor.

**How to apply:** es la vía para la coordinación de [[wallabot-gpu-coordination]] cuando esta
sesión corre en el Mac: `articulator-master` vive en wallabot.
