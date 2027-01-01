# Repository Guidelines

## Cómo referirse a los tickets
- **Nunca cites un ticket solo por su identificador.** Escribe siempre
  `GYM-X (ticket para hacer Y)`, con una descripción breve de qué trata.
- Motivo: el mantenedor no se sabe los números de memoria, y un `GYM-54` suelto
  obliga a ir a Linear a mirarlo para entender la frase.
- Aplica a las respuestas en el chat, a los mensajes de commit, a las
  descripciones de PR y a la documentación. Ejemplo:
  `GYM-45 (ticket para añadir confirmación humana en tools con efectos)`.

## Memoria del asistente: en el repositorio, no en `~/.claude`
- **Todo lo que guardes en la memoria va a `docs/memory/` de este repositorio**,
  nunca a `~/.claude/projects/.../memory/`. Mismo formato (un fichero por hecho,
  con frontmatter) y el índice en `docs/memory/MEMORY.md`. Lee ese índice al
  empezar una tarea en la que pueda importar.
- Motivo: así la memoria viaja con `git clone` y sobrevive a un cambio de
  ordenador.
- El repositorio es **público**: nada de secretos, claves ni datos personales en
  la memoria.

## Cambios en las instrucciones del agente: avisar y esperar aprobación
- **Cuando un cambio toque `prompts/` o `policy/health-safety/`, para y avisa.**
  Son las instrucciones que el modelo lee y obedece, y el repositorio las gobierna
  aparte del código: el check `gymnasia/policy-promotion` se queda en amarillo
  (`PENDING`) hasta que esa política se promociona a propósito.
- Qué hacer, en este orden:
  1. **Avisar en lenguaje natural**, sin jerga. Nada de `policy-promotion está
     PENDING`: escribe qué ha pasado y por qué, como se lo contarías a alguien
     que no ha visto el fichero.
  2. **Explicar el cambio en lenguaje natural**: qué le permitías o le prohibías
     hacer al agente antes, qué le permites o le prohíbes ahora, y qué consecuencia
     tiene para el usuario de la app. El diff no vale como explicación.
  3. **Esperar a que el mantenedor diga explícitamente que lo aprueba.**
- **Nunca** lances la promoción (`promote-policy.yml`), ni fusiones la PR, ni saques
  el cambio a otra rama para esquivar la puerta, sin esa aprobación explícita. Un
  «adelante» sobre otro asunto no cuenta.
- Motivo: cambiar lo que un agente tiene permitido hacer es más arriesgado que
  cambiar código, porque el diff no muestra las consecuencias. La puerta está
  echada a propósito; tratarla como un trámite anula su razón de ser.
- El detalle del mecanismo vive en `docs/security/prompt-policy-governance.md`.

## Guiones de YouTube: público y nivel
- Al usar la skill `youtube-create-narration` (o cualquier guion de vídeo de este
  proyecto), **el espectador quiere entender a alto nivel cómo se construyen
  agentes**. No viene a aprender a programarlos línea a línea.
- Cuenta la idea de cómo se hacen las cosas: qué problema hay, qué decide el
  agente, qué hace la app, qué se mide y qué se aprende. Apóyate en diagramas,
  ejemplos concretos y resultados, no en código.
- **No enseñes código a bajo nivel** (funciones, ficheros, diffs, schemas
  completos). Como mucho, un nombre de tool o un fragmento mínimo de una petición
  o un resultado cuando ilustre la idea, explicado en lenguaje llano. Solo se
  entra en el código si el mantenedor lo pide para un vídeo concreto.
- Anota esta premisa en el apartado «Público y conocimientos previos» del guion.

## Project Structure & Module Organization
This repo contains an Expo React Native mobile app and un Worker de Cloudflare de apoyo.
- `apps/mobile`: Expo React Native app (`App.tsx`, `theme.ts`). This is the only application.
- `alimentos/`: repositorio de alimentos (JSONs con datos nutricionales). Ver skill `.claude/skills/generate-food-images.md` para generar JSONs.
- `apps/feedback-worker`: Worker de Cloudflare que recibe incidencias de la app y
  crea issues en un repositorio privado. Ver su `README.md` para despliegue,
  secretos, rotación y apagado.
- `ejercicios/`: repositorio de ejercicios (JSONs + imágenes generadas). Ver skill `.claude/skills/generate-exercise-images.md` para generar imágenes.

## Current Delivery Focus
- `apps/mobile` is the only product surface. There is no web frontend or database.
- All features must work fully local-first on mobile.
- **No hay backend obligatorio.** La app funciona entera sin ningún servicio: si
  el backend está caído o sin configurar, la funcionalidad afectada degrada en
  silencio y nada más se rompe. Si alguna vez la app deja de arrancar o de
  funcionar porque un servicio no responde, el diseño está mal.
- La **única** excepción autorizada es `apps/feedback-worker` (GYM-54, ticket
  para sustituir los escritores no-op de GitHub Issues por un flujo verificable):
  crear una issue exige una credencial de escritura en GitHub y un cliente
  estático nunca puede llevarla. Ver `apps/feedback-worker/README.md`.
- No introduzcas ninguna otra dependencia de backend o de base de datos sin que
  exista un ticket que autorice la excepción de forma explícita.

## Design System Source Of Truth
- The system design reference is the attached `docs/design/Gimnasia Design System.png`.
- Every UI/UX change must follow that system design (colors, components, spacing, hierarchy, and visual style) unless the user explicitly requests an exception.
- Before closing any UI change, verify it is consistent with `docs/design/Gimnasia Design System.png`.

## Build, Test, and Development Commands
Run from repo root unless noted.
- `npm install`: install dependencies.
- `npm run dev:mobile`: start Expo dev server.
- `npm --workspace apps/mobile exec tsc --noEmit`: mobile type-check.

## Mobile Runbook (Expo Go)
- Goal: run `apps/mobile` reliably on a physical device with Expo Go (SDK 58).
- Clean start from repo root:
  1. `npm install`
  2. `npm --workspace apps/mobile run start -- --tunnel --clear`
  3. Desde el SDK 58 `--tunnel` usa el túnel propio de Expo y exige sesión iniciada
     (`npx expo login`). `--tunnel ngrok` conserva el antiguo, que es el que imprime
     `Tunnel connected.` y `Tunnel ready.`.
  4. Confirm the URL is a public host (not `exp://192.168.x.x:8081`; with ngrok, `exp.direct`).
  5. Scan that QR in Expo Go.
- Important command detail:
  - Use `npm --workspace apps/mobile run start -- --tunnel --clear` (with the second `--`).
  - `npm run dev:mobile -- --tunnel --clear` may not always forward flags correctly in this workspace setup.
- If Expo Go shows `Failed to download remote update`:
  1. Ensure tunnel is actually enabled (the URL has a public host, not `192.168.x.x`).
  2. Reset Expo Go app data/cache on Android (or reinstall Expo Go).
  3. Restart Metro with `--tunnel --clear`.
  4. Re-scan QR while Metro is still running.
- If Expo Go shows SDK incompatibility:
  - Ensure project is on SDK 58 dependency set (Expo Go installed version targets SDK 58).
- If Expo Go shows HTTP 500 from dev server:
  - Verify Babel preset exists and is compatible:
    `npm --workspace apps/mobile exec expo install babel-preset-expo`
  - Smoke-check bundle generation:
    `cd apps/mobile && npx expo export --platform android --dev`
- Useful checks:
  - `cd apps/mobile && npx expo config --type public` (verify `sdkVersion: 58.0.0`)
  - `npm --workspace apps/mobile exec tsc --noEmit`

## Browser Runbook (Web Preview)
- Goal: run `apps/mobile` in browser for UI validation.
- Required dependencies (SDK 58):
  - `react-dom`
  - `react-native-web`
  - `@expo/metro-runtime`
- Install/fix command:
  `npm --workspace apps/mobile exec expo install react-dom react-native-web @expo/metro-runtime`
- Start web dev server:
  `npm --workspace apps/mobile run web`
- If local environment blocks opening ports, validate web bundling without serving:
  `cd apps/mobile && npx expo export --platform web --dev`
