---
type: arquitectura de sistema
title: Arquitectura local-first y fronteras del sistema
description: Mapa de la aplicación Expo local-first, sus datos en el dispositivo y las integraciones opcionales que cruzan fronteras de confianza. Describe las capas, entradas públicas y el puerto de plataforma —incluido el ciclo de vida de audio— que deben preservarse al hacer cambios transversales.
tags: [local-first, mobile, web, byok, privacy]
sources:
  - id: openwiki-source-c2d1a0c89805fc4fc01238e2
    resource: repo://apps/anthropic_proxy/cors-proxy.py
  - id: openwiki-source-ecc8cf626716f1ed125add59
    resource: repo://apps/feedback-worker/package.json
  - id: openwiki-source-00f3917787dfe248860adc3b
    resource: repo://apps/feedback-worker/src/index.ts
  - id: openwiki-source-3cfa88bf1d888145532ec324
    resource: repo://apps/feedback-worker/test/handler.test.ts
  - id: openwiki-source-08bfc20c1f23c70bb8990d47
    resource: repo://apps/feedback-worker/wrangler.jsonc
  - id: openwiki-source-0c30fc96b9e7c8b57c35473c
    resource: repo://apps/mobile/agent/agentPolicyRuntime.ts
  - id: openwiki-source-2d700f6a4bc31347c3488941
    resource: repo://apps/mobile/agent/policyDeployment.ts
  - id: openwiki-source-9cad4ef8944c5d67ea03dec8
    resource: repo://apps/mobile/agent/providerChatClient.ts
  - id: openwiki-source-0d2384426991583d96044996
    resource: repo://apps/mobile/agent/providerConfiguration.ts
  - id: openwiki-source-98e300a08b181f278443549a
    resource: repo://apps/mobile/agent/providerConfigurationPersistence.ts
  - id: openwiki-source-cc29928f3ae5e1998f27d57a
    resource: repo://apps/mobile/agent/providerTransport.ts
  - id: openwiki-source-a9edace0149f999b4868ad8d
    resource: repo://apps/mobile/agent/signedPolicyRuntime.ts
  - id: openwiki-source-a6ba9053969a3e00cd971742
    resource: repo://apps/mobile/app.config.ts
  - id: openwiki-source-3de323c9f3752d72d82de839
    resource: repo://apps/mobile/app.json
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-c0eca02912a89ea7ca68826e
    resource: repo://apps/mobile/catalogs/exerciseCatalogRuntime.test.ts
  - id: openwiki-source-997461d2f9cf061268adfc05
    resource: repo://apps/mobile/catalogs/exerciseCatalogRuntime.ts
  - id: openwiki-source-10afa4ec1c37f1f581a11096
    resource: repo://apps/mobile/catalogs/runtime.ts
  - id: openwiki-source-38c56531000e6ccc59045ff7
    resource: repo://apps/mobile/catalogs/sources.ts
  - id: openwiki-source-7a047b00a95eb325eb147887
    resource: repo://apps/mobile/environment.ts
  - id: openwiki-source-12bdb95b5f863aab1ff9964a
    resource: repo://apps/mobile/index.js
  - id: openwiki-source-e6092e57680c1313a5efe04e
    resource: repo://apps/mobile/notifications/notificationSounds.json
  - id: openwiki-source-e86fe7b76c693666bc2cb828
    resource: repo://apps/mobile/package.json
  - id: openwiki-source-318f06e80876ecd0a060af5a
    resource: repo://apps/mobile/persistence/localStoreModel.ts
  - id: openwiki-source-2c7bb274ff3842d79f3b5fb9
    resource: repo://apps/mobile/persistence/localStoreRuntime.ts
  - id: openwiki-source-27a8b5e6b4a4ada3c2dd8308
    resource: repo://apps/mobile/platform/alertSound.test.ts
  - id: openwiki-source-24f6532ac4ba8d7b256b82fb
    resource: repo://apps/mobile/platform/alertSound.ts
  - id: openwiki-source-b226d7297a08470f5e1238ca
    resource: repo://apps/mobile/platform/index.test.ts
  - id: openwiki-source-f0c30949361dd30d241675c9
    resource: repo://apps/mobile/platform/index.ts
  - id: openwiki-source-1d477406340582311e84da48
    resource: repo://apps/mobile/runtimeEnvironment.ts
  - id: openwiki-source-1d0198c38ac34ff97dd54fc0
    resource: repo://apps/mobile/trace.ts
  - id: openwiki-source-f5a826b1adfe83cfcc01ce9c
    resource: repo://apps/mobile/vercel.json
  - id: openwiki-source-a2371d6362e5db4bc834ad03
    resource: repo://CLAUDE.md
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-92ee27e969d35b12e4aae573
    resource: repo://scripts/data-inventory/check.mjs
  - id: openwiki-source-913526c7e32c0e351cbf2431
    resource: repo://scripts/data-inventory/inventory.json
  - id: openwiki-source-3a6fcd656a0c5c85a01f8e48
    resource: repo://scripts/mobile-boundaries/check.mjs
  - id: openwiki-source-ccc4d57151a4dc51ade16829
    resource: repo://scripts/mobile-boundaries/check.test.mjs
  - id: openwiki-source-6f9dc1fe6ee9c17751b010df
    resource: repo://scripts/mobile-boundaries/policy.json
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Arquitectura local-first y fronteras del sistema

