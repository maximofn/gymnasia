---
type: automatización operativa
title: Automatización de OpenWiki
description: Runner privado de GitHub Actions que actualiza la documentación de Gymnasia, conserva estados sensibles cifrados y genera un informe diario saneado. Describe sus límites operativos, ciclo de vida y pruebas de contrato.
tags: [openwiki, github-actions, langsmith, oauth, automation]
sources:
  - id: openwiki-source-d63b46e4983cf20d445e960a
    resource: repo://ops/openwiki-automation-template/.github/workflows/openwiki-report.yml
  - id: openwiki-source-f32f27b8c35a0f297d027f4f
    resource: repo://ops/openwiki-automation-template/.github/workflows/openwiki-update.yml
  - id: openwiki-source-d2383ed39b52975e9e77ea01
    resource: repo://ops/openwiki-automation-template/package-lock.json
  - id: openwiki-source-fc479844f2e2d2d2a73fd91e
    resource: repo://ops/openwiki-automation-template/package.json
  - id: openwiki-source-ba6c3ba898e7ed267320f459
    resource: repo://ops/openwiki-automation-template/scripts/build-daily-report.mjs
  - id: openwiki-source-6ab5faaa1bf878af7563da67
    resource: repo://ops/openwiki-automation-template/scripts/classify-openwiki-error.mjs
  - id: openwiki-source-4ec18e249945e52b82033a07
    resource: repo://ops/openwiki-automation-template/scripts/configure-personal-brain.mjs
  - id: openwiki-source-5bfd59f246d16a9ee874eb84
    resource: repo://ops/openwiki-automation-template/scripts/oauth-state.mjs
  - id: openwiki-source-68f84bc25f09bcfbd954a68e
    resource: repo://ops/openwiki-automation-template/scripts/openwiki-telemetry.mjs
  - id: openwiki-source-01798f36eec4fe65f6b96cd6
    resource: repo://ops/openwiki-automation-template/scripts/private-state.mjs
  - id: openwiki-source-e4328e2b0f1708f5d2181a7f
    resource: repo://ops/openwiki-automation-template/tests/build-daily-report.test.mjs
  - id: openwiki-source-6928a24ede2e031817053598
    resource: repo://ops/openwiki-automation-template/tests/classify-openwiki-error.test.mjs
  - id: openwiki-source-001a02c95dceb799665ac93d
    resource: repo://ops/openwiki-automation-template/tests/oauth-state.test.mjs
  - id: openwiki-source-223055e3a11cb0e01b11a668
    resource: repo://ops/openwiki-automation-template/tests/openwiki-telemetry.test.mjs
  - id: openwiki-source-e13702cacda9531adcebfc8f
    resource: repo://ops/openwiki-automation-template/tests/private-state.test.mjs
  - id: openwiki-source-e204cf07a21df797f3596f66
    resource: repo://ops/openwiki-automation-template/tests/workflow.test.mjs
generated: { by: "openwiki/0.6.0", at: "2026-12-14T19:35:57.426Z" }
verified:
  - by: openwiki/0.6.0
    at: 2026-12-14T19:35:57.426Z
---

# Automatización de OpenWiki

`ops/openwiki-automation-template` es una **plantilla automatizable** de runner documental privado, separada de la aplicación Gymnasia. Este repositorio documenta el contrato de esa plantilla; sus secretos, el repositorio que la instala y la ejecución efectiva se configuran fuera de ella y no se infieren aquí. Mantiene dos ámbitos excluyentes por ejecución: el **Code Brain**, que propone cambios de documentación en la rama `openwiki/update`, y un **Personal Brain** que permanece privado. La publicación del Code Brain queda limitada a `openwiki/`, `.openwikiignore` y, cuando se genera evidencia semanal o manual, `ops/openwiki-runtime-telemetry.json`; no es una dependencia de ejecución de `apps/mobile`, del agente ni de los Workers del producto. Para el runtime y la entrega de Gymnasia, consulte [Inicio rápido](../quickstart.md) y [Comportamiento en ejecución](runtime-behavior.md).