- **CORS proxy for Anthropic — opcional, y ya no hace falta**:
  - La app declara `anthropic-dangerous-direct-browser-access`, así que Anthropic
    devuelve cabeceras CORS y el navegador la llama directamente, igual que a
    OpenAI y Google. **No levantes el proxy para probar Anthropic en web.**
  - El proxy sigue existiendo para depurar la propia pasarela, y solo se usa si
    configuras `EXPO_PUBLIC_API_BASE_URL` a propósito.
  - **No se despliega.** Se niega a escuchar fuera de `127.0.0.1`, rechaza con 403
    a cualquier cliente remoto, y `npm run check:anthropic-proxy` falla en CI si
    aparece infraestructura de despliegue apuntando a él. Ver GYM-180 (ticket para
    cerrar el proxy de Anthropic como herramienta de desarrollo).
  - La implementación está en `apps/anthropic_proxy/cors-proxy.py`; `apps/mobile/cors-proxy.py` es un symlink a ese fichero.
  - Start it with the project virtualenv interpreter:
    `apps/anthropic_proxy/.venv/bin/python apps/mobile/cors-proxy.py`
  - If the virtualenv is missing, create it once from the declared dependencies:
    `uv sync --project apps/anthropic_proxy --extra dev`
  - Its contract, status codes, pagination policy and truncated-stream signal
    are documented in `apps/anthropic_proxy/README.md`. Run its suite with
    `npm run test:proxy`.
  - Keep it as a **single file**: the documented startup runs it through the
    symlink, so `sys.path[0]` is `apps/mobile/`, not the proxy directory. A
    sibling-module import would crash on startup while passing green in the
    tests, which load it by its real path.
  - Escucha en `http://127.0.0.1:8000`. La variable `EXPO_PUBLIC_API_BASE_URL`
    está vacía por defecto y así debe quedarse: apuntarla al proxy solo tiene
    sentido para depurar el propio proxy.
  - Quick health check:
    `curl -sS http://127.0.0.1:8000/health`
  - The `/chat/providers/anthropic/messages` endpoint supports SSE streaming, so browser debugging can mirror the live Anthropic chat flow used by the mobile app.
  - Proxies `/chat/providers/anthropic/verify`, `/chat/providers/anthropic/messages`, and `/chat/providers/anthropic/models`.
- Important caveats for this project:
  - SecureStore is not available in browser with the same guarantees as native.
  - Los tres proveedores funcionan en el navegador sin intermediarios. Si ves un
    error de CORS con Anthropic, lo que falta es la cabecera de acceso directo,
    no un proxy.

## Tablero de seguimiento — Deploy Runbook (`arquitectura-agente/`)
- Qué es: espejo estático de los tickets de Linear en
  <https://gymnasia-sable.vercel.app/>. Sitio HTML/CSS/JS vanilla, sin build ni
  backend. Los datos viven en `arquitectura-agente/data/board.json`. Ver
  `arquitectura-agente/README.md`.
- `.github/workflows/board-reconcile.yml` compara Linear cada seis horas. Estados
  y títulos generan una PR revisable; altas y bajas abren la issue deduplicada de
  alerta y no aplican cambios parciales. La PR nunca se fusiona sola: la fusionas tú
  (ver «PR que solo actualizan el tablero» en «Commit & Pull Request Guidelines»).
- Un cambio publicable que llega a `main` ejecuta
  `.github/workflows/board-deploy.yml`: repite los tests, despliega con el entorno
  `Board Production` y exige que el SHA-256 publicado coincida con el local.
- Recuperación manual desde la raíz:
  ```bash
  npm exec --yes -- vercel@59.16.0 deploy --prod --yes --cwd arquitectura-agente
  ```
- En un worktree, `.vercel/project.json` puede faltar porque está ignorado por Git.
  Antes de desplegar, confirma que contiene `"projectName":"gymnasia"`. Si falta
  o apunta a otro proyecto, enlázalo explícitamente antes del deploy:
  ```bash
  npm exec --yes -- vercel@59.16.0 link --yes --project gymnasia --cwd arquitectura-agente
  ```
  La salida correcta del deploy empieza por `Deploying gymnasia` y termina
  aliando `https://gymnasia-sable.vercel.app`. Si muestra `Searching for existing
  projects` o `Created`, detén el flujo: crearía un proyecto distinto.
- La CLI de Vercel **no está instalada de forma permanente**; `npm exec` la baja al
  vuelo. La sesión suele estar autenticada en
  `~/Library/Application Support/com.vercel.cli`. Comprobarlo sin desplegar:
  ```bash
  npm exec --yes -- vercel@59.16.0 whoami --cwd arquitectura-agente
  ```
  Si devuelve `The specified token is not valid`, la sesión ha caducado: ejecutar
  `npm exec --yes -- vercel@59.16.0 login`, completar el acceso interactivo y
  repetir el deploy. Si `whoami` funciona pero `deploy` devuelve `Not authorized`,
  vuelve a enlazar explícitamente el proyecto `gymnasia` y comprueba que diga
  `Linked`, no `Created`.
- No usar `npx vercel`: el hook de rtk reescribe `npx` a `npm` y falla. Usar
  `npm exec --` siempre.
- Antes de desplegar, pasar los tests:
  ```bash
  npm run test:linear
  npm run test:board-automation
  npm run test:board
  npm run test:board:e2e
  ```
- Verificar el despliegue comparando bytes crudos; `rtk curl` normal filtra la
  salida y falsea el hash:
  ```bash
  rtk proxy curl -sS https://gymnasia-sable.vercel.app/ | grep -o '<title>[^<]*</title>'
  rtk proxy shasum -a 256 arquitectura-agente/data/board.json
  rtk proxy curl -sS https://gymnasia-sable.vercel.app/data/board.json | rtk proxy shasum -a 256
  ```
  `/index.html` devuelve un `Redirecting...` en vez del HTML por `cleanUrls`;
  comprobar siempre `/`.

## Backend de incidencias — Deploy Runbook (`apps/feedback-worker/`)
- Qué es: Worker de Cloudflare que custodia el PAT de GitHub y crea las issues
  que propone la app. Plan gratuito, sin caducidad. Detalle completo en
  `apps/feedback-worker/README.md`.
- **Un push a `main` NO lo despliega.** Igual que Vercel en este repo, hay que
  lanzar la CLI a mano:
  ```bash
  npm --workspace apps/feedback-worker run deploy
  ```
- `wrangler` **no está instalado**: se baja al vuelo con `npm exec --yes --`,
  igual que la CLI de Vercel. No usar `npx`: el hook de rtk lo reescribe a `npm`.
- El secreto `GITHUB_TOKEN` vive solo en Cloudflare (`wrangler secret put`).
  **Nunca** en el repositorio, que es público, ni en el bundle de la app.
- Verificar tras desplegar:
  ```bash
  curl -sS https://gymnasia-feedback.maximofn.com/health
  ```
- **Trampa del subdominio**: tiene que ser de un solo nivel. El certificado
  gratuito Universal SSL de Cloudflare cubre `maximofn.com` y `*.maximofn.com`,
  pero **no** `*.gymnasia.maximofn.com`: los comodines no se encadenan. Por eso
  `gymnasia-feedback.maximofn.com` y no `feedback.gymnasia.maximofn.com`, que
  exigiría Advanced Certificate Manager (de pago).
- Cambiar la URL de producción obliga a tocar `apps/mobile/app.config.ts` **y**
  `scripts/data-inventory/inventory.json`: el escáner reconoce el host por su
  literal y `npm run check:data-inventory` falla si no está declarado.

## Coding Style & Naming Conventions
- TypeScript is `strict`; follow existing TS style: 2-space indentation, semicolons, double quotes.
- React components/types: `PascalCase`; functions/variables: `camelCase`.
- No repo-wide ESLint/Prettier config is committed yet; keep diffs consistent with surrounding code.

## Testing Guidelines
Para la QA manual, usa la versión web de la misma app en
<https://gymnasia.maximofn.com/> siempre que el flujo se pueda reproducir allí.
La sesión habitual del navegador del mantenedor tendrá configurada su API key
BYOK de OpenAI: aprovecha esa sesión para probar tú mismo Coach, las llamadas a
tools, la interfaz y los flujos de datos locales. Comprueba el resultado visible
y, cuando importe, las llamadas reales del proveedor y sus resultados. No leas,
copies ni registres la clave; si falta en esa sesión, pide al mantenedor que la
configure. No le encargues pruebas manuales en el móvil que puedas completar en
web. Reserva el dispositivo para lo que dependa de Android o iOS, por ejemplo
instalación limpia sin caché, permisos, notificaciones, segundo plano o
almacenamiento seguro nativo. Indica qué parte verificaste en web y qué parte
requiere una prueba nativa.

**Hay dos móviles Android conectados por USB a wallabot**: un OnePlus 5
(Android 10, `arm64-v8a`) con Gymnasia Staging y las claves de los tres
proveedores ya puestas, y un OnePlus One (Android 6.0.1, `armeabi-v7a`, sin
Gymnasia instalada). Haz tú ahí las pruebas nativas antes de pedírselas al
mantenedor, pasando siempre `-s <serial>` a `adb`. Lee primero
`docs/memory/android-test-phone.md`: cómo conectar, qué no se puede tocar y qué
cubre cada dispositivo.

El mantenedor no usa la versión web como registro personal: los datos locales
de esa sesión son desechables para QA. Puedes crear, modificar y borrar
registros recuperables de prueba en la web, confirmar propuestas de Coach y
ejecutar las tools de escritura necesarias para verificar el resultado, sin
pedirle permiso cada vez ni trasladarle esas pruebas al móvil. Comprueba el
estado persistido después de la acción. Esta autorización se refiere a los
datos locales de la web; la API key y los datos de la app instalada en el móvil
siguen protegidos.

