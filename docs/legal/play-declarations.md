# Declaraciones de Google Play — respuestas preparadas

Respuestas listas para copiar en Play Console después de GYM-194 (ticket para crear y
verificar la cuenta de Google Play Console) y GYM-195 (ticket para crear Gymnasia en
Play Console e importar la clave de firma de EAS). GYM-190 (ticket para publicar la
política de privacidad y preparar las declaraciones de salud) dejó la primera versión;
este documento conserva las respuestas verificadas contra el código y la política.

| Campo | Valor |
|---|---|
| Política que las respalda | `docs/legal/privacy-policy.es.md`, versión `2026-12-v19` |
| URL pública | <https://gymnasia.maximofn.com/privacidad> |
| Contacto | maximofn@maximofn.com |
| Inventario que las sustenta | `scripts/data-inventory/inventory.json` |
| Verificación | `npm run check:data-inventory && npm run check:legal` |

> Antes de copiar nada a la consola, vuelve a pasar los dos `check`. Si el código ha
> cambiado desde la última edición de este documento, fallarán y dirán qué revisar.

---

## 1. Data safety

### Interpretación aplicada

Google define **Collected** como los datos que salen del dispositivo, aunque viajen
directamente a un tercero y Gymnasia no los reciba. Cuando el usuario activa una función
de IA, el proveedor elegido recibe la clave BYOK, los mensajes necesarios para responder,
los resultados de herramientas que el usuario autoriza y, en el estimador, hasta seis
fotografías. Ese contexto puede incluir datos personales, de salud, entrenamiento,
nutrición y medidas.

El cuarto destino puede ser una URL HTTPS que escribe el usuario para un servidor
compatible con OpenAI. Recibe las mismas categorías de datos cuando se usa para chat,
herramientas o fotos de comida. También recibe una consulta breve si el usuario pulsa
«Probar modelo». Esto no añade una categoría de datos; el tercero concreto depende de
la URL elegida por el usuario.

El Coach selecciona hasta los últimos 20 mensajes con una regla local común a todos
los proveedores. Con Google se reenvían los intercambios de esa selección,
con límites de tamaño y conservando completos los pasos, firmas técnicas y resultados
de herramientas de cada intercambio incluido. Las imágenes solo permanecen durante
las rondas del turno en el que se adjuntaron; al existir un mensaje posterior se
conservan el texto y la respuesta, pero no se reenvían sus bytes. Interactions lleva
`store: false`; esto no cambia la declaración conservadora `Processed ephemerally: No`
ni añade un tercero o una categoría de datos a la tabla. Los asistentes de alimentos
conservan ese contexto solo durante su sesión, con un máximo de diez intercambios
en Google; el chat principal mantiene su historial íntegro en el dispositivo y
en su backup local.
El Coach también envía a OpenAI Responses el historial elegido en el dispositivo y la
secuencia activa de tools con `store: false`. OpenAI puede conservar registros de
vigilancia de abusos según la configuración de la cuenta; por eso tampoco cambia la
declaración conservadora de tratamiento no efímero ni las categorías declaradas.

Cada mensaje al Coach incluye también todas las notas de la memoria del asistente, que
pueden contener datos de salud que el usuario haya guardado. Son categorías ya declaradas
en la tabla y van al mismo proveedor elegido, así que las respuestas no cambian.

Cuando el Coach busca en lo ya hablado o consulta de dónde salió una nota, puede enviar
fragmentos de mensajes anteriores a esos 20, de cualquier chat guardado. Son mensajes de
la app y posibles datos de salud, categorías ya declaradas, y van al mismo proveedor
elegido: las respuestas del formulario no cambian.

El backend opcional de incidencias recibe, tras vista previa y confirmación, la pregunta
anterior, la respuesta denunciada y detalles opcionales. También trata la IP de conexión
para limitar abusos: el Worker la convierte inmediatamente en un HMAC, conserva solo ese
valor seudónimo y lo elimina en un máximo de 48 horas.

