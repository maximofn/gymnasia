---
type: referencia de servicio
title: Tablero de arquitectura y sincronización con Linear
description: Documenta el tablero estático versionado que refleja Linear, su consulta auxiliar a GitHub y la conciliación y publicación revisables. Distingue el espejo editorial y los planes históricos de los contratos y el runtime ejecutable actuales.
tags: [linear, static-site, planning, github-actions]
sources:
  - id: openwiki-source-95db82d22801961ce58f4a00
    resource: repo://.claude/skills/linear-tickets/scripts/linear.py
  - id: openwiki-source-e6e1a8e82e17a3d716884747
    resource: repo://.claude/skills/linear-tickets/tests/test_linear.py
  - id: openwiki-source-f7f0030a9d7c2b14db9c88c9
    resource: repo://.github/workflows/board-ci.yml
  - id: openwiki-source-bb129131b6b18c7d2257c58a
    resource: repo://.github/workflows/board-deploy.yml
  - id: openwiki-source-fe0c9d29131f1d556c715974
    resource: repo://.github/workflows/board-reconcile.yml
  - id: openwiki-source-7f12277d09f79b8671c1a051
    resource: repo://.github/workflows/codeql-mirror.yml
  - id: openwiki-source-12bdb95b5f863aab1ff9964a
    resource: repo://apps/mobile/index.js
  - id: openwiki-source-77bda486faf3b7ec62a4a7df
    resource: repo://arquitectura-agente/data/board.json
  - id: openwiki-source-9831fd8316789cb4d1d25d5a
    resource: repo://arquitectura-agente/index.html
  - id: openwiki-source-114430aa111af7415a6646a6
    resource: repo://arquitectura-agente/README.md
  - id: openwiki-source-a6f5de4102ae0b912f00c5bd
    resource: repo://arquitectura-agente/script.js
  - id: openwiki-source-c4945654c66660f17f20dee9
    resource: repo://arquitectura-agente/tests/board-data.test.mjs
  - id: openwiki-source-90e4eb523a83656a5e292747
    resource: repo://arquitectura-agente/tests/board.e2e.mjs
  - id: openwiki-source-a70e7f396cf63333f3cbe78a
    resource: repo://arquitectura-agente/vercel.json
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-97a3301bb37be80259b086c1
    resource: repo://scripts/board-automation/automation.mjs
  - id: openwiki-source-11f790482d439b412dd4b53c
    resource: repo://scripts/board-automation/sync-codeql-summary.mjs
  - id: openwiki-source-7b89e371009dc17cea90ee60
    resource: repo://scripts/board-automation/verify-production.mjs
  - id: openwiki-source-2d527a0a2fddf1f1e4422fcf
    resource: repo://scripts/board-automation/workflow-contract.test.mjs
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Tablero de arquitectura y sincronización con Linear

## Propósito, alcance y autoridad

`arquitectura-agente/` es un sitio estático publicado en <https://gymnasia-sable.vercel.app/>. Presenta un **espejo editorial** versionado de los tickets del equipo GYM: tickets, épicas, dependencias, relaciones y una recomendación de secuenciación proceden de `data/board.json`. Durante la navegación no hay backend, base de datos ni escritura hacia Linear; si el espejo y Linear discrepan, Linear es la autoridad.

La instantánea declarada por `meta.updated` es actualmente `2027-01-02`. Tanto esa fecha como los títulos, resúmenes, estados, líneas base, dependencias, relaciones y planes de `board.json` describen planificación y contexto editorial versionado; no demuestran que una capacidad esté implementada, desplegada ni se ejecute en el producto. Para contratos y comportamiento ejecutable actuales, véanse [Arquitectura local-first](../architecture/overview.md) y [build, releases y pruebas](../operations/build-release-and-testing.md).

Las lecturas en vivo son independientes del espejo: `script.js` solicita sin token las PR abiertas de `maximofn/gymnasia` y sus comentarios y revisiones de CodeRabbit a la API pública de GitHub. También carga el resumen estático `data/codeql.json`. Son datos auxiliares, no tickets de Linear ni evidencia del estado de producto; un fallo de GitHub deja el tablero disponible y muestra un aviso.

