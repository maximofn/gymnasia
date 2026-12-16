---
type: referencia de servicio
title: Tablero de arquitectura y sincronización con Linear
description: Documenta el tablero estático versionado que refleja Linear, su única consulta pública a GitHub y la conciliación y publicación revisables. Separa este artefacto editorial de los contratos y el runtime ejecutable de Gymnasia.
tags: [linear, static-site, planning, github-actions]
verified:
  - by: openwiki/0.6.0
    at: 2026-12-16T03:17:17.876Z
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
  - id: openwiki-source-7b89e371009dc17cea90ee60
    resource: repo://scripts/board-automation/verify-production.mjs
  - id: openwiki-source-2d527a0a2fddf1f1e4422fcf
    resource: repo://scripts/board-automation/workflow-contract.test.mjs
generated: { by: "openwiki/0.6.0", at: "2026-12-16T03:17:17.876Z" }
---

# Tablero de arquitectura y sincronización con Linear

## Propósito y límite

`arquitectura-agente/` es el tablero de seguimiento publicado en <https://gymnasia-sable.vercel.app/>. Es un sitio estático: la información editorial de tickets, épicas, dependencias y orden de trabajo procede de `data/board.json`, cargado en el navegador; no hay backend, base de datos ni escritura hacia Linear durante esa navegación. Linear es la autoridad si el espejo discrepa.

Hay una excepción explícita al carácter puramente versionado de la página: al abrirla, `script.js` consulta sin token las pull requests abiertas del repositorio público `maximofn/gymnasia` mediante la API pública de GitHub. Esa consulta es auxiliar, no retrasa ni modifica el tablero y, si falla, muestra un aviso con enlace a GitHub. No confundir las PR con tickets de Linear ni con estado del producto.

La fecha `meta.updated` de `board.json` identifica la instantánea editorial (actualmente `2026-12-15`). Sus títulos, resúmenes, estados y líneas base son datos de planificación del espejo: no prueban que una función esté implementada, desplegada o se ejecute en Gymnasia. Tampoco es una ruta de la app móvil: el HTML estático carga `script.js`, mientras que `apps/mobile/index.js` registra `App` con Expo. Para el software ejecutable, véase [Arquitectura local-first](../architecture/overview.md).

| Límite | Responsabilidad |
| --- | --- |
| `data/board.json` | Fuente versionada de las proyecciones, relaciones y secuenciación editorial. |
| `index.html`, `script.js`, `styles.css` | Renderizado e interacción locales; `script.js` también lee las PR abiertas de GitHub. |
| `linear.py board` | Compara el espejo con Linear y aplica solo cambios mecánicos admisibles. |
| Workflows y `scripts/board-automation/` | Validan, concilian, despliegan, verifican producción y gestionan alertas. |

Para desarrollo se debe servir el directorio por HTTP; la carga de `data/board.json` mediante `fetch` no admite `file://`.

## Contrato editorial y validación de datos

El objeto raíz de `board.json` contiene:

- `meta`: fecha `updated` (`YYYY-MM-DD`), base HTTPS de enlaces a Linear y `ignore`. Un identificador ignorado debe ser `GYM-n` y no puede estar también representado como nodo.
- Los catálogos `states` y `baselines`. El primero restringe los estados de tickets y épicas; el segundo describe el punto de partida del código, no un estado de Linear.
- `groups`: cada grupo tiene identificador, título, `kind` (`epic` o `group`) y tickets. Las épicas tienen ID y estado de Linear; los tickets pueden añadir resumen, dependencias, relaciones, línea base y artículo HTTPS. Las épicas también pueden declarar dependencias y un `order` interno.
- `recommendedOrder`: fases con `id`, título, justificación y tickets. Es una recomendación editorial, no un planificador ni workflow ejecutable.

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

*El JSON versionado concentra los datos de las vistas y la topología editorial; las relaciones son referencias, no llamadas en tiempo de ejecución.*