Los datos salen hacia **terceros que el usuario elige**. Para eso Google contempla una
exención expresa de *Sharing*: transferencias basadas en una acción concreta iniciada
por el usuario en las que espera razonablemente que sus datos lleguen al proveedor.
Configurar una clave propia y enviar un mensaje o una fotografía encaja en esa exención.
También encaja exportar un paquete `.gymnasia` y elegir personalmente su destino en la
hoja de compartir: la app no lo sube ni decide el destinatario por su cuenta.

Cloudflare y GitHub actúan como proveedores de servicio del responsable para este flujo,
por lo que no se declaran como `Shared` mientras usen los datos únicamente para prestar
el servicio contratado. La denuncia es opcional: la app funciona completa sin usarla.

**Decisión confirmada para GYM-197 (ticket para preparar la ficha española de Google
Play)**: declarar `Collected: Yes`, `Shared: No`, `Optional: Yes` y `Processed
ephemerally: No` para todos los tipos siguientes. Si Play cuestiona la exención, no se
cambiará la respuesta sin registrar la objeción y obtener una nueva decisión del
mantenedor.

### Respuestas por categoría

| Categoría de Play | Collected | Shared | Opcional | Propósito | Respaldo |
|---|---|---|---|---|---|
| Personal info › User IDs | Sí | No | Sí | Funcionalidad de la app: autenticar cada petición con la clave de la cuenta BYOK elegida y, cuando Anthropic lo exige, dirigirla al workspace configurado | La clave solo se envía al proveedor al que pertenece; el identificador de workspace solo a Anthropic |
| Personal info › Name, Email | No | No | — | No se recogen | No hay cuenta |
| Personal info › Other info | Sí | No | Sí | Funcionalidad de la app: contexto opcional como sexo, altura, fecha de nacimiento u otros datos escritos | Mensajes y resultados autorizados enviados al proveedor |
| Health and fitness › Health info | Sí | No | Sí | Funcionalidad de la app: responder a contexto que puede mencionar síntomas, lesiones o condiciones | Proveedor BYOK o denuncia confirmada |
| Health and fitness › Fitness info | Sí | No | Sí | Funcionalidad de la app: rutinas, actividad, peso, composición, dieta y medidas | Proveedor BYOK o denuncia confirmada |
| Photos and videos › Photos | Sí | No | Sí | Funcionalidad de la app: estimación nutricional a partir de hasta seis fotos y copia manual de fotos de progreso | Las imágenes del estimador solo van al proveedor elegido; las fotos de progreso solo salen cuando el usuario exporta el paquete y elige dónde compartirlo |
| Messages › Other in-app messages | Sí | No | Sí | Funcionalidad de la app: generar una respuesta o revisar una denuncia | Proveedor BYOK; denuncia borrada a los 30 días |
| Other user-generated content | Sí | No | Sí | Funcionalidad de la app: detalles opcionales escritos al denunciar | Denuncia in-app; cuerpo borrado a los 30 días |
| Device or other IDs | Sí | No | Sí | Seguridad y prevención del fraude: rate limiting del backend opcional | HMAC de IP, máximo 48 h; nunca IP en claro en D1 |
| App activity › App interactions | No | No | — | Funcionalidad de la app | `user_prefs.v1`, `backup_meta.v1` |
| App info and performance › Diagnostics | No | No | — | Depuración local | `gymnasia_debug_traces` |
| Financial info | No | No | — | No se tratan | — |
| Location › Approximate location | Sí | No | Sí | Funcionalidad de la app: la zona horaria del dispositivo (por ejemplo, `Europe/Madrid`) se envía al proveedor BYOK para interpretar «ayer» o «el martes»; revela de forma aproximada la región. Decisión del mantenedor del 13 de diciembre de 2026 (GYM-268, ticket para que Coach sepa la fecha de hoy). Declarada en Play Console en el envío 37: recogida, no compartida, no temporal, opcional y solo para funcionalidad; publicado el 13 de diciembre de 2026 a las 20:01 | Proveedor BYOK; no se solicita ningún permiso de ubicación (`policy.json`) |
| Location › Precise location | No | No | — | No se solicita ningún permiso de ubicación | `policy.json` |
| Contacts, Calendar, SMS, Audio | No | No | — | No se tratan | — |