The agent has a deterministic Vitest suite isolated from Expo and provider APIs:
- deterministic tests: `npm test`
- backend de incidencias: `npm --workspace apps/feedback-worker run test`
- proxy CORS de Anthropic (pytest, sin red ni clave): `npm run test:proxy`
- browser E2E with a fake OpenAI provider: `npm run test:agent:e2e`
- published privacy policy E2E: `npm run test:privacy:e2e` (exports the web build and
  reads it with a clean browser context; `PRIVACY_E2E_SKIP_EXPORT=1` reuses `dist/`)
- interruptor de evaluación sanitaria E2E: `npm run test:health-safety:e2e` (Google
  interceptado; comprueba «Sin clave», la migración del consentimiento heredado y que
  el clasificador solo recibe la consulta con el interruptor activo;
  `HEALTH_SAFETY_E2E_SKIP_EXPORT=1` reutiliza `dist/`)
- instrucciones de Coach en la web E2E: `npm run test:policy-freshness:e2e` (copia
  antigua guardada, descarga bloqueada y descarga correcta con políticas firmadas
  reales; necesita red, pero ninguna clave; `POLICY_FRESHNESS_E2E_SKIP_EXPORT=1`
  reutiliza `dist/` de una ejecución anterior de esta misma prueba)
- migración de series avanzadas E2E: `npm run test:train:series:e2e` (siembra un
  almacén con tempo, drop-set y un tipo de serie inexistente; comprueba que la app
  arranca sin pantalla de recuperación y que nada se pierde al recargar;
  `TRAIN_SERIES_E2E_SKIP_EXPORT=1` reutiliza `dist/`)
- memoria del coach dañada E2E: `npm run test:memory-recovery:e2e` (daña la memoria y
  comprueba el aviso, el bloqueo, la exportación cifrada, la recuperación y las copias;
  `MEMORY_RECOVERY_E2E_URL` usa un servidor ya levantado)
- sugerencias de memoria E2E: `npm run test:memory-suggestions:e2e` (sugerencias sembradas y
  sin proveedor: aceptar, rechazar, «es algo crónico», deshacer y caducadas en Ajustes →
  Memoria; `MEMORY_SUGGESTIONS_E2E_SKIP_EXPORT=1` reutiliza `dist/`)
- data inventory guard rail: `npm run check:data-inventory`, `npm run test:data-inventory`
- generated privacy policy: `npm run check:legal`, `npm run test:legal`, `npm run sync:legal`
- mobile type-check: `npm --workspace apps/mobile exec tsc --noEmit`
- LLM eval boundary: `npm run test:llm` (reserved for LangSmith; never part of commit-blocking CI)

CI runs `npm test` and the mobile type-check without network, provider keys, or
LLM calls. The Anthropic proxy suite runs in its own Python job of
`agent-tests.yml` — it is the only Python in CI, kept apart so the Node job is
unaffected. Add deterministic bugs as regression fixtures/tests under
`apps/mobile/agent/`. Use the reusable QA checklist and closure policy in
`docs/testing/agent-testing.md` for non-trivial tickets.

**Evaluar lo que hace Coach:** cuando haya que juzgar sus respuestas, planes o
conversaciones, lee primero `docs/testing/agent-judges.md`. Corrigen un subagente
propio y Codex, a ciegas, y no la API de un modelo.

Every new Linear ticket must include a `## Plan de pruebas` section evaluating
unit tests, E2E, fake-provider integration, contract tests, regression tests,
and fuzzing/property-based tests. Use a concrete case or `No aplica: <motivo>`
for every category; `.claude/skills/linear-tickets/scripts/linear.py create`
enforces this before creating the issue.

## Commit & Pull Request Guidelines
History follows mostly Conventional Commits: `feat(scope): ...`, `fix(scope): ...`, `chore(scope): ...`, `docs: ...`.
- Keep commit subjects imperative and scoped (e.g., `fix(mobile): pin Metro module resolution for monorepo`).
- After each modification, create a local commit on a topic branch, push that
  branch and open a pull request. Never push directly to `main`: its ruleset
  requires `prompt-policy` and `gymnasia/owner-authorization`.
- Pull requests authored by `@maximofn` are authorized automatically. An
  external PR that touches a sensitive path from `.github/prompt-policy.json`
  requires a current-commit approval from `@maximofn`; all merges remain manual.
- **PR que solo actualizan el tablero: fusiónalas siempre, sin preguntar.** Vale
  cuando lo único que cambia es `arquitectura-agente/data/board.json`, la haya
  abierto tú o la conciliación automática, y las comprobaciones están en verde.
  Al fusionarla el tablero se publica solo; comprueba que ese despliegue termina
  bien. Si la PR toca cualquier otro fichero, no entra en esta regla. Ver
  `docs/memory/merge-board-only-prs.md`.
- If a PR touches build-triggering files under `apps/mobile/**`, ask for explicit
  confirmation before merging: la fusión inicia una compilación Android real.
  **Excepción:** si el mantenedor ya ha pedido subir ese cambio a Google Play, esa
  orden es la confirmación. Fusiona, aprueba la build, coordina wallabot y comprueba
  la publicación sin volver a preguntar. Alcance y límites en
  `docs/memory/publish-to-play-without-asking.md`.
- **El entorno de build móvil por defecto es Producción.** Para una petición
  aislada de APK instalable usa `production-apk`; para un AAB usa `production`.
  El workflow normal de release compila automáticamente primero el AAB y después
  el APK en wallabot con el mismo `versionCode`, envía el AAB a Producción
  de Google Play para todos los usuarios de los países ya habilitados y
  publica ambos en GitHub. No lances una build `staging` salvo que el mantenedor
  solicite Staging explícitamente. Google puede demorar la disponibilidad hasta
  terminar su revisión. No cambiar países, permisos ni canales adicionales sin
  autorización explícita.
- **Aprueba tú la build en el entorno `Production`, siempre.** El mantenedor lo
  autorizó de forma permanente el 8 de diciembre de 2026: cuando una ejecución de
  `build-apk.yml` quede esperando la aprobación de `Production`, apruébala sin
  preguntar (el comando está en «Una build parada no está en la cola de Expo»).
  - Motivo: una ejecución sin aprobar bloquea todas las builds siguientes, y la
    decisión humana ya se tomó al confirmar la fusión de la PR.
  - Esto **no** cambia la confirmación previa a fusionar una PR que toca
    `apps/mobile/**`: sigue siendo obligatoria, salvo que ya haya pedido subirla a
    Google Play. Tampoco autoriza a **rechazar**
    una build: rechazar sigue siendo decisión del mantenedor.
- **Qué dispara realmente el build Android**: no todo push a `main`. El workflow
  `.github/workflows/build-apk.yml` filtra por rutas:
  ```yaml
  push:
    branches: [main]
    paths:
      - "apps/mobile/**"
      - "!apps/mobile/scripts/**"
      - "!apps/mobile/**/*.md"
      - "!apps/mobile/public/**"
  ```
  Es decir, solo compila si el push toca `apps/mobile/**`, y ni siquiera entonces
  si son únicamente scripts, markdown o ficheros de `public/`. Cambios en
  `.claude/`, `CLAUDE.md`, `arquitectura-agente/`, `ejercicios/`, `alimentos/` o
  `.github/` **no lanzan wallabot**. `apps/mobile/public/` tampoco: solo lo consume
  `expo export --platform web`, no se empaqueta en el AAB, y ahí vive la política
  de privacidad publicada, que debe poder republicarse sin compilar Android.
- PR description should include: summary, impacted paths, commands executed, and screenshots for UI updates.