| Límite | Responsabilidad |
| --- | --- |
| `data/board.json` | Fuente versionada de las proyecciones y la topología editorial. |
| `index.html`, `script.js`, `styles.css` | Sitio estático, interacción local y consulta auxiliar de PR. |
| `linear.py board` | Contrasta el inventario con Linear y limita la escritura automática a cambios mecánicos. |
| Workflows y `scripts/board-automation/` | Validación, conciliación, propuesta de PR, despliegue, verificación y alertas. |

Para desarrollo, sirva el directorio por HTTP; `fetch("data/board.json")` no funciona con `file://`.

## Contrato editorial del JSON

El objeto raíz contiene `meta`, los catálogos `states` y `baselines`, `groups` y `recommendedOrder`:

- `meta` incluye la fecha, el equipo, la base HTTPS de enlaces a Linear y `ignore`. Un ID ignorado debe seguir el formato `GYM-n` y no puede estar representado también en el tablero.
- Un `group` es una `epic` —con ID y estado— o un grupo sin épica. Sus tickets tienen ID, título, estado y, opcionalmente, resumen, línea base, artículo HTTPS, dependencias y relaciones. Las épicas también pueden tener dependencias y un `order` interno.
- `baselines` expresa cuánto código existía al planificar (`done`, `partial`, `missing`); no es un estado de Linear ni una afirmación sobre el código actual.
- `recommendedOrder` son fases identificadas, con título, justificación y tickets. Recomienda el orden editorial; no ejecuta ni planifica trabajo.

```mermaid
erDiagram
    BOARD ||--|| META : has
    BOARD ||--|{ STATE : catalogs
    BOARD ||--|{ BASELINE : catalogs
    BOARD ||--|{ GROUP : contains
    GROUP ||--|{ TICKET : contains
    BOARD ||--|{ ROADMAP_PHASE : orders
    ROADMAP_PHASE }o--|{ TICKET : lists
    TICKET }o--o{ TICKET : references
```

*Modelo de las referencias editoriales versionadas; no describe llamadas ni entidades del runtime de la aplicación.*

`dependsOn` significa que el nodo declarado está bloqueado por el ID referido; puede referir tickets o épicas. `related` es solo contexto. La validación exige identificadores únicos, estados y líneas base catalogados, referencias existentes y no autorreferentes, dependencias sin ciclos y que un ticket `done` no dependa de uno abierto. También exige HTTPS para `article`.

La cobertura de la hoja de ruta es deliberadamente estricta: un ticket abierto de una épica debe aparecer exactamente una vez y, si también se planifica su bloqueador, este debe ir antes. Un alta, una baja o un cambio de relaciones necesita por ello decidir grupo, resumen y fase; copiar el inventario de Linear no es suficiente.

## Carga y comportamiento en el navegador

La inicialización obtiene el JSON con `cache: "no-cache"`, construye índices en memoria de tickets, bloqueantes, bloqueados y relaciones, carga preferencias locales y renderiza todas las proyecciones. Solo al final retira el indicador de carga y fija `body[data-ready="true"]`. Un HTTP no exitoso o JSON no parseable deja visible el error y no usa una copia alternativa. La consulta de PR y la carga del resumen CodeQL se inician sin `await` durante el render inicial, por lo que no bloquean la disponibilidad del tablero.

```mermaid
flowchart TD
    Fetch["Fetch data board JSON"] --> Index["Index tickets and relations"]
    Index --> Render["Render local projections"]
    Render --> Ready["Set body data ready"]
    Index --> Pulls["Fetch open GitHub pull requests"]
    Index --> CodeQL["Fetch CodeQL summary"]
    Fetch --> Failure["Show board load error"]
    Pulls --> PullError["Show PR notice only"]
    CodeQL --> SecurityError["Show security card error"]
```

*El JSON es requisito de la interfaz; GitHub solo enriquece el bloque de PR y puede degradarse por separado.*

- **Épicas** es la vista inicial. Búsqueda y estados se combinan con AND; el progreso se calcula sobre todos los tickets de cada grupo, no sobre el resultado filtrado. Una épica cuyos tickets están `done` o `canceled` empieza plegada.
- **Estado** coloca los mismos tickets en columnas del catálogo. No hay arrastre ni edición persistente del JSON desde el navegador.
- **Dependencias** no aplica búsqueda ni filtros, ya que representa la topología. Dibuja aristas de bloqueador a bloqueado, puede añadir relaciones informativas sin duplicarlas y nivela cada nodo según la ruta más larga de prerrequisitos. Una guarda evita que un ciclo bloquee el navegador, pero el contrato de datos prohíbe esos ciclos.
- El hash admite `#epics`, `#states` y `#deps`; un valor desconocido vuelve a épicas. Seleccionar un nodo del grafo resalta sus aristas incidentes.