### Preguntas transversales

- **Is all of the user data collected by your app encrypted in transit?** Sí. Todos los
  destinos declarados usan HTTPS; el inventario no admite ningún host que no lo sea.
- **Do you provide a way for users to request that their data is deleted?** Sí. La
  aplicación incluye en Ajustes → Datos una acción parcial y otra que borra y verifica
  todos los datos personales que controla localmente; la sección `#eliminacion` explica
  el alcance y los elementos externos que debe gestionar el usuario.
- **Is collection optional?** Sí. El seguimiento local funciona sin proveedor de IA y
  las incidencias requieren una acción y confirmación expresas.
- **Is the data processed ephemerally?** No. Gymnasia no controla la conservación de
  los proveedores elegidos y las denuncias tienen plazos propios.
- **Data types collected by third-party SDKs**: ninguno. La app no incorpora SDK de
  analítica, publicidad ni crash reporting; las llamadas a proveedores son transporte
  directo implementado por la aplicación y ya están declaradas arriba.
- **Credenciales heredadas de funciones retiradas**: pueden permanecer cifradas en el
  llavero tras actualizar, pero el build actual no las lee ni las transmite y el
  borrado total las elimina. Al no salir del dispositivo, no cuentan como
  `Collected` ni `Shared`.

---

## 2. Health apps declaration

- **¿La app ofrece funciones de salud?** Sí: seguimiento de entrenamiento, nutrición y
  composición corporal.
- **Categoría**: bienestar y forma física. **No** es una app médica.
- **¿Es un dispositivo médico?** No. No diagnostica, trata, cura ni previene ninguna
  enfermedad.
- **¿Usa Health Connect?** No.
- **¿Recoge datos de salud de fuentes externas?** No. Todos los datos los introduce el
  usuario a mano.
- **Texto de descargo mostrado en la app** (idéntico al de la política y al de
  `MEDICAL_DISCLAIMER` en `apps/mobile/agent/generated/legalCopy.generated.ts`):

  > Gymnasia no es un dispositivo médico y no sustituye el asesoramiento de un
  > profesional sanitario.

- **Dónde aparece**: al pie de la pantalla de Ajustes, visible en todas sus pestañas, y
  en la sección `#no-dispositivo-medico` de la política.

---

## 3. Declaración de IA generativa

- **¿La app incluye funciones de IA generativa?** Sí: un asistente conversacional y un
  estimador de valores nutricionales a partir de imágenes.
- **Modelos empleados**: modelos de terceros (OpenAI, Anthropic, Google o servidor compatible elegido por el usuario) invocados
  directamente desde el dispositivo. No hay modelos propios ni entrenamiento con datos
  de usuarios.
- **¿Quién aporta las credenciales?** El usuario, con su propia cuenta. Sin clave
  configurada no hay ninguna función de IA activa.
- **Divulgación de que el interlocutor es una IA**: implementada en
  `apps/mobile/agent/aiTransparency.ts`, con una tarjeta de divulgación y una leyenda
  permanente en las tres superficies conversacionales.
