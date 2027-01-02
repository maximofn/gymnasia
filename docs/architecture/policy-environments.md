# Entornos, firma y promoción de políticas

## Variantes instalables

Toda configuración Expo exige `APP_ENV`. No hay valor implícito en builds:

| APP_ENV | Nombre | ID Android/iOS | Canal | IA |
| --- | --- | --- | --- | --- |
| `development` | Gymnasia Dev | `com.maximofn.gymnasia.dev` | `Local` | fixtures |
| `staging` | Gymnasia Staging | `com.maximofn.gymnasia.staging` | `Staging` | BYOK |
| `production` | Gymnasia | `com.maximofn.gymnasia` | `Production` | BYOK |

`preview` extiende `staging` en EAS. El workflow de publicación usa exclusivamente
`production-apk`, que hereda `APP_ENV=production`. Los IDs distintos permiten instalar
las variantes a la vez; sus claves locales están separadas por namespace.

Los comandos locales fijan development. Para comprobar un proveedor real hay que optar
expresamente por él:

```bash
APP_ENV=development DEV_PROVIDER_MODE=byok npm --workspace apps/mobile exec -- expo start
```

Sin ese opt-in, development usa fixtures deterministas y no llama a los proveedores.

## Qué se firma y dónde vive el sello

Cada candidato es un JSON canónico `PolicyBundleV1` de hasta 256 KiB que contiene, como
una sola unidad:

- el system prompt y su SHA-256;
- la política sanitaria de runtime y su SHA-256;
- la versión, compatibilidad mínima y tools requeridas;
- `critical`, fecha de emisión e identidad inmutable del bundle.

El «sello» es `policy.bundle.signature.json`: una firma Ed25519 sobre los bytes exactos
de `policy.bundle.json`. Ambos se publican como assets de una GitHub Release inmutable.
La firma incluye el certificado público del firmante, firmado a su vez por la raíz.
Las dos claves privadas viven en Bitwarden. La del firmante cotidiano está además como
secreto `POLICY_SIGNER_PRIVATE_KEY` del environment `Policy Signing` de GitHub, limitado a
`main`: `sign-policy.yml` puede usarla, pero nadie puede leerla de vuelta. La raíz nunca sale
de Bitwarden. Ninguna está en EAS ni en el bundle de la app. El repositorio contiene solo:

- `policy/signing/trusted-roots.json`: claves raíz públicas;
- `policy/signing/signer-certificate.json`: certificado público del firmante;
- el bundle y su firma públicos;
- la misma raíz pública generada dentro de la app para verificar sin red.

La raíz firma certificados de firmantes; el firmante cotidiano firma bundles y
activaciones. Así puede rotarse o revocarse un firmante sin reutilizar la raíz para cada
publicación. Las raíces antiguas se conservan mientras deban seguir verificándose bundles
aptos para rollback.

## Preparación local de claves

La CLI nunca pide ni imprime la contraseña de Bitwarden. El operador inicia y desbloquea
su propia sesión, crea dos notas seguras vacías, y expone solo sus identificadores al
proceso:

```bash
bw login
export BW_SESSION="$(bw unlock --raw)"
export BITWARDEN_POLICY_ROOT_ITEM_ID="<id de la nota raíz>"
export BITWARDEN_POLICY_SIGNER_ITEM_ID="<id de la nota firmante>"

export BITWARDEN_CLI_JS_ENTRYPOINT="/opt/homebrew/bin/bw" # solo si Homebrew/Tailscale lo requieren

npm run policy:key:init-root -- --key-id gymnasia-policy-root-2026-08
npm run policy:key:init-signer -- \
  --key-id gymnasia-policy-signer-2026-08 \
  --not-after 2027-08-25T00:00:00.000Z
npm run sync:policy-trust
npm run policy:bundle:sign
npm run policy:bundle:check
```

