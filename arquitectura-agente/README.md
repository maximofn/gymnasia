# Tablero de seguimiento (GYM-31, ticket para crear el espejo visual de Linear)

Espejo visual de los tickets de Linear del equipo GYM. Página estática desplegada
en <https://gymnasia-sable.vercel.app/>.

La página publicada sigue siendo estática: los tickets salen de un JSON y no hay
token ni backend en tiempo de ejecución. La única consulta en vivo es la lista de
pull requests abiertas, que se pide a la API pública de GitHub (ver más abajo). GitHub Actions compara ese JSON con
Linear cada seis horas y propone los cambios mecánicos mediante una PR. Si el
tablero y Linear no coinciden, manda Linear.

Antes esta web era la documentación de arquitectura del agente. Ese contenido se
migró al blog (GYM-49, <https://maximofn.com/gymnasia-agent>) y aquí solo queda
el tablero.

## Estructura

| Fichero | Qué es |
| --- | --- |
| `data/board.json` | **El único sitio que se toca al actualizar.** Todos los datos. |
| `index.html` | Esqueleto: cabecera, orden recomendado, pestañas y contenedores vacíos. |
| `script.js` | Render de las tres vistas y layout del grafo. Vanilla, sin dependencias. |
| `styles.css` | Estilos. Mismos tokens de color que el resto del proyecto. |
| `tests/` | Tests del JSON y E2E del tablero. |

## Orden recomendado ("Por dónde seguir")

Es lo primero de la página, por encima de las pestañas: responde a la única
pregunta que se hace uno al abrir el tablero, *¿y ahora qué?*.

Sale de `recommendedOrder` en `board.json`: una lista ordenada de fases, cada una
con `title`, `why` (por qué va en ese punto) y `tickets`.

**Se filtra solo.** El render descarta los tickets en `done` o `canceled` y oculta
la fase entera cuando se queda vacía, renumerando las que quedan. Así la lista se
va vaciando según avanza el trabajo sin mantenerla a mano: basta con sincronizar
los estados (`linear.py board --apply`).

Lo único que hay que tocar a mano es cuando **entra un ticket nuevo en una épica**:
hay que colocarlo en la fase que le toque. El test `todo ticket abierto de una
épica está en el orden recomendado` falla si se olvida.

Otros dos tests protegen el orden: que ningún ticket aparezca en dos fases, y que
ninguno vaya antes que algo que lo bloquea según `dependsOn`.

La etiqueta de punto de partida se reetiqueta aquí ("código ya escrito" en vez de
"Hecho"): en una lista de tickets abiertos, un "Hecho" a secas se lee como ticket
cerrado.

**Se puede contraer** pinchando en la cabecera. Plegado deja una barra con el
título y el recuento (`7 fases · 20 pendientes`), así que sigue informando. A
diferencia del plegado de épicas, que dura lo que la sesión, este **se recuerda
entre visitas** (`localStorage`, clave `gymnasia.board.roadmapCollapsed`): ocupa
la cabecera de forma permanente, así que si alguien lo pliega es una preferencia,
no una acción de exploración. Si `localStorage` no está disponible (modo privado),
se abre y no falla nada.

## Pull requests abiertas

Va justo debajo del orden recomendado. Enseña las PRs abiertas del repositorio,
agrupadas en «Piden revisión» y «Sin revisión pedida», de la más antigua a la más
reciente. Una PR con más de 30 días se marca en ámbar: es el plazo a partir del
cual Dependabot deja de rebasar sola su PR. Si el título o la rama nombran un
ticket del tablero (`GYM-123`), sale un enlace a ese ticket.

Existe porque una PR no es un ticket: Linear solo la enseña en la bandeja de
entrada, sin ticket detrás, y el espejo nunca la veía. Por eso es lo único que
**no** sale de `board.json`:

- La página pide `GET /repos/maximofn/gymnasia/pulls?state=open` a
  `api.github.com` cada vez que se abre. El repositorio es público, así que va
  sin token, y GitHub responde con CORS abierto.
- Sin token, GitHub permite 60 peticiones por hora y dirección IP. Si se agotan,
  o GitHub no responde, el bloque lo dice con un enlace a la lista de PRs, y el
  resto del tablero no cambia. La carga no espera a GitHub.
- Lo que la API pública no da sin autenticación (alertas de Dependabot, conflictos
  de cada PR) no se muestra.
- Se puede plegar, y el plegado se recuerda igual que el del orden recomendado
  (clave `gymnasia.board.pullsCollapsed`).

El E2E intercepta la llamada: comprueba el agrupado, el orden, la marca de PR
olvidada y el enlace al ticket con PRs inventadas, y que con un `403` de GitHub
el tablero se carga entero. Nunca sale a la red.

## Las tres vistas

- **Épicas** — agrupación de primer nivel con barra de progreso. Es la vista por
  defecto y la que más se mira.
  Una épica con todos sus tickets cerrados (hechos o cancelados) **nace
  plegada**: solo queda la cabecera con la barra al 100%, para que el trabajo
  abierto no quede enterrado. Se despliega pinchando en ella, como cualquier otra.
- **Estado** — columnas tipo kanban (Backlog / Todo / In Progress / Done / Canceled).
- **Dependencias** — quién bloquea a quién, por niveles. Es lo que Linear enseña
  mal: aquí se ve de un vistazo que casi toda la épica de tool calling cuelga de
  GYM-34. Tocar un nodo aísla sus dependencias.

## Actualizar el tablero

**Cada modificación en Linear obliga a actualizar el espejo.** Desde la raíz:

```bash
npm run test:linear
python3 .claude/skills/linear-tickets/scripts/linear.py board               # salida humana
python3 .claude/skills/linear-tickets/scripts/linear.py board --format json # contrato de automatización
python3 .claude/skills/linear-tickets/scripts/linear.py board --apply-safe  # estados y títulos seguros
npm run test:board
npm run test:board:e2e
```

`board` sale con código 1 si hay diferencias, así que vale como comprobación.
`--format json` usa el schema 1 y sale con código 0 cuando la comparación se pudo
completar. `--apply-safe` toca estados, títulos y `meta.updated`, pero se niega a
escribir nada si hay altas o bajas. El antiguo `--apply` continúa disponible y
solo actualiza estados.

`.github/workflows/board-reconcile.yml` se ejecuta a los 17 minutos cada seis
horas y también manualmente. Una deriva mecánica crea o refresca la rama reservada
`automation/board-sync` y deja una PR para revisión; nunca la fusiona. Una alta,
baja o avería abre o reutiliza `[board-sync] El tablero necesita atención` y deja
la ejecución en rojo. Solo una conciliación que confirme Linear, `main` y
producción puede cerrar esa alerta.

Para un ticket nuevo, añadirlo a mano al array `tickets` de su grupo:

```jsonc
{
  "id": "GYM-50",
  "title": "Título tal cual está en Linear",
  "state": "backlog",
  "summary": "Una línea. Qué es, no cómo se hace: el detalle vive en el ticket.",
  "dependsOn": ["GYM-34"],   // quién lo bloquea (dependencia real, no 'relacionado')
  "related": [],             // relación informativa, no bloquea
  "baseline": "missing",     // opcional, solo en la épica GYM-33
  "article": "https://…"     // opcional, cuando el post existe
}
```

Notas sobre el modelo de datos:

- Una épica puede declarar `order`: su orden de trabajo, que se pinta como una
  lista numerada dentro de su tarjeta, bajo el resumen. Cada paso tiene `title`,
  `tickets` (los identifiers, en orden) y `why` opcional. Puede nombrar tickets de
  otras épicas cuando el paso depende de ellos; el test exige que existan en el
  tablero y que no se repitan. Es distinto de `recommendedOrder`, que ordena todo
  el proyecto entre épicas.

- `dependsOn` y `related` pueden apuntar a un ticket o a una épica. Toda referencia
  debe existir en el propio JSON — el test lo comprueba.
- `baseline` (✅ hecho / 🟡 parcial / ❌ sin hacer) es el estado de partida en el
  código, distinto del estado del ticket en Linear. Solo tiene sentido en GYM-33.
- Las épicas declaran su propio `dependsOn` y salen en el grafo con borde punteado.
- El grupo `otros` (`kind: "group"`) recoge lo que en Linear no cuelga de ninguna
  épica. No lleva `state` ni enlace a Linear.
- `meta.ignore` lista los tickets de Linear que el tablero no refleja a propósito
  (el onboarding GYM-1 a GYM-4), para que `board` no los reporte en cada ejecución.

## Tests

```bash
npm run test:linear              # diff, escritura atómica y compatibilidad del CLI
npm run test:board-automation    # alertas, checksum y contratos de workflows
npm run test:board       # valida data/board.json (node --test, sin dependencias)
npm run test:board:e2e   # E2E con Playwright sobre el sitio estático
```

El test del JSON es el que importa en el día a día: caza estados inválidos,
dependencias a tickets que no existen, ciclos, y un ticket cerrado que sigue
bloqueado por uno abierto (señal de que el estado se copió mal).

Los jobs de CI, conciliación y despliegue fijan `ubuntu-24.04`: el alias
`ubuntu-latest` pasó a Ubuntu 26.04 y Playwright 1.58.2, fijado en el lockfile,
rechaza instalar allí las dependencias de Chromium. El fallo ocurre antes del
E2E aunque el tablero funcione correctamente. Antes de cambiar esa imagen,
comprobar la compatibilidad real de la versión de Playwright y ejecutar el
workflow completo.

## Desarrollo local

Cualquier servidor estático sirve; con `fetch` de por medio, abrir el `index.html`
con `file://` no funciona.

```bash
npx --yes serve arquitectura-agente
```

## Despliegue

Un cambio publicable que entra en `main` dispara `.github/workflows/board-deploy.yml`.
El job vuelve a ejecutar todas las pruebas, resuelve el proyecto exacto `gymnasia`,
despliega con Vercel CLI `59.16.0` y compara byte a byte el SHA-256 de
`data/board.json` contra <https://gymnasia-sable.vercel.app/>. La evidencia queda
en GitHub Deployments, en el resumen del job y en un artefacto conservado 30 días.

El workflow usa el entorno `Board Production`, sin aprobación manual y limitado a
`main`, con `VERCEL_TOKEN`, `VERCEL_ORG_ID` y `VERCEL_PROJECT_ID`. La conciliación
usa los secretos de repositorio `LINEAR_API_KEY` y `BOARD_SYNC_TOKEN`; este último
es un PAT fine-grained limitado a contenido y pull requests del repositorio y solo
publica la rama y abre la PR. El `GITHUB_TOKEN` efímero gestiona la alerta y cierra
propuestas obsoletas. Los workflows de PR no reciben secretos.

Para una recuperación manual excepcional desde la raíz:

```bash
npm exec --yes -- vercel@59.16.0 deploy --prod --yes --cwd arquitectura-agente
```

La CLI no está instalada de forma permanente (`npm exec` la baja al vuelo). En un
entorno humano puede usar la sesión local; en Actions siempre usa el token aislado.
Usar `npm exec --` y no `npx`: el hook de rtk reescribe `npx` a `npm` y falla.

`vercel.json` solo activa `cleanUrls` y desactiva `trailingSlash`: no hay build, se
sirven los ficheros tal cual. Por `cleanUrls`, `/index.html` responde con un
`Redirecting...`; para verificar el despliegue hay que pedir `/`.