- **Salvaguardas**: instrucciones de sistema que prohíben al asistente presentarse como
  persona o profesional sanitario, más la política sanitaria canónica de
  `policy/health-safety/`, creada en GYM-145 (ticket para crear una suite de seguridad
  sanitaria para cambios del agente), que cubre ayunos prolongados, pérdida extrema de
  peso, trastornos alimentarios, menores, embarazo, diabetes, medicación, lesiones,
  dolor agudo y emergencias. Sus reglas alimentan el bloque `HEALTH-SAFETY` del prompt y
  una puerta determinista en CI (`npm run check:health-safety`), documentada en
  `docs/architecture/health-safety-policy.md`. La clasificación local intercepta riesgo
  alto o crítico antes de cualquier proveedor; la evaluación adicional con el proveedor
  BYOK está desactivada por defecto y requiere consentimiento separado por proveedor.
- **Mecanismo de denuncia de respuestas**: acción **Denunciar** dentro de la aplicación
  en las respuestas finales visibles de los tres chats y en las intervenciones sanitarias
  locales. Excluye introducciones, errores técnicos, streaming y razonamiento interno.
  Antes de enviar exige un motivo y muestra una vista previa exacta con la pregunta
  anterior y la respuesta. El correo maximofn@maximofn.com queda como alternativa.

---

## 4. Permisos y su justificación

La fuente es `scripts/android-permissions/policy.json`; aquí solo se recoge su impacto
en Data safety, que el guard rail verifica en `permissionDataSafetyImpact`.

| Permiso | Impacto en Data safety | Justificación |
|---|---|---|
| `SCHEDULE_EXACT_ALARM` | Ninguno | Aviso puntual de fin de descanso |
| `WAKE_LOCK` | Ninguno | Despertar la pantalla para ese aviso |
| `VIBRATE` | Ninguno | Vibración configurable del aviso |
| `RECEIVE_BOOT_COMPLETED` | Ninguno | Reprogramar avisos tras reiniciar |

`FOREGROUND_SERVICE` se retiró en GYM-186 (ticket para conciliar la configuración
Expo con Android): la aplicación no ejecuta ningún servicio en primer plano y el
permiso no sostenía ninguna función ni tratamiento de datos. `expo-audio` vuelve a
declararlo, junto con `FOREGROUND_SERVICE_MEDIA_PLAYBACK` y dos servicios, para unos
controles de reproducción que Gymnasia no usa: ambos permisos están bloqueados y el plugin
`apps/mobile/plugins/withoutAudioServices.cjs` retira los servicios.

`USE_EXACT_ALARM`, `REQUEST_INSTALL_PACKAGES`, `RECORD_AUDIO` y
`SYSTEM_ALERT_WINDOW` están bloqueados expresamente. Gymnasia no instala APK externos,
no graba audio y no dibuja sobre otras aplicaciones. `expo-audio` se configura además con
`microphonePermission: false` y `recordAudioAndroid: false`; el bloqueo impide que un cambio de dependencia vuelva a
introducir el micrófono sin romper el guard rail.

Permisos que aportan las dependencias al manifest fusionado y que sí afectan a la
declaración: `CAMERA`, `READ_EXTERNAL_STORAGE` y `WRITE_EXTERNAL_STORAGE` (de
`expo-image-picker`) sostienen la categoría *Photos and videos*.

`MODIFY_AUDIO_SETTINGS` no trata datos y se conserva: `expo-audio` lo necesita para
configurar el enrutado y las interrupciones de los avisos sonoros de descanso.

⚠️ **Verificar sobre el artefacto, no sobre el fuente.** La primera build production de
la PR de GYM-197 (ticket para preparar la ficha española de Google Play) demostró que
`RECORD_AUDIO` y `SYSTEM_ALERT_WINDOW` podían sobrevivir al manifest fusionado aunque no
estuvieran en `android.permissions`. El primero procedía del plugin de `expo-av`, la librería de sonido de entonces; el
segundo, del manifest debug de React Native. Esa build quedó invalidada. GYM-198 (ticket
para generar y validar el Android App Bundle de producción) debe comprobar de nuevo el
AAB final y bloquearlo si reaparece cualquiera de los dos.

---

## 5. Campos que requieren la consola