Gymnasia tiene una única superficie de producto: `apps/mobile`. `index.js` registra el mismo `App` de Expo para Android, iOS y web con `react-native-web`. Entrenamientos, dieta, medidas, conversaciones y preferencias se crean y conservan en el dispositivo: no dependen de una cuenta ni de una API de producto de Gymnasia. La red puede enriquecer una función concreta, pero no confirma ni autoriza las mutaciones de esos dominios.

La excepción remota es `apps/feedback-worker`: recibe voluntariamente propuestas e informes y crea *issues* en GitHub sin exponer al cliente la credencial de escritura. Si no se configura o falla, la aplicación sigue siendo utilizable. La política firmada y los catálogos son entradas remotas verificadas o cacheables, no servicios que sincronicen datos personales. `arquitectura-agente/` es un tablero estático independiente y no forma parte del runtime de `App`.

```mermaid
flowchart TD
    Person["Persona usuaria"] --> Client["Cliente Expo local"]
    Client --> State["Estado local AsyncStorage"]
    Client --> Secrets["Credenciales SecureStore nativo"]
    Client --> Catalogs["Catálogos GitHub Raw"]
    Client --> Policy["Política firmada por canal"]
    Client --> BYOK["Proveedores BYOK"]
    BYOK --> OpenAI["OpenAI"]
    BYOK --> Anthropic["Anthropic directo"]
    BYOK --> Google["Google"]
    BYOK --> CustomAPI["API compatible con OpenAI"]
    Client -. "envío voluntario" .-> Feedback["Worker de feedback opcional"]
    Feedback --> GitHub["GitHub Issues privado"]
    Client -. "depuración web opt in" .-> Proxy["Proxy Anthropic loopback"]
    Proxy --> Anthropic
```

*Figura 1. El cliente posee el estado de producto; catálogos, política, proveedores y feedback son integraciones remotas independientes.*

## Límites y responsabilidades

| Límite | Responsabilidad | No debe convertirse en |
|---|---|---|
| `apps/mobile` | Shell Expo, dominios de entrenamiento y dieta, agente, persistencia, backup y adaptadores de red. | Cliente de una API central, identidad de Gymnasia o sincronización implícita. |
| Capas de la app | La política de fronteras clasifica `bootstrap`, `app`, `controllers`, `screens`, `platform`, `shell`, `ui`, `agent`, `training`, `diet`, `measurements`, `persistence`, `catalogs` y `shared`. Cada cruce local debe estar autorizado para la capa origen y, si el destino declara `publicEntries`, usar una de esas entradas públicas. `bootstrap` solo puede llegar a `app`; `platform` y `shell` solo a `shared`; `shared` solo puede llegar a `agent`; `controllers` no puede importar React Native ni Expo. | Lógica de plataforma dispersa en controladores, acoplar dominios en dirección no autorizada o acceder a detalles internos de otra capa. |
| Puerto de plataforma | `platform/index.ts` es la única entrada pública de la capa `platform`. Compone `AppPlatformServices`, que inyecta almacenamiento, artefactos de catálogo, secretos, criptografía, red, archivos, integraciones nativas y `alertSound`; `App.tsx` lo consume como composición del runtime. | Importar `expo-audio` o cualquier API nativa desde controladores, pantallas o dominios, o hacer que una capacidad local requiera un servidor. |
| Política del agente | Snapshot integrado en `Local`; en `Staging` y `Production`, resolución y verificación de un artefacto firmado para el canal. | Prompt remoto libre o almacén de datos del usuario. |
| Catálogos | Referencias de alimentos, productos, recetas y ejercicios publicadas como JSON, validadas y cacheadas en el cliente. | Estado personal o fuente de autoridad sobre los registros del usuario. |
| Proveedores de IA | OpenAI, Anthropic, Google o una API HTTPS compatible con OpenAI reciben una clave aportada por la persona usuaria y el contexto necesario para su petición. | Backend o cuenta compartida de Gymnasia. |
| `apps/feedback-worker` | Valida feedback e informes, permite consultar una operación y custodia la credencial para crear *issues* privados. | Autenticación, base de datos de producto o sincronización. |
| `apps/anthropic_proxy` | Pasarela local opt-in para depurar Anthropic desde web. | Infraestructura desplegada o ruta de producción. |