**Por dónde seguir** omite `done` y `canceled`, oculta fases vacías y renumera las restantes. Sus plegados y los del bloque de PR persisten respectivamente bajo `gymnasia.board.roadmapCollapsed` y `gymnasia.board.pullsCollapsed`; si `localStorage` falla, solo se pierde la preferencia. Las PR se agrupan por revisión solicitada, se ordenan de la más antigua a la más reciente y se marcan tras 30 días; una referencia `GYM-n` en título o rama solo se enlaza si existe en el índice editorial.

## Alertas de seguridad y revisión

El bloque plegable de seguridad guarda su preferencia como `gymnasia.board.securityCollapsed`. Carga `data/codeql.json` por separado y muestra el estado pendiente o los recuentos agregados por severidad, con enlace al detalle en GitHub; si falla la carga muestra un error en esa tarjeta sin impedir el tablero. El resumen es una instantánea, no una consulta en vivo de alertas privadas.

Para CodeRabbit, tras obtener las PR se consultan comentarios y revisiones de hasta las ocho PR abiertas más recientes. Se cuentan los comentarios del bot y, si pidió cambios sin comentarios, un aviso adicional; una revisión sin avisos puede mostrar `CodeRabbit: OK`. Es una aproximación limitada a esas PR y a la primera página de resultados, no una garantía de ausencia de problemas ni de que los comentarios sigan pendientes. Si falla cualquiera de las consultas, la tarjeta indica el error y no presenta un recuento parcial.

`codeql-mirror.yml` se activa al terminar el workflow CodeQL en `main`, cada seis horas en el minuto 37 o manualmente. Con permisos de lectura de eventos de seguridad, `sync-codeql-summary.mjs` pagina las alertas abiertas y publica solo agregados por severidad y herramienta, sin títulos, rutas ni detalles de reglas; un 404 produce `pending` y otros errores fallan la ejecución. Una diferencia que no sea solo la fecha crea o actualiza la PR `automation/codeql-mirror` con `BOARD_SYNC_TOKEN`; el resumen llega al sitio mediante la fusión y el despliegue habituales. La verificación posterior al despliegue comprueba el hash de `board.json`, no el de `codeql.json`.

## Conciliación con Linear: qué se automatiza y qué requiere criterio

El comando `linear.py board` lee todas las páginas de issues del equipo, incluidos archivados, y compara IDs, títulos y estados contra entradas de tickets y épicas del JSON. La paginación rechaza cursores repetidos o ausentes e identificadores duplicados para no concluir sobre un inventario incompleto. Convierte `In Review` a `in_progress`, ya que el tablero tiene cinco columnas y no una sexta para revisión.

```bash
npm run test:linear
python3 .claude/skills/linear-tickets/scripts/linear.py board
python3 .claude/skills/linear-tickets/scripts/linear.py board --format json
python3 .claude/skills/linear-tickets/scripts/linear.py board --apply-safe
npm run test:board
npm run test:board:e2e
```

El informe JSON tiene `schemaVersion: 1` y clasifica el resultado en `clean`, `safe_changes` o `review_required`. La salida humana termina con código 1 si hay deriva; la salida JSON permite que la automatización inspeccione esa deriva sin ese fallo. Los cambios de título y estado son seguros; las altas y bajas requieren revisión. `--apply-safe` solo modifica títulos, estados y `meta.updated`, y se niega a aplicar un subconjunto si detecta inventario distinto. El `--apply` heredado actualiza solo estados.

Antes de persistir, la aplicación compone y verifica el JSON actualizado en memoria. La escritura sincroniza un temporal, conserva los permisos y lo instala con `os.replace`; una anomalía en la sustitución no debe dejar un `board.json` parcial. Los resúmenes, grupos, dependencias, relaciones y el orden editorial quedan fuera de la vía automática.

## Operación programada, alertas y despliegue