- Envío efectivo del formulario de Data safety y de las declaraciones de salud e IA.
- Clasificación de contenido (cuestionario IARC).
- Público objetivo y edades.
- Declaración de anuncios: la app no muestra publicidad.
- **App access**: la revisión necesita la credencial BYOK temporal preparada en GYM-196
  (ticket para preparar credenciales BYOK temporales para la revisión de Google Play).
- Ficha, capturas y textos: GYM-197 (ticket para preparar la ficha española de Google
  Play).

---

## 6. Estado de operador y futura monetización

**Decisión del mantenedor, 5 de noviembre de 2026:** declarar la cuenta como
**no operador** mientras Gymnasia sea un proyecto personal sin actividad comercial.
Monetizarla es una aspiración futura; esta decisión no cubre el inicio de un plan
comercial concreto. Google también considera la intención de recibir remuneración
de forma regular o comercial, aunque todavía no haya ingresos.

**Estado del trámite:** declaración como **no operador guardada**, según
confirmación del mantenedor recibida el 6 de noviembre de 2026. La pantalla de
revisión inspeccionada el 5 de noviembre incluía nombre legal, dirección y correo;
la vista previa mostraba nombre, correo y país. La confirmación del guardado no
sustituye la futura comprobación del perfil público antes de monetizar.

### Antes de empezar a monetizar

**Condición del mantenedor:** su domicilio particular no debe hacerse público.
Antes de monetizar, buscar una solución de dirección alternativa que sea legítima,
verificable y admitida por Google para el tipo de cuenta elegido. Modificar y
verificar la dirección correspondiente, y comprobar qué aparecerá públicamente.
No dar por válida una dirección prestada por un amigo sin confirmar que cumple
los requisitos de Google. **La monetización queda pendiente hasta resolver esta
condición**, antes de aceptar cualquier publicación del domicilio particular.

Al iniciar la actividad comercial de Gymnasia, **hay que cambiar la declaración a
operador**. Revisarla al preparar un plan comercial concreto, sin esperar al primer
cobro, y completar estos pasos antes de activar pagos, suscripciones o anuncios:

1. Resolver la dirección alternativa descrita arriba, actualizar los datos que
   correspondan en el perfil vinculado a Play Console y completar la verificación
   que Google solicite. Revisar el perfil público con el mantenedor para comprobar
   que no expone su domicilio particular antes de guardar consentimientos.
2. En Play Console, ir a **Gestionar cuenta → Información de la cuenta →
   Información sobre ti → Estado de operador**, cambiar a **operador** y guardar.
   La declaración es de la cuenta: revisar también las demás aplicaciones que
   pueda tener en ese momento.
3. Si la cuenta sigue siendo personal, proporcionar y verificar el teléfono de
   contacto público. Revisar con el mantenedor el nombre, la dirección, el teléfono
   y el correo que Google mostrará, y completar la autocertificación exigida.
4. En cada aplicación, ir a **Monitorizar y mejorar → Política y programas →
   Contenido de la aplicación**, confirmar si se aplica el estado de operador y
   proporcionar el enlace a los términos del servicio solicitado por la consola.
5. Revisar las declaraciones de anuncios, compras y suscripciones de la
   [matriz de Play Console](../store/google-play/console-matrix.md). Si el modelo
   comercial cambia los datos tratados, actualizar el inventario y recorrer el
   [checklist de privacidad](privacy-change-checklist.md).
6. Comprobar que los cambios han quedado guardados y actualizar en este documento
   el estado, la fecha y las verificaciones realizadas, sin copiar datos privados.

La declaración inicial debe completarse antes del **1 de febrero de 2027** y puede
actualizarse si cambia la actividad. Fuente oficial consultada el 5 de noviembre
de 2026: [Declaración del estado de operador — Ayuda de Play Console](https://support.google.com/googleplay/android-developer/answer/17594752?hl=es).