### Puerto de audio y configuración nativa

`alertSound` es un puerto local dentro de `AppPlatformServices`, no un servicio de notificaciones ni un destino de red. `App.tsx` lo usa para el aviso de fin de descanso en primer plano y para previsualizar el sonido elegido; captura un fallo de reproducción en una traza y continúa. Al desmontar el árbol llama a `stop()`. Las notificaciones de descanso en primer plano se silencian para evitar que el reloj reproduzca dos avisos por el mismo evento.

La implementación de `createAlertSound` mantiene como máximo un reproductor activo. Cada `play()` invalida y libera el anterior, activa y configura el audio, y comprueba una generación para no crear un reproductor si llegó otro aviso o `stop()` durante esos pasos asíncronos. Al finalizar el reproductor, al agotarse el límite de 15 segundos o al producirse un error de `play()`, retira el listener, pausa, elimina y libera el reproductor una única vez. Si no llegó a finalizar, además desactiva el audio para soltar el foco: esto evita que Android deje atenuada la música de otra aplicación tras un aviso fallido o colgado.

El adaptador Expo configura reproducción sin grabación, en modo silencioso y sin reproducción en segundo plano; en iOS mezcla con otras fuentes y en Android las atenúa. Esta capacidad depende de `expo-audio` y su configuración de build: `app.json` deshabilita el permiso de micrófono, la grabación Android y las opciones de reproducción y grabación en segundo plano del plugin, y bloquea los permisos Android de servicios de primer plano. La configuración iOS declara además `audio` en `UIBackgroundModes`, aunque el puerto configura `shouldPlayInBackground: false`. `app.config.ts` vuelve a declarar `expo-notifications` con los WAV de `notifications/notificationSounds.json`, de modo que cambiar un sonido o estos plugins requiere validar el prebuild y permisos Android, además del comportamiento del puerto. Nada de ello altera que el temporizador, sus preferencias y el estado de entrenamiento sean locales.

La prueba de contrato de `platform/index.ts` enumera los 15 puertos que deben seguir siendo inyectables. Las pruebas de `alertSound` cubren orden de preparación, sustitución de avisos concurrentes, parada durante preparación, liberación idempotente por fin, timeout o excepción, y recuperación tras un error de configuración. Al añadir una API nativa, expóngala desde esta fachada, mantenga la política de imports y pruebe tanto la limpieza de recursos como el efecto en la configuración nativa.

No se deben inferir base de datos, cuentas centralizadas o API de producto a partir de documentos históricos. Un cambio que haga que guardar actividad, dieta o conversaciones requiera una respuesta de red rompe este límite y exige diseñar explícitamente identidad, sincronización, conflictos, recuperación y borrado.

## Arranque, variantes y persistencia

`app.config.ts` exige `APP_ENV` y compila `development`, `staging` o `production`. La variante fija nombre, identificador de aplicación, canal de política y *namespace* de almacenamiento. Development usa el canal `Local` y, salvo que se pida `DEV_PROVIDER_MODE=byok`, proveedores falsos deterministas; Staging y Production usan BYOK. El runtime vuelve a validar que la configuración pública no mezcle versión, entorno, canal, *namespace* y modo de proveedor, y rechaza metadatos de política sin candidato o hash SHA-256 válido.

Las claves de `AsyncStorage` y de SecureStore se derivan de la variante. Development y Staging se prefijan para no mezclar instalaciones; producción conserva las claves de producción y excluye los prefijos no productivos. Una migración de claves, backup o borrado debe respetar el ámbito activo, no enumerar ni borrar indiscriminadamente el almacenamiento del dispositivo.