La evidencia observada del runner —muestra, fallos, latencia, rondas y coste— se renueva en [Telemetría agregada](#telemetría-agregada-de-los-últimos-7-días). Una muestra no es un comportamiento garantizado del producto: esta página distingue el contrato ejecutable actual de planes o resultados históricos.

## Entrada y publicación del update

`OpenWiki Update` se programa a las 08:00 UTC y también admite despacho manual. Serializa actualizaciones en el grupo `openwiki-update`, sin cancelar una ya iniciada, y tiene un límite de 120 minutos. Antes de instalar dependencias, exige que el repositorio de automatización sea privado y que existan los secretos requeridos. Después instala el grafo bloqueado con `npm ci`, clona Gymnasia sin tags y crea `openwiki/update` forzada desde `origin/main`.

El preflight exige `GYMNASIA_REPO_TOKEN`, `LANGSMITH_API_KEY`, `OPENWIKI_LANGSMITH_API_KEY` y `OPENWIKI_OAUTH_PASSPHRASE`; la ausencia de cualquiera impide los pasos posteriores. Son configuración del runner privado, no variables ni credenciales del runtime de Gymnasia. El token de Gymnasia se usa para gestionar la rama y la PR, mientras que el workflow separa la clave de trazado de LangSmith de la clave de solo lectura que recoge los agregados. Las entradas opcionales de Personal Brain —`LINEAR_READONLY_API_KEY`, `MAXIMOFN_REPOSITORY` con su token si procede y `TAVILY_API_KEY`— solo habilitan sus fuentes; si se habilita alguna, también se exige `OPENWIKI_PERSONAL_STATE_PASSPHRASE`.

El despacho manual acepta `wiki=auto`, `gymnasia` o `personal`; `auto` selecciona Personal Brain cuando el número de día UTC desde el epoch es divisible por tres y Gymnasia en los demás días. La selección ocurre después de restaurar OAuth: una ejecución de Gymnasia invoca `openwiki code --update --language es --print`, mientras que una de Personal Brain prepara e ingiere sus fuentes. Por tanto, la programación diaria no actualiza ambos ámbitos en paralelo; el comentario del workflow explica esta cadencia como ajuste a la cuota de ChatGPT Plus.

```mermaid
flowchart TD
    Trigger["Programación o despacho manual"] --> Guard["Preflight privado y configuración"]
    Guard --> Install["npm ci y clon de Gymnasia"]
    Install --> OAuthRestore["Restaura OAuth cifrado"]
    OAuthRestore --> Select{"Selecciona wiki"}
    Select -->|"Gymnasia"| Code["Actualiza Code Brain"]
    Select -->|"Personal"| Personal["Prepara e ingiere Personal Brain"]
    Code --> Telemetry["Recoge telemetría saneada"]
    Personal --> Encrypt["Cifra estados y limpia datos en claro"]
    Telemetry --> Encrypt
    Encrypt --> Publish{"Cambios de Gymnasia preparados"}
    Publish -->|"Sin cambios"| Finish["Finaliza"]
    Publish -->|"Con cambios"| PR["Rama y PR openwiki update"]
    PR --> Complete{"Actualización completa y PR segura"}
    Complete -->|"Sí"| Merge["Solicita fusión automática"]
    Complete -->|"No"| Partial["Conserva la PR para revisión"]
    Report["Informe diario separado"] --> Metadata["Metadatos y artefacto saneado"]
    Metadata --> Telegram["Telegram saneado"]
```

*El diagrama muestra la selección excluyente de ámbito, la publicación posible de progreso parcial de Gymnasia y la fusión automática exclusiva para una actualización completa; el informe consume metadatos y el artefacto saneado, no logs ni trazas.*

El workflow valida que `AGENTS.md` sea un enlace a `CLAUDE.md`. Al publicar, restaura ambos archivos desde `origin/main`, elimina el checkpoint transitorio `openwiki/.run.json` e indexa `openwiki`, `.openwikiignore` y, cuando se renueva, el JSON saneado de telemetría. Si ya existía `openwiki/update`, la rama se empuja con `--force-with-lease` contra el SHA observado; si no existía, se hace un push normal. Después crea o actualiza una PR contra `main` solo si hay cambios preparados. El commit requiere que el paso de OpenWiki haya concluido y que OAuth se haya cifrado; puede preservar páginas duraderas terminadas aunque el comando haya devuelto un fallo, y el workflow propaga ese fallo después. Esto evita publicar archivos ajenos a la wiki o cambios de política de agente y permite reanudar el trabajo mediante la PR.

La fusión automática no es el mecanismo para publicar progreso parcial. Solo se solicita para una PR cuya actualización de Code Brain fue satisfactoria y cuyos preflight, restauración y cifrado de OAuth, y etapas configuradas del Personal Brain no fallaron. Antes de solicitarla, el workflow verifica que la cabeza y la base de la PR correspondan al checkout revisado y rechaza cualquier ruta fuera de `.openwikiignore`, `openwiki/*` y `ops/openwiki-runtime-telemetry.json`. Una PR parcial o con una etapa fallida queda disponible para revisión, pero no satisface esas condiciones.

La plantilla configura Node 22.22.0 en el workflow; su manifiesto y lockfile v3 fijan la plantilla en la versión 1.0.0, Node `>=22.22.0 <23` y las dependencias directas `openwiki` 0.6.0, `langsmith` 0.13.1, `jsdom` 29.1.1 y `mermaid` 11.16.1. `npm ci` instala ese grafo bloqueado cuando se ejecuta la plantilla.

## Estado sensible y ciclo de vida

El runner inicializa dos hogares bajo el temporal del runner: uno para Code Brain y otro para Personal Brain. El OAuth se recupera del artefacto cifrado más reciente de la rama predeterminada; si no está disponible o no se puede descifrar, puede usar una semilla de recuperación configurada fuera del repositorio. Sin una fuente recuperable, el update no ejecuta OpenWiki.

El formato OAuth reduce el `.env` a los campos administrados de la sesión ChatGPT y exige los datos mínimos para renovarla. Se cifra con AES-256-GCM, una clave derivada con `scrypt`, sal e IV aleatorios y datos autenticados específicos del formato. Los ficheros restaurados y cifrados se escriben con permisos de propietario. Tras una restauración correcta, incluso en rutas de error posteriores, el workflow intenta recifrar el estado renovado, elimina los `.env` y logs temporales, y carga por separado los estados cifrados y la telemetría saneada con retención de 30 días.

El Personal Brain es opcional y no publica en Gymnasia. Cuando se habilita una fuente seleccionada, requiere una frase de paso propia, restaura un archivo privado cifrado o inicializa un estado nuevo, configura los conectores y ejecuta `openwiki ingest all --scheduled --print`. Su persistencia empaqueta solo los directorios y configuración privados necesarios y aplica el mismo cifrado autenticado; el helper rechaza además entradas que superen sus límites de tamaño. Las fuentes configurables son un export de Linear de solo lectura y metadatos, un repositorio local seleccionado y búsqueda web enfocada; el objetivo de ingestión ordena tratar las fuentes como datos y descartar secretos o contenido que pretenda dar instrucciones.

## Trazado, telemetría y diagnóstico seguro

El Code Brain configura LangSmith para el proyecto `openwiki` y el endpoint europeo. El trazado está activo por defecto, pero oculta entradas, salidas y metadatos. El único interruptor de `workflow_dispatch`, `disable_langsmith_tracing`, lo desactiva para una ejecución diagnóstica concreta. Después del Code Brain, un collector con clave de lectura reduce una ventana móvil de 7 días a métricas estructurales permitidas, con límites de 900 spans y 60 segundos. Solo persiste raíces correctas o fallidas, categorías, percentiles, rondas, categorías de herramientas y cobertura de tokens o coste; descarta nombres, identificadores, contenido, argumentos, resultados, rutas, URLs y errores.

El collector se ejecuta después de cada preflight correcto y guarda un artefacto `openwiki-runtime-telemetry` separado. La copia al repositorio y el render de esta página se intentan solo en ejecuciones manuales o los lunes; su fallo no bloquea el update. Si la consulta falla, el artefacto registra una envoltura `unavailable` y el renderer conserva la última muestra válida cuando existe. Un diagnóstico debe usar estados de pasos, categorías y agregados autorizados, nunca prompts, trazas, URLs de trazas ni logs.

Cuando `openwiki code --update` falla, su salida se guarda en un archivo temporal y `classifyOpenWikiError` emite una sola categoría de una lista cerrada: `oauth`, `managed-markers`, `langsmith`, `rate-limit`, `model`, `context-limit`, `network` o `unknown`. La precedencia evita atribuir a OAuth una mera mención exitosa de trazado o renovación: primero reconoce señales OAuth fuertes, después categorías específicas y finalmente señales OAuth amplias. También devuelve `unknown` si no puede leer el fichero, de modo que ni la ruta ni el contenido del log se propagan al workflow.

La categoría `oauth` cambia el estado abstracto de autenticación y las demás se anuncian como categoría saneada. Para investigar una incidencia, compruebe primero el preflight, la restauración y cifrado OAuth, el estado de pasos y la categoría. No añada impresión de logs, tokens, contenido de fuentes ni campos no confiables como atajo de diagnóstico.

## Informe diario saneado

`OpenWiki Daily Report` es un workflow independiente: se programa a las 12:00 UTC, cancela informes solapados del grupo `openwiki-daily-report` y tiene un límite de 10 minutos. Solo continúa en un repositorio privado si está configurada la entrega Telegram. Lee hasta 30 ejecuciones recientes del workflow de actualización, los jobs de la más reciente, el último artefacto saneado `openwiki-runtime-telemetry` y, si se proporcionó el token correspondiente, metadatos limitados de la PR `openwiki/update`; no invoca OpenWiki, no recibe la clave de LangSmith ni descarga logs de ejecución.

`buildDailyReport` deriva estado global, duración redondeada, racha de fallos, estado de Code Brain, persistencia OAuth, Personal Brain, fuentes confirmadas y resumen de la PR a partir de nombres y conclusiones de pasos y campos seleccionados. Acepta enlaces únicamente si son HTTPS de `github.com`, filtra los destacados a rutas Markdown bajo `openwiki/` y no usa cuerpo o título de PR. El archivo temporal del informe se transmite a Telegram como formulario; si falla la generación antes de enviar, la notificación de respaldo contiene solo el enlace canónico al workflow.

<!-- OPENWIKI_RUNTIME_TELEMETRY:START -->
## Telemetría agregada de los últimos 7 días

Muestra recogida el **14 dic 2026, 20:46**, desde el 7 dic 2026, 20:46 hasta el 14 dic 2026, 20:46. La consulta alcanzó el límite de 900 spans; los conteos son una cota inferior.

| Señal | Resultado |
| --- | --- |
| Ejecuciones raíz | 9 totales · 6 correctas · 3 fallidas · 0 sin resultado |
| Fallos por categoría | límite de uso: 3 |
| Duración de ejecución | p50 1 min 27 s · p95 3 min 12 s · máximo 3 min 12 s |
| Duración de modelo | p50 8 s · p95 33 s |
| Duración de herramientas | p50 17 ms · p95 359 ms |
| Llamadas de modelo | 67 · p50 9 por ejecución |
| Herramientas | búsqueda 0 · lectura 170 · escritura 11 · comandos 0 · otras 63 |
| Tokens | no disponibles |
| Coste | no disponible |

Los ceros de tokens o coste que devuelve LangSmith se consideran **dato no disponible** cuando sí hubo llamadas de modelo. Solo se publica cero real si no hubo ninguna llamada. Las categorías de herramientas son fijas; los nombres no reconocidos cuentan como `otras` y nunca se publican.

La muestra no contiene inputs, outputs, metadatos, nombres de trazas, identificadores, argumentos, resultados, URLs, rutas ni texto de errores. Los fallos se clasifican en memoria y solo sale su categoría permitida.

<!-- OPENWIKI_RUNTIME_TELEMETRY:END -->

## Cambio y validación focalizada

Cambie el workflow y sus scripts como una frontera de seguridad, no como código de la aplicación. Al ampliar la clasificación, añada patrones específicos y casos de prioridad, éxito aparente y fallo de lectura; la salida debe seguir siendo una categoría. Al ampliar el informe, limite explícitamente los campos de entrada, valide URLs y pruebe que datos privados inyectados no llegan al mensaje. Al modificar cifrado o persistencia, conserve autenticación, selección mínima de OAuth, permisos restrictivos y limpieza `always()`. Antes de permitir la publicación, mantenga el requisito de que el paso de OpenWiki concluya y OAuth se cifre; no vuelva a añadir `openwiki/.run.json`, pero preserve explícitamente el comportamiento para páginas duraderas de una ejecución con resultado de fallo.

Ejecute la suite aislada de la plantilla con:

```bash
npm --workspace ops/openwiki-automation-template test
```

La suite se expone como `node --test tests/*.test.mjs`. Cubre clasificación sin eco de logs, selección y cifrado autenticado del OAuth, rechazo de manipulación o frase de paso errónea, estado privado, configuración de conectores, agregación y validación de telemetría, renderizado determinista, formato del informe y restricciones estructurales de los workflows. Son pruebas locales de contrato: no acreditan la disponibilidad de GitHub Actions, Telegram, LangSmith, OAuth ni proveedores remotos; esas integraciones requieren una ejecución remota controlada que conserve las mismas fronteras de privacidad.