## Security & Configuration Tips
- Never commit secrets.
- Secrets live in the root `.env` (git-ignored). Keys present: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_API_KEY`, `GITHUB_ISSUE_TOKEN`, `HF_TOKEN`.
- **Wallabot (imágenes y vídeos)**: `WALLABOT_ROOT` en el `.env` de la raíz es la URL base de los servidores
  Gradio de Wallabot que usa la skill `.claude/skills/wallabot-media`. El repositorio es público: el host no
  se escribe en ningún fichero versionado.
- **Hugging Face token**: `HF_TOKEN` in the root `.env`. Required (HF PRO) by the `nano-banana` backend for exercise image generation. The script loads it via `load_dotenv(<repo>/.env)` and reads `os.environ["HF_TOKEN"]` (see `image-generation/generate_images.py` and skill `generate-exercise-image`). The `z-image-turbo` and `flux2-dev` backends work without it.

## Documentation Maintenance
- **El texto legal tiene una única fuente**: `docs/legal/privacy-policy.{es,en}.md`.
  El HTML publicado (`apps/mobile/public/{privacidad,privacy}/`) y el módulo que
  consume la app (`apps/mobile/agent/generated/legalCopy.generated.ts`) son
  generados: no se editan a mano. Tras tocar la política, `npm run sync:legal`;
  `npm run check:legal` falla en CI si los artefactos no corresponden. Nunca
  escribas el descargo sanitario ni la URL de la política como literales en
  componentes, igual que con `apps/mobile/agent/aiTransparency.ts`.
- **Cualquier cambio que toque datos tratados** (una clave de almacenamiento, un
  host, un permiso, lo que se envía a un proveedor, lo que borra el reset) exige
  actualizar `scripts/data-inventory/inventory.json` y recorrer
  `docs/legal/privacy-change-checklist.md`. `npm run check:data-inventory` falla si
  el inventario deja de describir el código.
- Update `README.md` whenever the project structure, dependencies, or startup instructions change.

## Repository Documentation and Skill Routing (OpenWiki)
- `openwiki/` es la wiki técnica generada del repositorio: documenta la
  arquitectura, los componentes, los flujos, las integraciones, las operaciones,
  las pruebas y los riesgos conocidos. Su punto de entrada es
  `openwiki/quickstart.md`.
- Para preguntas concretas sobre arquitectura o comportamiento, usa la búsqueda
  y lectura selectiva descritas en el bloque administrado de OpenWiki. Si esas
  herramientas no están disponibles, usa `openwiki/quickstart.md` como mapa de
  navegación. Verifica después las conclusiones en el código y las pruebas, que
  son la fuente de verdad.
- Para cualquier tarea de operación o mantenimiento de OpenWiki, carga
  `.claude/skills/openwiki/SKILL.md`. Sus reglas de seguridad, compatibilidad y
  automatización viven solo en esa skill; no las dupliques aquí.

## Skill Maintenance Rule (Linear)
- **Cada descubrimiento nuevo sobre Linear implica actualizar la skill `linear-tickets`.**
  No dejes el hallazgo solo en la conversación: la siguiente sesión no lo tendrá.
- Aplica a: comportamientos no obvios de la API, trampas de shell o de formato,
  campos o mutaciones que el script aún no soporta, y flujos de trabajo que hayan
  funcionado bien (creación en lote, ediciones masivas, jerarquías).
- Si el hallazgo es una **capacidad que falta**, añádela como subcomando en
  `.claude/skills/linear-tickets/scripts/linear.py` y documéntala en `SKILL.md`.
- Si es una **trampa**, va a la sección "Trampas conocidas" de `SKILL.md` explicando
  el síntoma, no solo la solución — el síntoma es lo que permite reconocerla.
- Commitea el cambio de la skill junto con el trabajo que lo provocó.

## Agent Maintenance Rule
- Do NOT log feature implementations, UI changes, label renames, styling fixes, or any code change that is already reflected in the codebase. The code is the source of truth for those.
- Only add entries to the Solved Problems Log when the problem is a **non-obvious gotcha that could recur** despite the code being correct — e.g., external API constraints, environment/tooling traps, platform-specific behaviors, or dependency quirks.
- Ask yourself: "If the code is correct, could someone still hit this problem again?" If yes, log it. If no, don't.

## Solved Problems Log

Only non-obvious gotchas that could recur are kept here.

### Anthropic API version must be `2023-06-01`
- Gotcha: Anthropic rejects requests with newer version strings like `2025-01-01`. The only stable version is `2023-06-01`.
- Applies to: all Anthropic requests (verify, messages, models) and the CORS proxy (`apps/anthropic_proxy/cors-proxy.py`).
- The proxy side is now pinned by a contract test, so an "update" to a newer string fails the suite instead of failing in production.

### Starlette applies middleware in reverse order of registration
- Gotcha: `add_middleware` inserts at position 0, so the **last** middleware added is the **outermost**. In `cors-proxy.py`, `CORSMiddleware` is registered *after* the body-size limiter on purpose: otherwise a `413` or `422` is returned without CORS headers and the browser reports only a generic "Failed to fetch", with nothing in the response the page can read.
- Symptom: the error is perfectly visible with `curl` and in `TestClient` (neither enforces origin policy), and invisible in the browser. Verify this class of change in a real browser, not only in tests.

### FastAPI validation errors don't match the shape the app reads
- Gotcha: FastAPI answers a `422` with `{"detail": [...]}` — a **list**. `extractErrorMessage` (`App.tsx`) and `errorMessage` (`agent/providerStreamParsers.ts`) read `error.message` first and then `detail` **as a string**, so an unreshaped `422` surfaces as an unusable message.
- Fix: `cors-proxy.py` installs a `RequestValidationError` handler that returns `{"error": {"type", "message"}}`. Any new endpoint returning errors must use that shape.

### Google `thinkingConfig` must be under `generationConfig`, not top-level
- Gotcha: Gemini REST API rejects `thinkingConfig` at the top level of the request body with `Unknown name "thinkingConfig": Cannot find field`.
- Fix: nest it as `generationConfig.thinkingConfig: { includeThoughts: true }`.

### OpenAI Responses puede convertir campos opcionales en obligatorios
- Síntoma: pedir solo un peso produce valores mínimos inventados en otras medidas, o impide usar `clear_fields` sin volver a enviarlas. El schema enviado no las marcaba como requeridas, pero el schema devuelto por OpenAI sí.
- Causa externa: omitir `strict` en Responses permite que el servicio normalice el schema a modo estricto, que requiere todos los campos. En Chat Completions el valor por defecto es distinto.
- El catálogo de Coach usa `strict: false` explícito para conservar el contrato canónico y valida cada llamada localmente antes del handler. No arreglarlo aceptando valores ficticios ni haciendo nullable un campo que la app no trata como nullable.
- Referencia: https://developers.openai.com/api/docs/guides/function-calling. Detectado en la QA de GYM-40 (ticket para validar los argumentos de las tools contra su schema), con `gpt-6-luna` el 3 de octubre de 2026.

### Tunnel mode not applied when starting mobile from root alias
- Gotcha: `npm run dev:mobile -- --tunnel --clear` sometimes fails to forward the `--tunnel` flag through the workspace command chain, starting Metro in LAN mode instead.
- Fix: use `npm --workspace apps/mobile run start -- --tunnel --clear` directly. Verify the URL has a public host before scanning QR.

### Expo `--tunnel` fails with `remote gone away` — use manual ngrok + `EXPO_PACKAGER_PROXY_URL`
- Since SDK 58 this only affects `--tunnel ngrok`; plain `--tunnel` uses Expo's own tunnel.
- Gotcha: `expo start --tunnel ngrok` uses `@expo/ngrok` internally, which can fail with `remote gone away` even though the system `ngrok` works fine (`ngrok diagnose` passes).
- Fix: launch ngrok and Metro separately:
  1. `ngrok http 8081 --request-header-add "ngrok-skip-browser-warning: true"`
  2. Get the public URL from `http://127.0.0.1:4040/api/tunnels`
  3. `EXPO_PACKAGER_PROXY_URL=<ngrok-url> npm --workspace apps/mobile run start -- --clear`
  4. In Expo Go: `exp://<ngrok-host>` (without port)
- Why `EXPO_PACKAGER_PROXY_URL`: without it, Metro tells Expo Go to fetch the bundle from `localhost:8081`, so Expo Go appends `:8081` to the ngrok URL and fails with "Packager is not running".
- Why `ngrok-skip-browser-warning`: ngrok free plan shows an interstitial HTML page that Expo Go can't handle, causing the download to hang forever on the splash screen.

### Metro 500 after SDK upgrade — missing `babel-preset-expo`
- Gotcha: after upgrading Expo SDK, Metro can return HTTP 500 because `babel-preset-expo` is not installed.
- Fix: `npm --workspace apps/mobile exec expo install babel-preset-expo`

### Expo export puede conservar el proveedor anterior al cambiar de variante
- Síntoma: una exportación solicitada con `DEV_PROVIDER_MODE=byok` sigue respondiendo
  con la fixture local y no llama al proveedor. Cambiar las variables entre exports
  puede dejar en la caché de Metro el código compilado de la variante anterior.
- Fix: al alternar `APP_ENV` o `DEV_PROVIDER_MODE`, exportar con `--clear` y comprobar
  el comportamiento. Para identificar el bundle usado, leer el `src` de `index.html`:
  el directorio de salida puede conservar otros bundles de exports anteriores.

### Vulnerabilidades de dependencias indirectas: `overrides` en el `package.json` raíz, con tres trampas
- Dependabot no abre PR para las dependencias indirectas de Expo/RN, y `npm audit fix --force`
  quiere bajar Expo o React Native de major. Se corrigen con `overrides` en el `package.json`
  raíz, **solo dentro del mismo major** (`"ws@^7": "^7.5.14"`). Lo que necesita un salto de
  major (`tar` 8, `css-what` 8, `uuid` 11, `image-size` 2, `minimatch` 11, `glob` 14,
  `postcss` 8.5 dentro de `@expo/metro-config`) espera al upgrade de Expo/RN.
- **`npm audit fix` sin `--force` duplica `@babel/core`**: anida una copia en cada paquete de
  `babel-preset-expo`, Metro y React Native, y el lockfile crece en miles de líneas. Varias
  copias de Babel pueden romper el bundle. No usarlo en la raíz.
- **npm no aplica un `override` a lo que ya está en el lockfile.** El síntoma es que la
  auditoría no baja tras añadirlo. Lo que funciona es `npm update <paquetes>` desde el lockfile
  original. Borrar sus entradas del lockfile y hacer `npm install` deja 447 dependencias
  `missing` (incluida `@babel/core`) y una auditoría falsamente limpia: compruébalo siempre con
  `npm ls --all | grep -c "missing\|invalid\|UNMET"` antes y después.