Los campos privados se guardan como ocultos en Bitwarden. `sync:policy-trust` copia solo
las raíces públicas al módulo TypeScript y `check:policy-trust` detecta cualquier deriva.
La inicialización se niega a sobrescribir una nota que ya contenga material de firma.
Para una rotación normal se crea y certifica otro firmante. Cambiar la raíz exige una
actualización de app que incluya la nueva raíz pública antes de depender de ella.

`BITWARDEN_CLI_JS_ENTRYPOINT` es un escape local para instalaciones Homebrew cuya cabecera
abre la CLI con una versión de Node distinta de la soportada. El script ejecuta ese
entrypoint con el mismo Node que ejecuta `npm` y prioriza IPv4. No es un secreto ni se usa
en CI. Si `bw status` funciona normalmente, se omite.

## Arranque único de la primera raíz

La primera raíz plantea una dependencia circular: el workflow confiable no puede verificar
una firma hasta que la raíz pública esté en `main`, pero una raíz todavía no desplegada no
puede validar una PR anterior a ella. La PR inicial de infraestructura se fusiona sin tocar
`prompts/` ni `policy/health-safety/`; después, ya desde ese `main` protegido y solo mientras
no exista ningún deployment firmado schema v3, se permite un único arranque firmado. Los
deployments heredados schema v1/v2 no lo bloquean porque todavía no llevan firmas:

```bash
npm run policy:promote -- --operation staging --bootstrap-main true --reason-code routine-release
npm run policy:promote -- --operation production --reason-code routine-release
```

El workflow exige que el commit sea exactamente el `main` actual y que no exista ningún
deployment previo. En cuanto se publica el primero, `bootstrap_main` queda inutilizado para
siempre y todas las promociones posteriores vuelven a exigir una PR abierta.

## Firmar desde GitHub

Es la vía habitual y no necesita Bitwarden. `sign-policy.yml` solo corre desde `main`,
ejecuta únicamente código de `main` y lee la PR como datos, sin enlaces simbólicos ni
dependencias. Exige que la PR esté abierta, sea del propio repositorio y tenga la
autorización del propietario. El mantenedor aprueba antes, en el chat, todo cambio en lo que
Coach puede o no puede hacer; el agente se encarga del resto:

```bash
# 1. Firmar el paquete de la PR, descargarlo y subirlo a su rama
gh workflow run sign-policy.yml --ref main -f operation=sign-bundle \
  -f reason_code=routine-release -f pr_number=<número>
gh run download <run> --name signed-policy-bundle --dir policy/signing
npm run policy:bundle:check

# 2. Con los checks en verde, activar en Staging y, cuando termine, en Production
gh workflow run sign-policy.yml --ref main -f operation=staging \
  -f reason_code=routine-release -f pr_number=<número>
gh workflow run sign-policy.yml --ref main -f operation=production \
  -f reason_code=routine-release -f pr_number=<número>
```

Cada activación lanza `promote-policy.yml`, que repite todas sus verificaciones y espera la
aprobación de su environment. El rollback usa `-f operation=rollback -f candidate=<bundle>`.

La clave se carga una sola vez, desde la terminal del mantenedor, con Bitwarden desbloqueado
y sin mostrarla:

```bash
bw get item "$BITWARDEN_POLICY_SIGNER_ITEM_ID" \
  | jq -j '.fields[] | select(.name == "ed25519_pkcs8_base64") | .value' \
  | gh secret set POLICY_SIGNER_PRIVATE_KEY --repo maximofn/gymnasia --env "Policy Signing"
```

**Riesgo aceptado** el 31 de diciembre de 2026: quien controle la cuenta de GitHub del
mantenedor o una sesión del agente puede firmar sin la contraseña de Bitwarden. Ante una
sospecha, borrar el secreto (`gh secret delete`), certificar otro firmante con la raíz y
publicar un rollback si hace falta. Borrar el secreto no revoca el certificado anterior, que
la app acepta hasta que caduca.

## Flujo normal