`LocalStore` reúne plantillas, historial de entrenamiento, dieta, medidas, hilos y mensajes, además de selección de proveedor. El repositorio de recuperación mantiene la copia principal, un último snapshot válido y una cuarentena. Durante la hidratación puede normalizar datos reparables, pero detiene la carga para recuperar o tratar datos corruptos; una cola serializa los commits para no competir entre sí. El borrado local debe eliminar y verificar las familias administradas, incluidas las copias de recuperación y las sesiones dependientes.

El estado general se serializa en `AsyncStorage`. Las claves API no deben ir en esa serialización: en nativo, la configuración de proveedores usa `expo-secure-store` cuando está disponible y deja en AsyncStorage un espejo saneado sin `api_key`; si el almacén seguro falla, la app lo informa sin descartar el estado principal. En web la configuración de proveedor se guarda con el almacenamiento local disponible en el navegador; no tiene la garantía de un secreto de servidor ni la protección equivalente a SecureStore nativo.

Las trazas de depuración son otro dato local sensible: `trace.ts` usa una clave de `AsyncStorage` derivada de la variante, conserva las últimas 1.000 entradas y las escribe también en consola. El flujo de borrado total ejecuta `clearTraces` y comprueba tanto que la clave no exista como que el búfer cargado esté vacío. Al añadir instrumentación, no incluya prompts, argumentos, resultados ni otros valores personales en `data`.

Una exportación `.gymnasia` es una copia local iniciada por la persona usuaria. Incluye los datos locales y fotos de progreso normalizadas, excluye claves API y las cachés remotas, y las exportaciones nuevas se cifran y autentican con una contraseña que la app no conserva. El importador todavía acepta, con aviso, los formatos antiguos JSON v1 y ZIP v2. Conversaciones y otros datos incluidos siguen siendo sensibles: importar, exportar o añadir una categoría de datos debe mantener la exclusión de credenciales y el borrado verificable.

## Web y herramientas de desarrollo

La web se exporta estáticamente con `expo export --platform web` a `dist`. El despliegue de `apps/mobile/vercel.json` prepara antes el snapshot de política de Production. La exportación no convierte el producto en un backend: mantiene los datos en el navegador y algunas capacidades nativas —notificaciones, audio o almacén seguro— son degradadas o no equivalentes.

El espejo `/dev-store` solo se habilita en el preview web de Development con `EXPO_PUBLIC_DEV_STORE_MIRROR=1`; `web:mirror` es el comando explícito para ello. Sanea los campos sensibles y no escribe claves BYOK. Es una comodidad local, no un mecanismo de persistencia publicado ni parte del despliegue estático.

## Catálogos: referencias remotas recuperables

Los catálogos de alimentos, productos comerciales y recetas se obtienen desde sus `all.json` en GitHub Raw. Cada definición aporta URL, procedencia, clave de caché y parser. Antes de aceptar una descarga se comprueba el esquema; el sobre persistido incluye versión de esquema, fuente, fecha, ETag, procedencia y hash SHA-256 del contenido validado. Alimentos incluye además una línea base integrada para que una instalación nueva pueda consultar sin red.

El catálogo de ejercicios usa un protocolo distinto: descarga `manifest.json` de `ejercicios/catalog-v1`, valida estrictamente versión de esquema, versión de catálogo, procedencia, paginación y descriptores de páginas y *shards*. Cada descriptor declara un hash SHA-256; la app verifica ese hash al leer de caché o descargar un artefacto. Solo activa un manifiesto remoto después de cargar y validar su primera página. El manifiesto apunta a páginas de fichas, *shards* de búsqueda y un directorio por ID, por lo que buscar, abrir una ficha y resolver IDs no exigen bajar el agregado completo.

La caché de ejercicios conserva un manifiesto activo y, cuando es durable, el anterior. La activación no reemplaza metadatos persistentes si la primera página de la versión nueva no está almacenada y verificada. Al inicializar puede recuperar el activo o el anterior si su primera página sigue siendo válida; al fallar una actualización remota conserva el snapshot disponible y expone `remote_failed`. Los catálogos agregados siguen el mismo principio de no borrar el snapshot anterior ante HTTP inválido, JSON malformado, esquema inválido o fallo de red. Los alimentos personales son otro origen, `local://device`, y no se envían ni se sustituyen por GitHub Raw.

## Publicación de contenido: artefactos, no un servicio de producto