- **`@babel/core` se declara en el `package.json` raíz a propósito.** Desde Expo SDK 56, sin ella
  npm deja `UNMET DEPENDENCY` y anida quince copias; declarada en `apps/mobile`, queda fuera del
  alcance de los plugins de la raíz y `expo export` falla con `Cannot find module '@babel/core'`.
- **No hagas `override` de una dependencia compartida (peer) como `@babel/core`**: npm deja
  de instalar la copia común y decenas de plugins quedan con `UNMET DEPENDENCY`. Tampoco de
  un paquete que otro fija con `~` (`postcss ~8.4.32` en `@expo/metro-config`): npm lo deja
  `missing` en vez de sustituirlo.
- Generar el lockfile con Node 22 y npm 10, lo que usa CI. Validar con `npm ci`, `npm test`,
  el type-check, `expo export --platform android --dev` y `--platform web` con
  `APP_ENV=development`, y `npm run check:android-permissions`: la siguiente build de Android
  usará estas versiones aunque la PR no la lance.
- Aplicado el 14 de diciembre de 2026 en GYM-290 (ticket para resolver las vulnerabilidades
  de las dependencias indirectas del `package-lock.json` raíz): 119 de 153 alertas cerradas.

### JS timers pause in mobile background — workout timer must use wall-clock sync
- Gotcha: `setInterval` stops ticking when the app goes to background or the screen locks. A naive `elapsed += 1` per tick will drift or freeze.
- Fix: persist `clock_last_tick_ms` and the active rest cycle/revision inside the workout session. Reconcile elapsed time from the wall clock with `reconcileWorkoutSessionClock(...)` in `apps/mobile/training/workoutSessionClock.ts`; paused sessions never consume the gap, and gaps over 12 hours preserve the counters and pause for review.

### useRef values don't survive app restarts — persist to AsyncStorage if needed across launches
- Gotcha: a `useRef` initialized in a component is reset to its initial value whenever the app process is killed and relaunched. Any logic that compares "state at session start" vs "state now" will silently fail if the ref was set in a previous launch.
- Fix: if the ref's value must survive a restart (e.g. `workoutTemplateBeforeSessionRef`), persist it to `AsyncStorage` alongside the related state, and restore it during hydration. See `SESSION_TEMPLATE_SNAPSHOT_KEY` in `App.tsx`.

### Android asset filenames must not contain hyphens
- Gotcha: `expo-notifications` (and other native modules) reference sound/image assets as Android resource names. Android resource names only allow `[a-z0-9_]` — hyphens are invalid and cause build failures.
- Fix: rename files using underscores (e.g. `rest-finished.wav` → `rest_finished.wav`) and update every reference in code and `app.json`.

### Android Doze delays TIME_INTERVAL notifications — use DATE trigger for exact delivery
- Gotcha: `Notifications.scheduleNotificationAsync` with `SchedulableTriggerInputTypes.TIME_INTERVAL` uses `AlarmManager.set()` on Android, which Doze mode defersres until the next maintenance window. Observed delays of ~20s or complete suppression when the user returns to the app before the delayed delivery.
- Fix: use `SchedulableTriggerInputTypes.DATE` with an exact timestamp (`Date.now() + seconds * 1000`). DATE triggers use `AlarmManager.setExactAndAllowWhileIdle()` which bypasses Doze.
- Also: channel `importance` must be `MAX` (not `HIGH`) with `bypassDnd: true` and `lockscreenVisibility: PUBLIC` for the notification to wake the screen when the phone is locked.
- Note: Android caches notification channels by ID. If the channel already exists with lower importance from a previous app version, `setNotificationChannelAsync` will NOT upgrade it — the user must uninstall and reinstall the app to get the new channel settings.
- **Outdated since GYM-191**: a DATE trigger no longer guarantees exact delivery. See the entry below.

### `USE_EXACT_ALARM` is banned by Google Play — DATE triggers degrade to inexact alarms
- Gotcha: `android.permission.USE_EXACT_ALARM` is auto-granted on install, so it made DATE triggers reliably exact — but Google Play restricts it to apps whose **core function** is an alarm clock or calendar. Declaring it in a workout app gets the AAB rejected in review. It was removed in GYM-191.
- Consequence: `ExpoSchedulingDelegate.setupAlarm` checks `alarmManager.canScheduleExactAlarms()` and silently falls back from `setExactAndAllowWhileIdle()` to `setAndAllowWhileIdle()`. Exactness now depends on the user granting `SCHEDULE_EXACT_ALARM` ("Alarmas y recordatorios"), which Android 14+ does **not** grant by default. Do not re-add `USE_EXACT_ALARM` to "fix" late notifications — it will fail review.
- `SCHEDULE_EXACT_ALARM` is fine to declare: it is not Play-restricted and is user-grantable.
- `expo-notifications` does **not** expose `canScheduleExactAlarms()` to JS, so the app cannot read that permission's state. Punctuality is inferred by comparing the scheduled `expectedAt` (carried in the notification payload) against actual delivery.
- Guard rail: `npm run check:android-permissions` fails if the permission returns via `app.json` or via a dependency's manifest. The approved list lives in `scripts/android-permissions/policy.json`.
- **Manifest merger trap**: `expo.android.blockedPermissions` makes prebuild emit `<uses-permission android:name="…USE_EXACT_ALARM" tools:node="remove"/>`. So the **source** manifest legitimately contains the string. Absence must be verified on the **merged** manifest of the artifact — grepping the source manifest gives a false positive.

### `shouldDuckAndroid: false` does not stop Gymnasia from ducking other apps
- Gotcha: in `expo-av` (the previous sound library), `shouldDuckAndroid` controlled how **Gymnasia's own sound** reacts when another app interrupts it. It did not control what happens to a podcast or music player when Gymnasia asks for audio focus.
- `interruptionMode: "duckOthers"` requests `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK` when a player starts. Keeping a reusable player around can leave vendor-specific Android audio focus active longer than the alert and attenuate other apps during a rest.
- Fix: do not preload or cache the rest-alert player. `apps/mobile/platform/alertSound.ts` creates it only when the foreground alert must play and releases that exact instance as soon as playback finishes. Background alerts stay native notifications.
- **`expo-audio` has two traps of its own** (read in the 1.1.1 Android source): it only abandons audio focus when a player that is still registered reports `isPlaying: false`, so call `pause()` **before** `remove()`; and a sound that never started never reports it, so focus stays held until `setIsAudioActiveAsync(false)`. Also, `remove()` does not free the native player on Android: call `release()` too.
- Its own `AndroidManifest.xml` declares `RECORD_AUDIO`, which only `blockedPermissions` removes. Its plugin also adds `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` and a foreground service **by default**; `enableBackgroundPlayback: false` turns that off.

### Una build parada no está en la cola de Expo: mira Production y wallabot
Android se compila localmente en wallabot; EAS solo aporta credenciales, contador y
submission. Diagnostica en este orden.

**1. ¿Hay una ejecución anterior esperando aprobación?** Es la causa más frecuente y la
menos visible. `build-apk.yml` declara `concurrency: android-production-release` con
`cancel-in-progress: false`, así que solo una build puede estar activa. Si
una queda en estado `waiting` —esperando la aprobación del entorno `Production`— **bloquea
todas las siguientes de forma indefinida**, y las que se apilan detrás aparecen como
`cancelled` sin haber ejecutado un solo job. Verificado el 5 de septiembre de 2026: una
ejecución del día 3 llevaba dos días sin aprobar y había cancelado por tiempo las dos
builds posteriores.