```mermaid
flowchart TD
    Audit["Compare main with Linear"] --> Status{"Report status"}
    Status -->|"review required"| Alert["Alert and stop"]
    Status -->|"clean"| Production["Verify production equals main"]
    Status -->|"safe changes"| Production
    Production -->|"mismatch"| Alert
    Production -->|"clean"| Resolve["Close obsolete proposal and alert"]
    Production -->|"safe changes"| Apply["Apply safe fields"]
    Apply --> Recheck["Require clean comparison"]
    Recheck --> Gates["Run data and browser gates"]
    Gates --> Proposal["Create or refresh review PR"]
```

*Conciliación desde `main`: el sistema propone cambios mecánicos, pero no fusiona ni resuelve decisiones editoriales.*

`board-reconcile.yml` se ejecuta cada seis horas en el minuto 17 y también manualmente. Obtiene específicamente `refs/heads/main`, cancela ejecuciones solapadas y contrasta antes producción con `main`. Si hay altas o bajas, abre o reutiliza la alerta y cierra una propuesta automática obsoleta; si producción no coincide byte a byte, también alerta y se detiene.

Para `safe_changes`, instala dependencias y Chromium, ejecuta `--apply-safe`, exige una segunda comparación `clean` y pasa las puertas antes de crear o refrescar la PR `automation/board-sync`. Si la rama ya existe, el push usa `--force-with-lease`. El workflow nunca hace auto-merge. `automation.mjs` mantiene una única issue de alerta mediante un marcador, cierra duplicados y evita comentarios repetidos con una huella SHA-256 del payload; al recuperar concordancia entre Linear, `main` y producción, comenta y cierra las alertas abiertas.

El CI de tablero se ejecuta en PR y en cambios relevantes de `main`, con solo `contents: read`, sin secretos de escritura. Ejecuta `test:linear`, `test:board-automation`, `test:board` y `test:board:e2e`. Sus pruebas de contrato verifican además que las Actions de terceros estén fijadas por commit y que los jobs con Chromium usen `ubuntu-24.04`.

El despliegue se activa desde `main` al cambiar archivos publicables o manualmente, y se serializa con el grupo `board-production`. Repite las cuatro puertas, comprueba que Vercel resuelve exactamente el proyecto `gymnasia` y verifica sus IDs contra secretos antes de desplegar. No hay build: `vercel.json` sirve los archivos con URLs limpias y sin barra final.

Tras desplegar, `verify-production.mjs` pide la raíz canónica y `/data/board.json` sin caché, confirma el título esperado y compara el SHA-256 remoto con el archivo local. El despliegue usa hasta 12 intentos separados por cinco segundos para tolerar propagación; registra hashes, commit, URL e intentos como evidencia y la conserva como artefacto 30 días. Un error o hash desigual abre o actualiza la alerta y falla el workflow.

La recuperación manual excepcional es:

```bash
npm exec --yes -- vercel@59.16.0 deploy --prod --yes --cwd arquitectura-agente
```

La vía ordinaria es el workflow, porque incluye puertas, comprobación de destino y comprobación del contenido publicado. Con `cleanUrls`, la comprobación manual de la versión canónica debe solicitar `/`, no `/index.html`.

## Pruebas que protegen el contrato

- `npm run test:linear` cubre el informe de conciliación, la paginación, la conversión de estados, la aplicación quirúrgica, el rechazo de cambios parciales y la escritura atómica.
- `npm run test:board` usa `node --test` sin dependencias para validar el contrato editorial: catálogos, IDs, referencias, ciclos, coherencia de cierres, órdenes internos y cobertura, unicidad y precedencia de `recommendedOrder`.
- `npm run test:board:e2e` sirve el directorio por HTTP en `127.0.0.1:8123` —configurable mediante `BOARD_E2E_PORT`— y usa Playwright/Chromium. Intercepta GitHub para no depender de red y comprueba las tres vistas, filtros, plegados persistentes, grafo, tarjetas CodeQL y CodeRabbit, degradación aislada de GitHub y ausencia de desbordamiento a `390x844`.
- `npm run test:board-automation` comprueba los contratos de alertas, checksum y workflows.

Estas pruebas establecen el comportamiento del sitio estático y de su automatización. No validan el runtime Expo, las funciones descritas en tickets ni que el producto haya alcanzado los resultados planeados.