Los comandos de esta sección son la vía manual con Bitwarden, que se conserva como respaldo.

1. Abrir una PR contra `main` y esperar `prompt-policy` y la autorización del propietario
   sobre su SHA exacto.
2. Si cambian las fuentes de política, incrementar `policy/signing/bundle.config.json` y
   ejecutar `npm run policy:bundle:sign`; el bundle firmado se versiona en la misma PR.
3. Con Bitwarden desbloqueado, lanzar Staging. El comando calcula una secuencia creciente,
   firma fuera de GitHub la activación del canal y envía a Actions únicamente los
   documentos públicos:

   ```bash
   npm run policy:promote -- --operation staging --pr <número> --reason-code routine-release
   ```

4. El workflow verifica PR, autorización, puerta sanitaria, raíz, certificado, firmas,
   tools, protocolo, canal y correspondencia byte a byte con las fuentes. Después del
   environment `Staging`, publica una prerelease con `policy.bundle.json`,
   `policy.bundle.signature.json`, `health-safety-report.json` y
   `promotion-evidence.json`, y registra un deployment schema v3 con la activación
   firmada.
5. Tras probar exactamente ese candidato, promoverlo a Production sin reconstruirlo:

   ```bash
   npm run policy:promote -- --operation production --reason-code routine-release
   ```

6. Production exige el deployment exitoso de Staging, repite la puerta sanitaria,
   comprueba que la secuencia supera todas las anteriores y espera la aprobación del
   environment correspondiente. El check `gymnasia/policy-promotion` se publica sobre el
   commit exacto y la PR se fusiona manualmente. Si la PR recibe después otro commit, por
   ejemplo al incorporar `main`, el check sigue en verde solo cuando `prompts/` y `policy/`
   son idénticos a los del commit activo en Production; cualquier diferencia exige firmar y
   activar de nuevo.

Toda operación exige uno de estos motivos cerrados: `routine-release`,
`critical-policy-fix`, `incident-response` o `rollback-drill`. No se admite texto libre
en el workflow ni en la CLI. `critical: true` en la configuración del bundle selecciona el environment separado
`Production Critical`; no elimina Staging, la firma, la revisión del propietario ni las
evidencias. Ningún workflow recibe la clave raíz ni secretos de proveedores, y solo
`sign-policy.yml` recibe la del firmante.

En el dispositivo, una política normal verificada queda pendiente y se activa en el
primer envío de una conversación nueva. Una política crítica se activa al comenzar el
siguiente envío seguro. Cada petición adquiere un único lease inmutable: prompt y
guardrail sanitario proceden del mismo bundle y se conservan durante reintentos y rondas
de tools. Una comprobación manual ignora el TTL de red, pero usa la frontera `background`,
por lo que nunca cambia a mitad de conversación la política que ya estaba activa.

## Rollback autenticado

Un rollback no vuelve a publicar ni modifica un asset. Firma una activación nueva, con
secuencia mayor, que apunta a un bundle histórico que ya estuvo en Production y declara
el bundle actualmente activo:

```bash
npm run policy:promote -- \
  --operation rollback \
  --candidate policy-vAAAA.MM.N-<sha12> \
  --reason-code incident-response \
  --dry-run
```

La previsualización resuelve automáticamente el bundle activo de Production, comprueba
que el destino histórico tuvo deployments correctos en Staging y Production, descarga
y verifica su firma, y muestra candidato, origen y próxima secuencia sin acceder a la
clave privada ni lanzar Actions. Si es correcto, se repite sin `--dry-run`:

```bash
npm run policy:promote -- \
  --operation rollback \
  --candidate policy-vAAAA.MM.N-<sha12> \
  --reason-code incident-response
```