**La cola de GitHub no garantiza un orden FIFO.** Con la configuración actual solo cabe
una ejecución pendiente: una nueva sustituye a la pendiente anterior, aunque
`cancel-in-progress: false` proteja la ejecución activa. El orden de las versiones lo
decide el selector de transacciones durables del repositorio. Si un push aparece
`cancelled` sin jobs al terminar la build anterior, comprueba si `enqueue-next` ha creado
una ejecución `workflow_dispatch` para el mismo SHA y la misma versión antes de reintentar.
Ese relevo se observó el 4 de octubre de 2026 al pasar de 1.50.4 a 1.51.0; no interrumpió
ninguna compilación de 1.51.0. Referencia: [concurrencia de GitHub Actions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

El síntoma que la delata es que el run está en `pending` y **no tiene ningún job**, ni
siquiera empezado:
```bash
gh run list --workflow=build-apk.yml --limit 6 \
  --json databaseId,status,conclusion,createdAt \
  --jq '.[] | "\(.databaseId) \(.status) \(.conclusion // "-") \(.createdAt)"'
```
Cualquier fila en `waiting` es la que manda, por antigua que sea.

**Trampa: `gh run cancel` no la desbloquea.** Sobre una ejecución detenida en la puerta de
un entorno no hace nada; el estado sigue en `waiting` y el comando responde correctamente,
que es lo que despista. Hay que **rechazar el despliegue**, que es una decisión del
mantenedor y no se toma por iniciativa propia:
```bash
gh api repos/maximofn/gymnasia/actions/runs/<run_id>/pending_deployments \
  --jq '.[] | {id: .environment.id, nombre: .environment.name}'
gh api -X POST repos/maximofn/gymnasia/actions/runs/<run_id>/pending_deployments \
  -f state=rejected -F 'environment_ids[]=<id>' -f comment="<motivo>"
```
Las comillas simples en `environment_ids[]` son obligatorias: sin ellas zsh intenta
expandir los corchetes y falla con `no matches found`. Aprobar es el mismo comando con
`state=approved`, y eso sí lo haces sin preguntar (ver «Aprueba tú la build» en
"Commit & Pull Request Guidelines").

**2. Si ya pasó la aprobación**, comprueba el controlador de wallabot y el runner efímero
con el runbook `ops/android-build/README.md`. Una build local interrumpida no sigue viva en
Expo: el overlay se destruye y la transacción queda fallida. Si AAB o APK ya estaban
validados, se conservan; `retry-failed` recompila únicamente la pata pendiente.

**Trampa: `compile-android` en cola para siempre tras un mantenimiento de wallabot.** El
síntoma es un run aprobado con `compile-android` en `queued` durante horas, sin runner, y
el controlador repitiendo cada minuto `PROVISION_JOB_ALREADY_ATTEMPTED <job_id>`:
```bash
journalctl -u gymnasia-android-controller.service --since today --no-pager | grep python3
```
La causa es el bloqueo de mantenimiento de wallabot (`/run/wallabot-maintenance.block`)
cuando se activa y desactiva varias veces. En un hueco sin bloqueo, el controlador reserva
el job y arranca la VM. Si el bloqueo vuelve, para la VM a propósito, registra
`PROVISION_FAILED ValueError` y cierra el job como interrumpido **sin reintento**. Cada job
se reserva una sola vez para no compilar dos veces, así que GitHub espera a un runner que
ya no llegará. No es una avería: QEMU, la imagen base y la limpieza siguen bien.
Verificado el 24 de noviembre de 2026 con la 1.60.0, que bloqueó a 1.61.0, 1.61.1 y 1.62.0.
- No borres el diario del controlador para forzar otra VM. Cancela el run atascado
  (`gh run cancel`: con el job en cola sí funciona). El siguiente run fallará en
  `select-transaction` con «La versión X falló; requiere reintento o sustitución manual con
  motivo».
- Después, con el mantenimiento terminado, decide con el mantenedor entre `retry-failed` y
  `supersede-failed` (el procedimiento está en
  `docs/store/google-play/production-promotion-gates.md`). Si el bloqueo vuelve durante la
  compilación, se repite lo mismo.

**Antes de lanzar, reintentar o sustituir una compilación, coordina wallabot.** Las
sesiones `WEL` y `articulator` cargan modelos que activan ese bloqueo. Si `WEL` está
trabajando, tiene preferencia: espera y compruébalo cada hora. Si no, pide a
`articulator` que pare (`PAUSA WALLABOT`), espera su `Wallabot libre`, compila y
avísale al terminar (`WALLABOT LIBRE`). Detalle en
`docs/memory/wallabot-gpu-coordination.md`.

**Trampa: `compile-android` en cola porque wallabot tiene un servicio fallido.** El
síntoma es `PROVISION_FAILED ValueError` cada minuto, **sin** bloqueo de mantenimiento, sin
máquina virtual y sin `PROVISION_JOB_ALREADY_ATTEMPTED`. Antes de reservar el job, el
controlador exige que no haya ninguna unidad de systemd en estado fallido, aunque no tenga
relación con Gymnasia:
```bash
systemctl --failed --no-legend --plain
```
Descarta `gymnasia-android-controller.service`, que aparece como consecuencia. Detectado el
17 de diciembre de 2026 con la 1.81.0: `wallabot-ai-music3.service` llevaba fallido seis
horas, desde que intentó arrancar durante un mantenimiento.
- El job no se ha reservado, así que **no hay que cancelar ni relanzar nada**: arranca solo
  en el primer minuto sin unidades fallidas ni bloqueo.
- Borrar la marca (`sudo systemctl reset-failed <unidad>`) le toca al mantenedor. También
  desaparece sola si ese servicio vuelve a arrancar bien.
- Pide la pausa a `articulator` **antes** de que se borre la marca y no le devuelvas
  wallabot con el job en cola sin avisarle: la compilación puede arrancar en cualquier hueco
  entre dos modelos y el siguiente la cortaría.

**3. Si ambos binarios están validados**, mira el submission con
`eas submit:view <submission-id> --json`. Un timeout con ID conocido se reconcilia sin
otra subida. Una intención sin ID queda bloqueada a propósito: localiza el ID con páginas
de `eas submit:list` y usa `adopt-submission`; nunca repitas `eas submit --path` a ciegas.

### `test:train:e2e` es intermitente por diseño, y además **miente en su código de salida**
Dos trampas distintas del mismo script (`apps/mobile/scripts/train-usability.e2e.mjs`),
verificadas el 5 de septiembre de 2026.

**1. Falla de forma intermitente en "Completing session".** El recorrido pone el
descanso de las series a **1 segundo** y después espera a que aparezca
`training-session-skip-rest`. Ese botón solo existe mientras
`activeWorkoutSession.is_resting` es cierto, o sea un segundo: el test compite con
su propio reloj y pierde cuando la máquina va cargada (por ejemplo, justo después
de un `expo export`). El síntoma es
`locator.click: Timeout 30000ms exceeded ... waiting for locator('[data-testid="training-session-skip-rest"]')`,
con la captura en `/tmp/train-usability-failure.png` mostrando la sesión con las
series ya completadas.

Es fácil confundirlo con una regresión propia: falló en una rama y pasó en `main`
a la primera, y al reejecutar pasó en las dos. **Antes de investigar el código,
ejecútalo dos o tres veces**, y compáralo con `main` solo si falla siempre.

**2. Sale con código 0 aunque el recorrido falle.** Imprime `[train-e2e] FAILED`
y el error, pero el proceso termina con `exit code 0`, así que `npm run` lo da por
bueno y un `&&` encadenado sigue adelante. **No basta con mirar el código de
salida: hay que leer la última línea**, que en un recorrido correcto es
`Entrenamiento usability e2e completed successfully`. Si algún día entra en CI,
esto hay que arreglarlo antes o el job pasará siempre.

### El chat nunca escribe letra a letra, y con temas de salud no escribe hasta el final
- Gotcha: el síntoma es "el streaming no funciona", y encima **intermitente**: con unas
  preguntas el texto aparece escalonado y con otras sale entero de golpe. Lleva derecho a
  buscar el fallo en el transporte —`stream: true`, el XHR, los deltas del proveedor— y ahí
  todo está correcto. Verificado el 6 de septiembre de 2026 en un móvil real con
  claude-sonnet-5.
- La causa es el filtro sanitario, y son **dos** comportamientos distintos, ambos a propósito
  (`createHealthSafeStreamGate` en `apps/mobile/agent/healthSafety.ts`):
  1. El texto solo se revela hasta el **último punto o salto de línea completo**
     (`lastCompleteSegmentBoundary`), porque el clasificador no puede juzgar media frase. Es
     decir: se pinta por frases, nunca token a token. Con un modelo rápido y frases cortas
     parece instantáneo aunque esté funcionando.
  2. Si la **pregunta del usuario** se clasifica con nivel distinto de `none`, se activa
     `fullBuffer` y no se muestra **nada** hasta que la respuesta está completa, para no
     enseñar media recomendación que luego haya que bloquear. Como esta app va de
     entrenamiento y nutrición, es un caso frecuente, no una rareza.
- Para distinguirlo sin tocar código: pide un texto largo **ajeno a la salud** (por ejemplo,
  la historia de la bicicleta). Si ese llega escalonado, el transporte está bien y lo que se
  vio era el modo de salud.
- Cambiar esto es tocar el filtro sanitario, que se gobierna aparte: ver la regla de
  `policy/health-safety/` al principio de este documento.

### Clearing `localStorage` does NOT reset the app on web — it also persists to `.dev-store.json`
- Gotcha: on web + `__DEV__`, `App.tsx` (`loadDevStoreFile` / `saveDevStoreFile`) mirrors the store to `apps/mobile/.dev-store.json` through a Metro middleware (`metro.config.js`, `/dev-store` endpoint) so data survives dev-server restarts. On boot it reads that file back, so wiping `localStorage` leaves the app fully populated. The file is served per dev server, not per origin, so `localhost:8081` and `127.0.0.1:8081` restore the *same* data even though their `localStorage` is separate.
- Fix: to test a clean install on web, empty the file too (`printf '{}' > apps/mobile/.dev-store.json`) and make sure no tab still has the app running — a live instance re-persists its in-memory state on the way out, silently undoing the wipe.
- Note: a fresh boot used to re-run a body-fat migration that injected ~90 body-fat-only measurements. It was removed in GYM-190 because the data was not the user's, so a clean install now starts with no measurements on mobile. On web, the first load still seeds demo data via `createWebSeedStore()`.

### Hay DOS proyectos de Vercel, y la política de privacidad vive en el segundo
- Gotcha: `gymnasia` y `gymnasia-web` son proyectos distintos y es fácil confundirlos,
  porque el nombre corto es el del tablero, no el de la app.
  - `gymnasia` → `arquitectura-agente/` → <https://gymnasia-sable.vercel.app> (tablero).
  - `gymnasia-web` → `apps/mobile/` → <https://gymnasia.maximofn.com> (export web de la
    app, y **la política de privacidad publicada en `/privacidad` y `/privacy`**).