Los directorios de contenido versionado (`alimentos/`, `productos_comerciales/`, `recetas/` y `ejercicios/`) son la fuente que la automatización transforma en artefactos de lectura; no son una API de cuentas ni un almacén de datos de la persona usuaria. Para alimentos, productos y recetas, `all.json` e `index.json` son derivados y no se editan manualmente. `sync:catalogs` valida y regenera los agregados, mientras `check:catalogs`, `test:catalogs` y `test:catalogs:e2e` cubren contratos, integridad y el consumo remoto con caché offline. El generador también copia el agregado de alimentos al baseline integrado que permite el primer uso sin red.

Los ejercicios se publican como `ejercicios/catalog-v1/`: el generador produce un manifiesto, páginas de fichas, *shards* de búsqueda e índices por ID. Rechaza antes de publicar esquemas o referencias inválidas, IDs duplicados, diferencias de mayúsculas, imágenes huérfanas, archivos dañados e imágenes que no sean WebP reales. Por tanto, un cambio de esquema o de pipeline debe actualizar de forma coordinada el generador, los validadores y el lector móvil, y demostrar que un snapshot ya instalado sigue siendo utilizable sin red; no basta con modificar un JSON servido por GitHub.

La política sigue una cadena de publicación diferente: `policy/health-safety/` genera el bloque sanitario y sus fixtures, y `scripts/policy-promotion/` prepara artefactos públicos firmados para los canales. GitHub distribuye esos artefactos, pero la verificación Ed25519 y las raíces públicas están en la app; las claves privadas no pertenecen al bundle ni al repositorio de política público. En consecuencia, publicar no equivale a ejecutar contenido remoto de confianza: el runtime solo puede activar lo que cumple su contrato criptográfico y de canal.

## Política y llamadas de IA

El agente obtiene un *lease* de política al iniciar una conversación o un turno. En `Local` usa el snapshot integrado. En los canales remotos, el runtime resuelve una activación, descarga el bundle y su firma, y comprueba hash, firma Ed25519, entorno, canal y contrato de herramientas contra raíces públicas integradas. Puede recurrir a caché o snapshot integrado según el resultado de verificación, pero no debe aceptar contenido remoto no autenticado.

El *lease* congela prompt, política sanitaria combinada, procedencia y contexto de activación para ese uso. Los flujos de conversación, asistente de alimentos personales y estimación nutricional usan esa selección para clasificar la entrada y para adjuntar `policy_context` a respuestas, incluso cuando el guardrail bloquea la llamada al proveedor. Modificar la entrega de política exige preservar los contratos sanitarios y de herramientas.

En modo BYOK, OpenAI, Anthropic y Google se consumen desde el cliente con la clave aportada por la persona usuaria. También puede configurarse un cuarto proveedor con una URL base HTTPS y contrato OpenAI Chat Completions; si no ofrece `/models`, el modelo se introduce manualmente. La app rechaza redirecciones de ese servidor. En web, la llamada directa a Anthropic declara `anthropic-dangerous-direct-browser-access`; por tanto la clave y el contenido de la solicitud quedan dentro de la frontera del navegador y se transmiten al proveedor. BYOK no transforma una clave de navegador en un secreto de servidor ni crea identidad de Gymnasia.

`EXPO_PUBLIC_API_BASE_URL` está vacío por defecto. Solo una configuración explícita en web redirige Anthropic al proxy local. El proxy escucha en loopback, rechaza clientes demostrablemente remotos y falla al arrancar si se solicita un host no local; no debe desplegarse. Sus rutas de salud, verificación, modelos y mensajes sirven para depurarlo, no son una dependencia de la aplicación publicada.

## Feedback: integración remota opcional

La URL de feedback queda vacía por defecto en Development y se configura con el endpoint HTTPS del Worker para Staging y Production; un override solo sirve para desarrollo. El resolver rechaza URLs inválidas, credenciales embebidas, query o fragmento, y solo permite HTTP loopback en desarrollo. Si falta o falla la validación, devuelve `unavailable` sin impedir el arranque.

El Worker expone `GET /health`, `POST /feedback/issues` y `GET /feedback/issues/status`. Puede apagarse con `FEEDBACK_ENABLED=false`, aplica CORS a orígenes configurados, valida el payload y limita la creación por identificador de IP pseudonimizado mediante HMAC. Reserva una clave de idempotencia antes de crear la issue: un reintento ya completado devuelve la misma issue y una reserva en curso solicita reintento, evitando duplicados. Un fallo de GitHub libera la reserva y devuelve un error sin filtrar el estado del upstream. El token y el repositorio de GitHub viven exclusivamente en el entorno del Worker.