`--rollback-from` sigue aceptándose como comprobación adicional, pero debe coincidir con
el bundle activo resuelto por la CLI. Actions vuelve a verificar firma, historia y
`fromBundleId`. Una simple repetición de un deployment viejo no es un rollback: su
secuencia es menor y la app lo rechaza. El móvil trata toda activación `rollback` como
urgente aunque el bundle histórico tenga `critical: false`, y la aplica al comenzar el
siguiente envío seguro.

## Auditoría operativa y Telegram

El último job del workflow se ejecuta incluso si la validación rechaza la operación. Crea
un deployment separado con task `gymnasia-policy-audit` y payload
`PolicyOperationAuditV1`: operación, resultado, entorno, commit, bundle, actor, motivo,
checks, activación y enlaces. No contiene prompts, mensajes, claves, inputs, outputs ni
datos de salud. Consultar los últimos registros:

```bash
gh api --paginate --slurp \
  'repos/maximofn/gymnasia/deployments?task=gymnasia-policy-audit&per_page=100' \
  | jq 'add | sort_by(.created_at) | reverse | .[:20] | map(.payload)'
```

El mismo job intenta avisar mediante un bot dedicado. Configurar como secrets del
repositorio, nunca en `.env`, en el bundle móvil ni en capturas:

- `POLICY_TELEGRAM_BOT_TOKEN`: token de un bot dedicado exclusivamente a operaciones de
  política.
- `POLICY_TELEGRAM_CHAT_ID`: chat privado o grupo operativo al que ya pertenezca el bot.

El mensaje usa solo la allowlist de metadatos de la auditoría y lleva un `eventId`
determinista. Un reintento no vuelve a enviar un evento que ya conste como enviado. Si
faltan secretos o Telegram falla, el deployment registra `skipped` o `failed` con un
código genérico; la política publicada o rechazada no se revierte ni queda bloqueada por
el canal de avisos.

## Recuperación cuando el último bundle está roto

1. No edites la Release ni repitas su deployment: conserva la evidencia del incidente.
2. Localiza el último candidato anterior que figure correcto en Staging y Production.
3. Ejecuta primero el rollback con `--dry-run` y motivo `incident-response`.
4. Lanza el rollback real, aprueba el environment correspondiente y confirma el
   deployment `gymnasia-policy` y su auditoría `gymnasia-policy-audit`.
5. En un dispositivo afectado, abre Ajustes → Trazas y pulsa «Comprobar actualización».
   Debe aparecer pendiente; se activa al comenzar el siguiente envío seguro.
6. Corrige el bundle en una PR nueva, vuelve a pasar Staging y Production y restáuralo
   mediante una activación nueva. Nunca reduzcas la secuencia ni borres la caché para
   forzar la recuperación.

## Builds y funcionamiento sin red

Production contiene su `EXPO_TOKEN` de environment para firma y contador. El
environment automático `Play Internal` (nombre heredado) contiene otro token
para EAS Submit al track público `production`; la
cuenta de servicio de Google permanece en EAS. Antes de invocar EAS local, el workflow
resuelve el deployment Production y ejecuta:

```bash
node scripts/policy-promotion/prepare-policy-snapshot.mjs --environment production
```

El script verifica las firmas y evidencias y genera en AAB y APK el paquete firmado completo,
además de los módulos de prompt y política sanitaria. Si falta un artefacto o no coincide,
la build falla.

La exportación web de Production necesita el mismo paquete. El comando de build de
`apps/mobile/vercel.json` prepara el snapshot firmado antes de ejecutar Expo; si
no puede obtenerlo o verificarlo, Vercel debe fallar sin publicar una web donde
Coach se abra pero no pueda responder.

Una build manual de Producción debe reproducir ese mismo orden: primero ejecutar las
comprobaciones normales sobre las fuentes, preparar el snapshot, compilar el AAB con
`production` y compilar después el APK con `production-apk`. `check:chat-prompt` se ejecuta antes de
sustituir los módulos generados. Si se lanza EAS sin esta preparación, el AAB puede ser
válido y estar bien firmado, pero el snapshot queda vacío y una instalación sin caché
deshabilita el chat porque no dispone de una política firmada. Tras la build se restauran
los módulos generados para no convertir el snapshot temporal en un cambio del repositorio.