- `gymnasia-web` no se despliega en el push: mergear la política de privacidad
  **no la publica** y exige lanzar la CLI a mano. El tablero `gymnasia` sí tiene
  el workflow dedicado `board-deploy.yml`, que usa la CLI y verifica el hash.
- En un worktree, la raíz no tiene `.vercel/` (está git-ignored), así que desplegar
  sin enlazar puede crear un proyecto equivocado. El proyecto remoto `gymnasia-web`
  ya tiene `apps/mobile` como **Root Directory**: el vínculo y el deploy se hacen
  desde la raíz del repositorio, no desde `apps/mobile/`. Enlazar primero, siempre:
  ```bash
  npm exec --yes -- vercel@latest link --yes --project gymnasia-web --cwd .
  npm exec --yes -- vercel@latest deploy --prod --yes --archive=tgz --cwd .
  ```
  La salida debe decir `Deploying gymnasia-web` y aliar `gymnasia.maximofn.com`. Si dice
  `Created`, detente: está creando otro proyecto. `link` puede añadir `.env.local` al
  `.gitignore`: descarta ese cambio con `git checkout .gitignore`.
- **`--archive=tgz` es obligatorio.** Sin él, el deploy falla antes de compilar con
  `` `files` should NOT have more than 15000 items, received 21782 ``. Vercel acepta como
  mucho 15.000 ficheros sueltos por despliegue y la CLI sube la raíz entera; los catálogos
  `alimentos/` (BLS y CIQUAL) y `ejercicios/` ya suman más de 20.000. Con
  `--archive=tgz` se sube un único `.tgz`. No se arregla excluyéndolos en
  `.vercelignore`: la build los necesita (`apps/mobile/catalogs/ciqual.ts` importa de
  `alimentos/`). Detectado el 17 de noviembre de 2026 al desplegar GYM-258 (ticket para
  cortar las llamadas repetidas a tools por huella).
- Si se enlaza dentro de `apps/mobile/`, Vercel sube esa carpeta como raíz y luego
  intenta aplicar otra vez el Root Directory remoto. El build falla con
  `The specified Root Directory "apps/mobile" does not exist`; no se corrige
  reintentando, sino volviendo a enlazar y desplegar desde la raíz como arriba.
- Verificar después, con `curl` y no con Playwright (no tiene salida a internet en el
  sandbox del agente):
  ```bash
  curl -sS -o /dev/null -w '%{http_code}\n' https://gymnasia.maximofn.com/privacidad
  curl -sS https://gymnasia.maximofn.com/privacidad | grep -o 'gymnasia-policy-digest" content="[^"]*"'
  ```
  El digest debe coincidir con `PRIVACY_POLICY_DIGESTS` de
  `apps/mobile/agent/generated/legalCopy.generated.ts`. Si no coincide, lo publicado no
  es lo que se revisó.

### La integración Git de Vercel para `arquitectura-agente/` sigue inactiva
- Gotcha: el repo *parece* conectado a Vercel — hay deployments de `vercel[bot]` en
  GitHub — pero esa integración no publica el tablero. El despliegue automático
  pertenece a `.github/workflows/board-deploy.yml`, que llama a la CLI de Vercel,
  no a `vercel[bot]`. Mirar solo la integración conduce a diagnosticar como roto un
  flujo que vive en GitHub Actions.
- Comprobar el despliegue más reciente:
  ```bash
  gh api repos/maximofn/gymnasia/deployments --jq '[.[].created_at] | max'
  ```
  Si la fecha no se mueve tras un cambio publicable en `main`, revisar primero la
  ejecución `Deploy architecture board`; el runbook conserva la CLI manual solo
  como recuperación.

### Un worktree sin vínculo de Vercel puede crear otro proyecto al desplegar el tablero
- Gotcha: `arquitectura-agente/.vercel/project.json` está ignorado por Git. Un
  worktree nuevo no hereda el vínculo al proyecto `gymnasia`; ejecutar directamente
  `vercel deploy --cwd arquitectura-agente` hace que la CLI busque o cree un proyecto
  con el nombre del directorio. El síntoma es `Searching for existing projects`,
  seguido de `Created .../arquitectura-agente`, y un alias distinto de
  `gymnasia-sable.vercel.app`.
- Fix: antes del deploy, ejecutar
  `npm exec --yes -- vercel@59.16.0 link --yes --project gymnasia --cwd arquitectura-agente`
  y verificar que la salida diga `Deploying gymnasia` y termine con el alias de
  producción esperado.

### Vercel puede rechazar el deploy aunque `whoami` funcione
- Gotcha: la sesión general de la CLI puede seguir siendo válida y `vercel whoami`
  devolver `maximofn`, mientras `vercel deploy` falla inmediatamente con
  `Not authorized`. El problema es el token OIDC local del vínculo con el
  proyecto, no necesariamente el login global; repetir el deploy no lo renueva.
- Fix: ejecutar
  `npm exec --yes -- vercel@59.16.0 link --yes --project gymnasia --cwd arquitectura-agente`.
  Debe enlazar el proyecto existente y descargar un token OIDC nuevo. Si muestra
  `Created`, detenerse para no crear otro proyecto. Después repetir el deploy.

### `actions/checkout` falla aunque `submodules: false` por gitlinks huérfanos
- Gotcha: `.claude/worktrees/*` contiene entradas gitlink (`mode 160000`) heredadas,
  pero el repositorio no tiene `.gitmodules`. `actions/checkout` ejecuta
  `git submodule foreach` durante la limpieza de credenciales incluso con
  `submodules: false`, y el job termina con `No url found for submodule path`.
- Fix: los workflows del repositorio público hacen `git init` + `git fetch` del
  ref exacto + `git checkout --detach FETCH_HEAD`, sin recorrer submódulos. La
  plantilla del repositorio privado puede usar `actions/checkout` porque no
  contiene esos gitlinks.

### GitHub rechaza `prevent_self_review` si un entorno no tiene revisores
- Gotcha: al crear por API un entorno automático sin revisores, enviar
  `prevent_self_review=false` parece inocuo pero GitHub responde `422` porque la
  propiedad solo es válida junto con al menos un revisor requerido.
- Fix: para entornos automáticos como `Board Production`, omitir por completo
  `prevent_self_review` y declarar únicamente la política de ramas protegidas.

### El AAB production puede heredar micrófono y superposición aunque `app.json` no los solicite
- Gotcha: el manifest fusionado del primer AAB production de GYM-197 (ticket para
  preparar la ficha española de Google Play) contenía `RECORD_AUDIO` y
  `SYSTEM_ALERT_WINDOW`, aunque ninguno figuraba en `android.permissions`.
  `RECORD_AUDIO` lo añadía el plugin de `expo-av` por defecto y
  `SYSTEM_ALERT_WINDOW` procedía del manifest debug de React Native. Revisar solo
  `app.json` o los manifests fuente daba un falso negativo.
- Fix: configurar la librería de sonido (hoy `expo-audio`) con
  `microphonePermission: false` y mantener ambos
  permisos en `expo.android.blockedPermissions`. El guard rail los trata como
  prohibidos y la validación final debe hacerse con `bundletool dump manifest`
  sobre el AAB descargado. `MODIFY_AUDIO_SETTINGS` sí se conserva: lo usa
  `Audio.setAudioModeAsync` para los avisos sonoros y no accede al micrófono.
- Entorno local: macOS puede mostrar `/usr/bin/java` aunque sea solo el stub que
  responde que no hay runtime. En esta máquina bundletool funciona con
  `/opt/homebrew/opt/openjdk/bin/java`. Además, `keytool -printcert -jarfile`
  falla bajo el locale español con `MissingFormatArgumentException`; forzar
  `-J-Duser.language=en -J-Duser.country=US` permite imprimir el certificado.

### Los nombres físicos de recursos del APK pueden estar ofuscados
- Gotcha: el APK de GYM-186 (ticket para conciliar la configuración Expo con el
  Android generado) contenía los cinco sonidos nativos, pero la optimización de
  Android cambió rutas como `res/raw/ascending.wav` por nombres físicos como
  `res/7M.wav`. Buscar los nombres declarativos en el listado ZIP produjo un
  falso fallo después de completar correctamente la build.