La tarea programada redacta denuncias `report` que superan 30 días y poda contadores de límite de tasa. D1 conserva solo lo necesario para idempotencia, límites y ese ciclo de retención. No amplíe este Worker hacia perfiles, sesiones, telemetría de producto o copias de los dominios locales sin una excepción de arquitectura explícita y sus controles de privacidad.

## Invariantes para cambios seguros

1. **El dispositivo es la autoridad del producto.** Las funciones principales deben operar sin red y recuperar estado localmente.
2. **Las variantes aíslan estado y comportamiento.** Toda clave persistente o segura nueva debe usar el ámbito de `runtimeEnvironment`.
3. **Lo remoto se valida antes de usarse.** Mantenga esquema, hash, firma, procedencia y fallback al cambiar catálogos o política.
4. **Los secretos y la observabilidad tienen fronteras distintas del estado.** No serialice claves BYOK en `LocalStore`, backups, trazas ni el espejo de desarrollo; no introduzca contenido personal en trazas y comunique la menor garantía de web.
5. **El contexto de IA sale del cliente.** Documente y minimice qué se transmite a cada proveedor; no presente BYOK como confidencialidad de servidor.
6. **Feedback sigue siendo opcional e idempotente.** Mantenga custodia del token, validación, límites, consulta de operación, deduplicación y retención.

## Validación enfocada

No hay un único comando que demuestre todos los límites de esta página. Use una base proporcional al cambio y añada la validación del dominio que realmente atraviesa:

```bash
npm --workspace apps/mobile exec tsc --noEmit
npm test
npm run check:mobile-boundaries
```

`npm test` encadena la suite determinista móvil, las pruebas del *dev store*, las de fronteras móviles y las evaluaciones de memoria; no sustituye las comprobaciones focalizadas de la superficie modificada.

El último comando recorre los archivos `.ts`, `.tsx`, `.js` y `.mjs` de `apps/mobile` que no estén excluidos por la política —por ejemplo, tests, `dist/`, `assets/`, `public/` y `scripts/`—. Con el AST de TypeScript extrae imports, reexports, `import()` dinámicos y `require()` con especificador literal; falla ante módulos sin capa, imports locales no resolubles, dependencias entre capas no permitidas, cruces que no usan una entrada pública declarada, excepciones heredadas que ya no se usan o ciclos locales. Las restricciones externas son igualmente explícitas: por ejemplo, `controllers` no puede importar React Native ni Expo y `platform` no puede importar React. Es la comprobación que protege la separación entre shell, controladores, plataforma y dominios; no sustituye una prueba de comportamiento.

Las pruebas de `scripts/mobile-boundaries/check.test.mjs` construyen árboles temporales para comprobar que se aceptan entradas públicas y `import()` dinámicos, y que se rechazan un acceso privado entre capas, una API externa prohibida y un ciclo. Al extender la política, añada una prueba de ese tipo para que una modificación del analizador no relaje inadvertidamente la frontera.

Después seleccione el control según el límite modificado, sin convertir esta página en un inventario de scripts: política y seguridad sanitaria requieren sus checks de artefactos y reglas; catálogos, privacidad/persistencia, permisos o configuración nativa, proxy y release tienen controles propios. Ante un cambio que añada una clave, un destino de red o un permiso, ejecute `npm run check:data-inventory`: contrasta el código móvil con `scripts/data-inventory/inventory.json` y falla si el inventario publicable ya no describe esos tres tipos de superficie. La [guía de inicio](../quickstart.md) enlaza cada superficie con su validación mínima y las páginas de [runtime del agente](../agent/runtime.md), [repositorios de contenido](../content/repositories.md), [shell móvil](../mobile/application-shell.md) y [build, release y pruebas](../operations/build-release-and-testing.md) especifican qué prueba focalizada corresponde.

Para una modificación del Worker, ejecute `npm --workspace apps/feedback-worker run test`. La suite construye un entorno con D1 falso, token, sal y repositorio de prueba, y sustituye `fetch`; por ello verifica el contrato y los fallos del Worker sin usar la credencial ni la red reales. Para una ruta web, añada `npm --workspace apps/mobile run build:web`; la exportación no acredita por sí misma capacidades nativas.