`dependsOn` significa que el nodo declarado está bloqueado por el ID referenciado; puede apuntar a tickets o épicas. `related` aporta solo contexto. La prueba de datos exige IDs únicos, estados y líneas base catalogados, referencias existentes y no autorreferentes, dependencias acíclicas y que ningún ticket `done` dependa de uno abierto. También valida que los `article` sean HTTPS.

La hoja de ruta no puede repetir tickets; todo ticket abierto perteneciente a una épica debe aparecer en ella una vez. Si su bloqueador también aparece, debe situarse antes. Por tanto, las altas, bajas y cambios de relaciones requieren juicio editorial sobre grupo, resumen y fase: copiar el inventario de Linear no basta.

## Carga, estado local y vistas

La inicialización descarga `data/board.json` con `cache: "no-cache"`, crea índices en memoria de tickets, bloqueantes, bloqueados y relaciones, inicializa filtros y preferencias, renderiza las proyecciones y solo entonces marca `body[data-ready="true"]`. Un HTTP no exitoso o JSON inválido deja visible el error de carga y no usa una copia alternativa. La carga de PR se inicia sin esperar tras el render del tablero, de modo que un fallo de GitHub no invalida los datos versionados.

```mermaid
flowchart TD
    Fetch["Fetch data board JSON"] --> Index["Index tickets and relations"]
    Index --> Render["Render local projections"]
    Render --> Ready["Set body data ready"]
    Render --> Pulls["Fetch open GitHub pull requests"]
    Fetch --> Failure["Show board load error"]
    Pulls --> PullError["Show PR notice only"]
```

*La carga del JSON es el requisito para el tablero; la consulta pública de PR es independiente y degradable.*

- **Épicas** es la vista inicial. Busca por identificador, título o resumen y combina búsqueda y estados con AND. El progreso se calcula sobre toda la épica, no sobre el resultado filtrado. Las épicas acabadas —todos sus tickets `done` o `canceled`— empiezan plegadas.
- **Estado** muestra los mismos tickets en columnas del catálogo de estados; no hay arrastre ni persistencia de una modificación del JSON.
- **Dependencias** ignora búsqueda y filtros porque representa la topología. Traza aristas de bloqueador a bloqueado, puede incluir relaciones informativas simétricas sin duplicarlas, y sitúa los nodos por la ruta más larga de prerrequisitos. Una guarda evita colgar el navegador si hubiera un ciclo, pero la validez del dato depende de la prueba de aciclicidad.
- El hash acepta `#epics`, `#states` y `#deps`; un valor desconocido vuelve a épicas. Al seleccionar un nodo del grafo se aíslan sus aristas incidentes.

**Por dónde seguir** elimina tickets `done` y `canceled`, oculta fases vacías y renumera las supervivientes. Su plegado persiste en `gymnasia.board.roadmapCollapsed`. El bloque de PR también puede plegarse y usa `gymnasia.board.pullsCollapsed`. Si `localStorage` no está disponible, ambas preferencias simplemente dejan de conservarse.

## Actualización asistida desde Linear

El ciclo local de contraste y validación es:

```bash
npm run test:linear
python3 .claude/skills/linear-tickets/scripts/linear.py board
python3 .claude/skills/linear-tickets/scripts/linear.py board --format json
python3 .claude/skills/linear-tickets/scripts/linear.py board --apply-safe
npm run test:board
npm run test:board:e2e
```

`board` clasifica el resultado como `clean`, `safe_changes` o `review_required`; la salida humana termina con código 1 ante deriva, mientras que `--format json` produce el contrato `schemaVersion: 1` para automatización. Los cambios de estados y títulos son mecánicos; `In Review` se representa en el tablero como `in_progress`. `--apply-safe` actualiza exclusivamente esos campos y `meta.updated`, y rechaza escribir si detecta altas o bajas. El `--apply` heredado solo cambia estados.

