---
name: wallabot-gpu-coordination
description: Antes de compilar Android, coordinar wallabot con las sesiones WEL (tiene preferencia) y articulator (se le pide que pare y luego que siga)
metadata:
  type: feedback
---

Las sesiones de Claude `WEL`, que corre en el Mac del mantenedor, y `articulator`, que
desde el 28-12-2026 corre en wallabot (hilo `articulator-master` de su T3 Code), usan los
modelos de IA de wallabot. Cada modelo cargado activa el bloqueo
`/run/wallabot-maintenance.block`, y con él la compilación de Android no empieza o
se corta a medias.

Orden de preferencia: **`WEL` > compilación de Android > `articulator`**.

1. **Si `WEL` está trabajando, se espera.** No se le pide que pare. Se comprueba
   cada hora si ha terminado.
2. **Si `WEL` no está trabajando**, se envía a `articulator` el mensaje
   `PAUSA WALLABOT`, con el motivo y la duración prevista, y se espera a que
   conteste `Wallabot libre`. Sin esa respuesta no se compila.
3. Se comprueba que no existe el bloqueo y que las GPU están libres, y se lanza la
   compilación. De principio a fin son unos 35-45 minutos; wallabot se usa
   21-26, solo en `compile-android`.
4. En cuanto `compile-android` termina, **bien o mal**, se envía a `articulator`
   `WALLABOT LIBRE` para que continúe.

Son los mismos mensajes que ya usan `WEL` y `articulator` entre ellas. A
`articulator-master` se le escribe con la skill global `t3-entre-entornos`, no con
`SendMessage`: desde el Mac no aparece en `ListAgents`. En el Mac puede seguir abierta una
sesión antigua, `articulator master` (con espacio), que ya no coordina nada: no escribirle.
A `WEL` se la busca en el Mac con `ListAgents`.

**Why:** lo decidió el mantenedor el 16-12-2026, después de perder las compilaciones
de la 1.79.0 y la 1.80.1. Esperar a un hueco de 5 minutos sin bloqueo no basta:
`articulator` usa los modelos a ráfagas y una locución corta la compilación.

**How to apply:**
- `idle` en `ListAgents` no significa que `WEL` haya terminado: queda inactiva entre
  los pasos de un episodio. Hay que leer sus últimos turnos. Ante la duda, sigue
  trabajando.
- Un bloqueo con las GPU vacías puede ser una marca huérfana de un modelo que se
  cortó. Solo la quita el mantenedor, con `sudo`; nunca el asistente.
- Con el job aprobado y en cola, la compilación arranca sola en el primer hueco libre.
  Si hay que devolver wallabot sin haber compilado, avisar a `articulator` de que puede
  aparecer una máquina virtual (`qemu`, usuario `gymnasia`) y de que entonces no cargue
  nada. Pasó el 17-12-2026 con la 1.81.0.
- Si la compilación no arranca y no hay bloqueo, mirar `systemctl --failed`: un servicio
  fallido, aunque sea ajeno, la impide. Detalle en `CLAUDE.md`, «Una build parada no está
  en la cola de Expo».
- No pedir a otra sesión que haga algo que aquí está bloqueado o denegado.
- Esto no autoriza a fusionar, reintentar ni sustituir una versión: ver
  [[no-push-to-main-without-permission]] y [[approve-production-builds]].