- Fix: para un APK, validar los nombres lógicos `raw/<nombre>` de la tabla de
  recursos compilada con `aapt2 dump resources`. Los nombres del ZIP solo sirven
  para reconocer la estructura del artefacto. El AAB sí conserva
  `base/res/raw/<nombre>.wav` y puede seguir validándose por sus rutas. El
  workflow ejecuta el controlador de publicación del SHA protegido de `main`,
  separado del checkout inmutable que produjo la app; así una corrección de la
  prueba puede reconciliar el mismo artefacto sin recompilarlo.

### Expo puede duplicar sonidos del AAB con el prefijo `assets_`
- Gotcha: un AAB local correcto puede contener a la vez `base/res/raw/beep.wav`
  y `base/res/raw/assets_beep.wav` (igual para los demás sonidos configurados).
  Contar cada ruta como un sonido nuevo da un falso fallo de verificación después
  de consumir un `versionCode`. En el intento real los cinco pares eran idénticos
  byte por byte.
- Fix: omitir un alias `assets_` solo cuando corresponde a un sonido aprobado y
  sus bytes son idénticos al original; los alias modificados y los sonidos nuevos
  siguen invalidando el AAB. Si la compilación terminó pero falló la
  verificación, `retry-failed` debe recuperar el artefacto conservado en Actions
  y repetir la verificación sin lanzar otra build ni reservar otro código.

### GitHub Actions omite descendientes de un job saltado sin `always()`
- Gotcha: al reutilizar AAB/APK, `compile-android` se salta a propósito. Aunque
  `verify-artifacts` termine correctamente, un job posterior con solo
  `if: needs.verify-artifacts.result == 'success'` puede quedar también omitido
  por la condición de éxito implícita de GitHub sobre la cadena de dependencias.
  El run puede acabar verde sin enviar nada a Play.
- Fix: en `submit-play-and-release`, usar `always()` junto con la comprobación
  explícita de que `verify-artifacts` tuvo éxito. No quitar la comprobación: un
  fallo de validación debe seguir dejando el borrador sin publicar.

### EAS Submit también evalúa `app.config.ts` y necesita `APP_ENV`
- Gotcha: el perfil `production` de EAS Build declara su entorno, pero
  `eas submit --profile production --path ...` no aplica automáticamente ese
  `APP_ENV` al proceso local. La configuración de Gymnasia lo exige antes de
  contactar con EAS; sin él, Submit acaba con código 1 y no crea submission.
- Fix: fijar `APP_ENV=production` en todo el job `submit-play-and-release`,
  tanto para la subida como para `submit:view`; usarlo también al consultar
  `submit:list` manualmente. Si un intento ya quedó
  `uncertain`, comprobar en EAS que no existe un envío antes de cargar el AAB;
  nunca repetir automáticamente una petición de estado desconocido.
- En un runner limpio, instalar también las dependencias del repositorio antes
  de llamar a EAS: `expo-github-action` instala la CLI, no `apps/mobile/node_modules`.
  Sin ese árbol, la CLI no puede ejecutar `expo config` ni siquiera para consultar
  con `submit:view` un ID que ya existe.

### Fetch con `AbortSignal` también activa la ruta incremental de React Native
- Gotcha: en React Native 0.81, `whatwg-fetch` instala `xhr.onreadystatechange`
  cuando recibe un `AbortSignal`. El XHR nativo considera la mera presencia de ese
  callback como una petición de actualizaciones incrementales. Por eso un Fetch
  con `AbortController` no sirve como fallback almacenado si acaba de fallar la
  ruta incremental de Android: vuelve a recorrerla.
- Fix: para recuperar un SSE finito después de ese fallo, usar un XHR sin
  `onreadystatechange` ni `onprogress`, esperar a `onload` y procesar entonces el
  cuerpo completo. Mantener `ontimeout` no activa las actualizaciones incrementales.

### El `fetch` nativo de Expo no lanza `AbortError` al cancelar
- Gotcha: desde Expo SDK 56 el `fetch` global en Android e iOS es el de Expo. Al abortar rechaza con un
  `Error` corriente (`fetch failed: ...`), así que comprobar `error.name === "AbortError"` falla solo en
  el móvil: una espera agotada se muestra como un error de red. En web y en Vitest no se nota.
- Fix: decidir por la señal (`controller.signal.aborted`) o por una marca propia puesta en el
  temporizador, nunca solo por el nombre del error. Lo fija `apps/mobile/agent/fetchTimeout.test.ts`.

### `expo-doctor` avisa de duplicados que no lo son
- Gotcha: con `install-strategy=nested` (`.npmrc`), `expo-doctor` siempre marca como duplicados
  `@expo/log-box`, `@expo/dom-webview` y `expo-image-loader`. Son copias de la **misma versión** y el
  aviso ya existía en parte con SDK 54. Solo hay que actuar si las versiones difieren.

### Google Interactions devuelve un ID vacío con `store: false`
- Gotcha: una interacción de Google no guardada abre, actualiza y cierra el stream
  con `id: ""`/`interaction_id: ""`. El evento y su estado siguen siendo válidos;
  exigir un ID no vacío rechaza respuestas SSE 200 con `invalid_created`. El ID vacío
  tampoco puede usarse para reconocer replays entre rondas de herramientas.
- Fix: representar por separado «aún no llegó `interaction.created`» y el ID recibido.
  Correlacionar los eventos dentro del stream incluso si el ID está vacío, y deduplicar
  rondas por ID solo cuando Google entrega uno no vacío. El ledger local sigue evitando
  repetir efectos durante reintentos completos.

### El `SafeAreaView` de `react-native` core no hace nada en Android
- Gotcha: `SafeAreaView` importado de `"react-native"` solo aplica insets en iOS; en
  Android es un `View` normal. Como Expo fuerza edge-to-edge desde el SDK 54 (no se puede
  desactivar), la app se dibuja bajo la barra de estado y la de gestos, y nada
  reserva ese espacio. El síntoma llega como «la app se solapa arriba y abajo» y
  parece depender del dispositivo: en Android 15+ es sistemático, y en versiones
  anteriores ya se veía en capas absolutas (el catálogo, #208). Verificado el 19 de
  septiembre de 2026 en GYM-249 (ticket para arreglar el solapamiento con las barras
  del sistema).
- Fix: los insets salen de `react-native-safe-area-context` (`SafeAreaProvider` en la
  raíz de `App.tsx`, `SafeAreaView` de esa librería en el contenedor raíz y en cada
  `<Modal>` nativo, que se dibuja fuera de la raíz). Las capas `position: absolute`
  **dentro** del contenedor raíz heredan su padding y no necesitan nada; compensar a
  mano con `StatusBar.currentHeight` produce margen doble.
- Guardarraíl: `apps/mobile/shell/safeArea.contract.test.ts` falla si vuelve el import
  de core, si un `<Modal>` no aplica sus insets o si reaparece `StatusBar.currentHeight`.

## Post-Modification Workflow
After each modification, create a local commit on a topic branch:
```bash
git add -A && git commit -m '<description>'
git push -u origin <branch>
gh pr create
```
Do not push directly to `main`. Wait for the required checks and merge the pull
request manually. If it touches build-triggering files under `apps/mobile/**`,
ask for explicit confirmation before merging because it starts the real
wallabot/Play flow, unless the maintainer has already asked to publish that
change to Google Play.

Un push a `main` **solo** dispara el build Android si toca `apps/mobile/**`
(excluyendo `apps/mobile/scripts/**` y los `.md`). Ver el filtro de rutas en
"Commit & Pull Request Guidelines". Un push que sí entre en el filtro reserva
wallabot, genera AAB y APK, y envía el AAB al canal público `production` de
Google Play; el resto no. Las builds
se ejecutan de una en una: ver "Una build parada no está en la cola de Expo" en
el Solved Problems Log.

The Android workflow never changes `apps/mobile/app.json`; the publishable
version must already be committed on `main`. It must never commit a version bump
directly to `main`.

<!-- OPENWIKI:START -->

## OpenWiki

This repository has a generated `openwiki/` evidence index. It is optional just-in-time context, not required startup reading.

- Do not enumerate, preload, or search wikis at task start. Use retrieval when the user asks for it, when unfamiliar architecture or dependency behavior materially affects the task, or when source inspection leaves an important uncertainty. Stop once the question is grounded.
- When those conditions apply and OpenWiki retrieval tools are available, use `openwiki_search` for just-in-time context and `openwiki_read` for the relevant complete sections. If search returns `workspace_required`, ask which listed workspace to use and retry with its ID.
- Use `openwiki_list_workspaces` or `openwiki_list_wikis` when workspace membership itself needs to be discovered.
- If the retrieval tools are unavailable, read `openwiki/quickstart.md` and follow its links to the relevant pages.
- Treat source code and tests as authoritative. A brief's unknowns and review items are verification gaps, not automatic requirements.
- Prefer the narrowest quiet validation that proves the changed behavior. Preserve complete failure output.

The scheduled OpenWiki GitHub Actions workflow refreshes the repository wiki. Do not hand-edit generated OpenWiki pages unless explicitly asked; prefer updating source code/docs and letting OpenWiki regenerate.

<!-- OPENWIKI:END -->