La aplicación segura se prepara y verifica en memoria antes de persistir. La escritura usa un temporal sincronizado, conserva permisos y lo sustituye con `os.replace`, por lo que no deja `board.json` parcialmente escrito. Un ticket nuevo o eliminado queda fuera de esa vía: debe editarse el JSON y decidir su contenido editorial y ubicación en el orden recomendado antes de pasar los gates.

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

*La automatización solo propone cambios de título o estado; inventario y semántica editorial se detienen para revisión humana.*

## Conciliación, alertas y publicación

`.github/workflows/board-reconcile.yml` se ejecuta cada seis horas, en el minuto 17, o manualmente. Obtiene específicamente `refs/heads/main` y cancela ejecuciones solapadas. Para `review_required`, abre o reutiliza una alerta, cierra una propuesta automática obsoleta y falla sin aplicar un cambio parcial. Para estados limpios o cambios seguros, primero exige que producción coincida byte a byte con `main`; una discrepancia también alerta y detiene el flujo.

En `safe_changes`, instala dependencias y Chromium, aplica la actualización, exige una segunda comparación `clean`, pasa los gates y crea o refresca la rama `automation/board-sync`. Si la rama existe, el push se protege con `--force-with-lease`; el workflow no hace auto-merge. Si la deriva desaparece o el informe ya es limpio, cierra la PR automática obsoleta.

La automatización mantiene un único issue de alerta identificado por marcador: cierra duplicados y evita repetir comentarios con la misma huella SHA-256 del payload. Cuando la conciliación confirma que Linear, `main` y producción vuelven a coincidir, comenta y cierra las alertas abiertas.

El CI se ejecuta en PR y en cambios relevantes de `main`, con solo `contents: read` y sin secretos de escritura. Ejecuta, en este orden, `test:linear`, `test:board-automation`, `test:board` y `test:board:e2e`. Los contratos de workflow también comprueban que las Actions de terceros estén fijadas a commits y que los jobs con Chromium usen `ubuntu-24.04`.

El despliegue se activa desde `main` cuando cambia un archivo publicable o manualmente; se serializa mediante `board-production`. Repite los cuatro gates, resuelve el proyecto Vercel esperado `gymnasia` y verifica sus IDs contra los secretos configurados antes de desplegar. No hay build: `vercel.json` sirve los archivos con URLs limpias y sin barra final.

Tras el despliegue, `verify-production.mjs` obtiene la raíz canónica y `/data/board.json` sin caché, confirma el título esperado y compara el SHA-256 remoto con el archivo local. Usa hasta 12 intentos separados por cinco segundos para tolerar propagación, conserva hashes, commit, URL e intentos en el resumen y guarda la evidencia como artefacto 30 días. Un error o hash distinto abre/actualiza la alerta y falla el workflow.

La recuperación manual excepcional es:

```bash
npm exec --yes -- vercel@59.16.0 deploy --prod --yes --cwd arquitectura-agente
```

La ruta ordinaria es el workflow porque incluye gates, verificación del destino y comprobación del contenido publicado. Para verificar manualmente la versión canónica, solicite `/`, no `/index.html`.

## Pruebas enfocadas

`npm run test:board` ejecuta `node --test` sobre el contrato de `board.json`: catálogos, IDs, referencias, duplicados, ciclos, coherencia de cierres y cobertura, unicidad y orden de `recommendedOrder` y de los órdenes internos de épicas.

`npm run test:board:e2e` levanta un servidor HTTP local en `127.0.0.1:8123` (configurable mediante `BOARD_E2E_PORT`) y usa Playwright/Chromium. Sirve el directorio tal como lo haría Vercel, intercepta la API de GitHub para no depender de la red y comprueba las tres vistas, filtros, plegados persistentes, grafo, error aislado de GitHub, errores de página y ausencia de desbordamiento a `390x844`. Estas pruebas validan el sitio estático y su integración pública auxiliar; no prueban el runtime Expo ni los contratos ejecutables de Gymnasia.