El procedimiento canónico ya no es una lista informal: `npm run
verify:production-source` reejecuta los gates sobre un checkout limpio de `main`, y
`npm run verify:production-artifact` valida el manifest fusionado, la firma, la versión,
el snapshot y el hash del binario. Los comandos completos y la matriz de promoción están
en `docs/store/google-play/production-promotion-gates.md`. El AAB no se sube a
Producción hasta que ambos binarios y su `versionCode` común estén
acreditados. La revisión de Google puede retrasar su disponibilidad pública.

En ejecución, la app selecciona en este orden:

1. bundle remoto con activación y firmas válidas y secuencia admisible;
2. copia firmada actual del mismo entorno y canal;
3. segunda copia firmada anterior si la actual se ha corrompido;
4. snapshot firmado integrado en el APK o en la web.

La copia guardada no gana por antigüedad: si el snapshot integrado tiene una secuencia
mayor, queda pendiente como cualquier otra actualización. Se activa en la siguiente
conversación nueva, o en el siguiente envío si es crítico o un rollback, y la copia
reemplazada pasa a ser la anterior. Una pendiente más antigua que el snapshot se descarta,
salvo que sea urgente: esa se aplica en el siguiente envío y el snapshot espera detrás. Un
rollback firmado después del snapshot tiene una secuencia mayor y sigue ganando.

### De dónde descarga la web

GitHub Releases no envía cabeceras CORS, así que un navegador no puede leer sus ficheros.
La web descarga los mismos bytes de `policy/signing/` en `raw.githubusercontent.com`,
siempre en el `sourceCommit` exacto del deployment y nunca en una rama. El workflow de
promoción publica la Release copiando esos dos ficheros. El digest, las firmas y la
protección anti-rollback se comprueban igual que en el móvil, que sigue usando la Release.

Ajustes → Trazas distingue dos fallos: no poder consultar la versión vigente (posible falta
de conexión) y encontrarla pero no poder descargarla. La diferencia solo viaja en el estado
mostrado; la caché conserva su formato para que una versión anterior de la app la lea.

### QA en la web

Antes de dar por buena una prueba de Coach en el navegador, abre Ajustes → Trazas y
comprueba que la versión activa es la vigente en Production. Si aparece pendiente, empieza
una conversación nueva. `npm run test:policy-freshness:e2e` cubre estos casos con tres
políticas firmadas reales; necesita red para descargarlas, pero ninguna clave.

Los bundles activo, anterior y pendiente, la mayor secuencia observada y la última
comprobación viven juntos en
`gymnasia.mobile.signed_policy.cache.v1` dentro de AsyncStorage, aislada por variante. Todo
se vuelve a verificar al leerlo. El runtime nunca mezcla el prompt de un candidato con la
política sanitaria de otro. La política sanitaria firmada se fusiona además de forma
monotónica con el guardrail compilado.

Cada respuesta persistida incluye `policy_context` con candidato, versión, hash, fuente,
activación y secuencia. No incluye el prompt. La tarjeta de Ajustes → Trazas muestra
estado activo o pendiente, origen, canal, última comprobación, degradación offline y el
tiempo de propagación observado localmente. No se envían métricas desde los móviles ni se
calculan recuentos de clientes en fallback.

GitHub puede dejar el canal sin actualizaciones, pero no puede fabricar una política que
la app acepte sin la clave firmante. Si la red o GitHub fallan, la app sigue funcionando
con caché o snapshot; no salta a `main`, Staging, otro entorno ni un payload heredado.

Esta implementación corresponde a GYM-140 (ticket para autenticar bundles de política
con firmas verificables, rotación y protección anti-rollback) y GYM-141 (ticket para
añadir rollback, auditoría y alertas de la política).
