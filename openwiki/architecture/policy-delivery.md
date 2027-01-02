---
type: arquitectura de entrega de políticas
title: Entrega y activación de política firmada
description: Explica cómo se generan, firman, promocionan y capturan los snapshots de política, y cómo el cliente móvil los verifica y activa de forma segura. Cubre la resolución por canal, la caché anti-rollback y la degradación segura.
tags: [agent-policy, signed-policy, mobile, security, deployment, health-safety]
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
sources:
  - id: openwiki-source-0b86c93537ee4ff0031996d7
    resource: repo://.github/workflows/build-apk.yml
  - id: openwiki-source-0820b15716e58461fe98c290
    resource: repo://.github/workflows/promote-policy.yml
  - id: openwiki-source-192849a5973afd8b6e55db2c
    resource: repo://apps/mobile/agent/agentPolicyRuntime.test.ts
  - id: openwiki-source-0c30fc96b9e7c8b57c35473c
    resource: repo://apps/mobile/agent/agentPolicyRuntime.ts
  - id: openwiki-source-c8058179f2f675901a8caa09
    resource: repo://apps/mobile/agent/healthSafety.ts
  - id: openwiki-source-caf3dfa7003a78fa386af33e
    resource: repo://apps/mobile/agent/policyDeployment.test.ts
  - id: openwiki-source-2d700f6a4bc31347c3488941
    resource: repo://apps/mobile/agent/policyDeployment.ts
  - id: openwiki-source-0c63120d58188f63614c7f7c
    resource: repo://apps/mobile/agent/signedPolicy.ts
  - id: openwiki-source-a9edace0149f999b4868ad8d
    resource: repo://apps/mobile/agent/signedPolicyRuntime.ts
  - id: openwiki-source-84be58492f0ea3a94b78df97
    resource: repo://apps/mobile/agent/signedPolicySelection.test.ts
  - id: openwiki-source-12eb5a2ff2aba163c7cf41d3
    resource: repo://apps/mobile/agent/signedPolicySelection.ts
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-7a047b00a95eb325eb147887
    resource: repo://apps/mobile/environment.ts
  - id: openwiki-source-8274b71174283745d37c2eff
    resource: repo://policy/signing/trusted-roots.json
  - id: openwiki-source-998a40a0ef9b779eac1dd944
    resource: repo://scripts/policy-promotion/bundle.mjs
  - id: openwiki-source-a7c2a4372bd38ad6a4a65c9a
    resource: repo://scripts/policy-promotion/prepare-policy-snapshot.mjs
  - id: openwiki-source-d89cdda8746df6dbfedfcf69
    resource: repo://scripts/policy-promotion/sign-policy.mjs
  - id: openwiki-source-cf7c9acb7f23cfca2b8f4fcd
    resource: repo://scripts/prompt-policy/policy.mjs
  - id: openwiki-source-474b79ed26ba42a638eb6faa
    resource: repo://scripts/prompt-policy/reconcile-owner-authorization.mjs
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
---

# Entrega y activación de política firmada

La política ejecutable no es un prompt remoto arbitrario: es un **bundle canónico firmado** que reúne el prompt, el runtime de salud-seguridad, las herramientas requeridas y metadatos de compatibilidad. Una activación firmada lo asocia con un canal (`Staging` o `Production`) y una secuencia. La aplicación solo puede usar un paquete cuya cadena verifique contra raíces públicas integradas en la build.

## Límites de confianza y artefactos actuales

| Elemento | Responsabilidad y límite |
| --- | --- |
| Fuentes canónicas | `prompts/AGENTS.md`, el opcional `prompts/MEMORY_REVIEW.md`, `policy/health-safety/runtime.json` y `policy/signing/bundle.config.json` son las entradas del bundle. Las `requiredTools` deben existir en `AGENT_TOOL_DEFINITIONS`. |
| Bundle y firma | `policy/signing/current.bundle.json` contiene el prompt, runtime sanitario, versión, criticidad, protocolo mínimo y tools. `current.bundle.signature.json` lleva una firma Ed25519 y un certificado firmado. |
| Raíces de confianza | `policy/signing/trusted-roots.json` contiene solamente claves públicas Ed25519 autorizadas. La build genera e integra su representación; el cliente no acepta raíces descargadas. |
| Activación | Una activación canónica firmada declara `activate` o `rollback`, canal, candidato, digest, criticidad y secuencia monotónica; un rollback además identifica el bundle de origen. |
| Puntero de despliegue | El cliente consulta GitHub Deployments con tarea `gymnasia-policy`. Solo admite un payload v3 exacto, URLs de assets de la release del candidato y un estado más reciente `success`. |

La frontera verificable es: **raíz pública integrada → certificado de firmante para `gymnasia-policy` y dentro de vigencia → firma del bundle y de la activación → identidades, digest, entorno y canal coherentes**. El repositorio no almacena las claves privadas: los comandos de firma las obtienen localmente mediante Bitwarden CLI.

```mermaid
flowchart TD
    Sources["Prompt, runtime y configuración"] --> Bundle["Bundle canónico"]
    Bundle --> Sign["Firma Ed25519"]
    Sign --> Release["Release inmutable"]
    Activation["Activación firmada por canal"] --> Deployment["GitHub Deployment"]
    Release --> Deployment
    Deployment --> Snapshot["Snapshot firmado integrado en build"]
    Roots["Raíces públicas integradas"] --> Snapshot
    Deployment --> Client["Cliente móvil"]
    Release --> Client
    Roots --> Client
    Client --> Verify["Verificación local"]
    Snapshot --> Verify
    Verify --> Select["Selección y caché anti-rollback"]
    Select --> Lease["Lease inmutable del agente"]
```

*El recorrido vigente va desde las fuentes y la firma hasta la selección local; la red solo aporta candidatos que el cliente vuelve a verificar.*

## Generación, firma y promoción

`buildCurrentBundle` normaliza el prompt, lee el runtime sanitario y la configuración, y rechaza tools requeridas que el catálogo móvil no anuncia. El bundle se serializa como JSON canónico; su id incorpora la versión y el prefijo del digest del prompt. Si incluye el prompt opcional de repaso de memoria, el prefijo procede del SHA-256 de ambos digests separados por `:` y el protocolo mínimo debe ser al menos 2. `npm run policy:bundle:sign` firma los inputs actuales y vuelve a verificar que los archivos generados correspondan con las fuentes canónicas. `npm run policy:bundle:check` verifica esa correspondencia y la firma sin requerir una clave privada.

La promoción se inicia con `npm run policy:promote`. La operación de staging exige exactamente una PR abierta autorizada o el bootstrap único desde `main`; el workflow verifica en el commit candidato la puerta determinista `npm run check:health-safety`, el bundle, la activación y las fuentes usando el verificador confiable. Después publica una release prerelease inmutable con el bundle, su firma, el informe sanitario y la evidencia de promoción, y registra un deployment exitoso de `Staging`.

Production descarga el candidato de la release, repite la puerta sanitaria y la verificación contra el código fuente exacto, exige que el candidato sea el último de Staging y que la secuencia sea mayor que las de Production. Las operaciones se serializan por canal; una política crítica se publica en el entorno protegido `Production Critical`.

### Rollback firmado

Un rollback no restaura una caché local ni reduce la secuencia. `policy:promote -- --operation rollback` exige un candidato histórico distinto del activo que haya tenido un deployment correcto en Staging y Production; descarga y verifica de nuevo su bundle y firma una activación `rollback` de Production con una secuencia nueva y `fromBundleId` igual al activo. El cliente conserva así la monotonía anti-rollback aunque el contenido vuelva a una versión anterior.

## Snapshot integrado en la build

`npm run prepare:policy-snapshot -- --environment staging|production` busca el deployment exitoso del canal y descarga `policy.bundle.json` y `policy.bundle.signature.json` con límites de tamaño y tipos de contenido permitidos. Comprueba el digest publicado y verifica el paquete frente a `trusted-roots.json` y el catálogo móvil de tools. Después descarga `health-safety-report.json` y `promotion-evidence.json`: exige un informe no autorizante, sin fallos y vinculado al digest del prompt, y evidencia v3 correspondiente al candidato, commit, digest del bundle y digest del informe.

Solo tras esas comprobaciones genera `chatSystemPrompt.generated.ts`, `healthSafetyPolicy.generated.ts`, `signedPolicySnapshot.generated.ts` y `policySnapshot.generated.json`. El último registra entorno, canal, candidato, digests, versión del runtime, activación, secuencia y deployment; el paquete firmado integrado conserva los cuerpos y firmas necesarios para que el cliente vuelva a verificarlo.

### Captura y reutilización en la transacción Android

En una transacción nueva de producción, `build-apk.yml` ejecuta el preparador una sola vez, copia los metadatos a `production-policy-snapshot.json` y empaqueta los cuatro archivos generados en `production-policy-bundle.tar.gz`. Antes de compilar, ambos archivos se publican en el borrador durable de la release y también viajan dentro del artefacto de inputs inmutables.

Una transacción reanudada —incluido un reintento autorizado— no consulta de nuevo el deployment de Production: descarga del mismo tag `production-policy-snapshot.json` y `production-policy-bundle.tar.gz`, restaura el snapshot y recupera también la evidencia de fuente original. El job de compilación valida los inputs con el controlador confiable y extrae exactamente ese tar antes de construir AAB y APK. La verificación posterior recibe el mismo `production-policy-snapshot.json` para vincular cada binario con la política capturada. Así, un cambio de deployment entre intentos no cambia silenciosamente la política de una versión Android ya reservada.

```mermaid
flowchart TD
    Tx{"Modo de transacción"}
    Tx -->|"Nueva"| Resolve["Resolver Production y verificar"]
    Resolve --> Generate["Generar snapshot y módulos"]
    Generate --> Draft["Guardar JSON y tar en release draft"]
    Tx -->|"Reanudada"| Restore["Restaurar JSON y tar del mismo tag"]
    Draft --> Inputs["Artefacto de inputs inmutables"]
    Restore --> Inputs
    Inputs --> Check["Validar inputs y extraer tar"]
    Check --> Build["Compilar AAB y APK"]
    Build --> Verify["Verificar binarios contra snapshot"]
```

*La bifurcación ocurre antes de compilar: una transacción nueva captura la política y una reanudada reutiliza la captura durable.*

`Local` no resuelve un deployment remoto firmado: crea el lease desde los snapshots de desarrollo. `staging` usa `Staging` y `production` usa `Production`; el almacenamiento se delimita por entorno y canal.

## Verificación y descarga en el cliente

`verifySignedPolicyPackage` no expone contenido al agente hasta que valida lo siguiente:

1. JSON canónico, objetos con claves exactas y límites de 256 KiB para el bundle y 16 KiB para la activación.
2. SHA-256 del contenido y firmas Ed25519; certificado encadenado a una raíz integrada, propósito `gymnasia-policy` y fecha de emisión dentro de su vigencia.
3. Vínculo entre activación y bundle: canal, digest, candidato, id y `critical`, además del entorno esperado del paquete.
4. Digest y formato del prompt y runtime sanitario, protocolo mínimo compatible y una lista ordenada, única y conocida de `requiredTools`.
5. Fusión del runtime sanitario firmado con la política compilada. Las reglas existentes solo pueden elevar riesgo o restringir tools; una regla nueva requiere un `fallbackRuleId` compilado. Un contrato inválido descarta el paquete entero.

El descargador remoto resuelve primero el deployment. En Android e iOS descarga únicamente las URLs exactas de GitHub Releases previstas para el candidato; en web usa los mismos ficheros `current.*` del `sourceCommit` hexadecimal exacto, porque GitHub Releases no ofrece CORS. En ambos casos comprueba el SHA-256 del bundle antes de montar el paquete y la verificación local vuelve a comprobar sus firmas. La resolución de deployments, incluidos errores, y el paquete remoto se conservan en memoria cinco minutos; `force` limpia ambas cachés. Las cargas se serializan para que resoluciones concurrentes no reordenen la selección.

## Selección, caché y degradación segura

Antes de leer red o caché, el selector verifica el snapshot integrado. La caché de `AsyncStorage`, delimitada por entorno y canal, guarda `active`, `previous`, `pending`, el máximo de secuencia e id de activación, y el estado de comprobación. Los registros v1 se migran a v2; uno ilegible, incompatible o que falle verificación se descarta y se reconstruye desde el snapshot.

```mermaid
flowchart TD
    Start["Verificar snapshot integrado"] --> Cache["Leer caché delimitada"]
    Cache --> Active["Elegir activa verificable"]
    Active --> Remote["Resolver y descargar remoto"]
    Remote --> Valid{"Paquete válido"}
    Valid -->|"No"| Keep["Conservar activa o fallback"]
    Valid -->|"Sí"| Sequence{"Secuencia mayor o misma identidad"}
    Sequence -->|"No"| Reject["Rechazar anti-rollback"]
    Sequence -->|"Sí"| Boundary{"Frontera permite activar"}
    Boundary -->|"No"| Pending["Guardar pendiente por frontera"]
    Boundary -->|"Sí"| Promote["Activar y conservar anterior"]
    Keep --> Result["Estado degradado"]
    Reject --> Result
    Pending --> Result
    Promote --> Result
```

*La selección mantiene una política verificada disponible incluso cuando falla la red, la caché o un candidato remoto.*

| Situación | Resultado |
| --- | --- |
| Remoto verificable con secuencia nueva | En `background` queda pendiente; se activa en `new-conversation`. También puede activarse al comienzo de `turn` si es crítico o un rollback. |
| Misma activación | Es idempotente: no se reactiva ni queda pendiente. |
| Secuencia menor, o misma secuencia con id distinto | Se rechaza como `anti-rollback` aunque tenga firma válida. |
| Red, resolución o asset no disponible | Conserva la activa verificable; sin ella prueba `previous` y finalmente el snapshot integrado. Informa degradación `offline`. |
| Activa de caché corrupta | Recupera `previous` si verifica; si no, usa el snapshot integrado. Puede marcar `cache-recovery`; si la comprobación remota posterior falla, el resultado queda degradado como `offline`. |
| Remoto o contrato inválido | No sustituye la activa; informa `invalid-remote`. |
| Error de almacenamiento | La selección verificada de la petición sigue utilizable, pero el estado pasa a `storage-error`. |

Los diagnósticos se reducen a frontera, origen, candidato, secuencia y código de razón. No incluyen el prompt, mensajes, entradas, salidas ni datos sanitarios.

## Lease y atribución en el runtime

`acquireAgentPolicyLease(boundary)` es la entrada al runtime del agente. En canales firmados convierte la selección en un `AgentPolicyLease` profundamente inmutable: prompt, salud-seguridad fusionada, `PolicyContext`, estado y deployment proceden del mismo candidato. Si el bundle incluye `memoryReviewPrompt`, el lease también lo expone como selección inmutable del mismo candidato; en su ausencia es `null`. El repaso de memoria consulta ese prompt con la frontera `background`. Los envíos del chat principal, el asistente de alimentos y el mini chat adquieren el lease antes de clasificar la entrada sanitaria o enviar el turno; así no mezclan un prompt, un guardrail y atribución de políticas distintas en una petición.

El contexto contiene candidato, digest del bundle, versión, secuencia, origen e id/acción de activación. El estado expone activa, pendiente, degradación, resultado de comprobación y latencia de propagación para la presentación y diagnóstico local, sin registrar contenido sensible. Véase [Runtime del agente](../agent/runtime.md) para el consumidor de este lease y [Estado local y copias de seguridad](../mobile/local-state-and-backup.md) para el aislamiento de estado.

## Operación actual frente a procedimientos históricos

Los comandos, workflows y artefactos descritos arriba son el mecanismo ejecutable actual. Los bundles de releases anteriores solo se consultan como candidatos históricos para un rollback firmado: no son una fuente alternativa de política ni se copian directamente al cliente.

Los comentarios de incidentes y de transacciones anteriores que aparecen en workflows de build son contexto histórico de mantenimiento. No sustituyen las comprobaciones actuales ni deben convertirse en una receta operativa. Para un cambio presente en `prompts/` o `policy/health-safety/`, describe primero en lenguaje natural qué tools, acciones o recomendaciones se permiten, prohíben o restringen, y obtén la aprobación requerida antes de firmar o promocionar.

### Puerta de promoción del commit

El check `gymnasia/policy-promotion` conecta el cambio de contenido con su entrega: si una modificación toca una ruta configurada para promoción, pasa cuando existe un deployment `Production` exitoso de `gymnasia-policy` cuyo payload v3 tiene `sourceCommit` igual al SHA evaluado. También pasa si las huellas Git de los árboles `policy` y `prompts` del commit evaluado y del commit activo en Production son idénticas, aunque cambie el commit. Sin ninguna de esas condiciones permanece en `pending`; si no hay cambios en las rutas configuradas, termina correctamente sin exigir promoción.

La comprobación local mínima antes de promover es:

```bash
npm run check:health-safety
npm run check:chat-prompt
npm run policy:bundle:check
npm run check:policy-trust
npm run test:prompt-policy
```

La autorización de rutas sensibles se describe en [Gobierno de cambios sensibles y política de prompt](../operations/prompt-policy-governance.md); la integración con builds y releases, en [Compilación, publicación y pruebas](../operations/build-release-and-testing.md).

## Pruebas enfocadas

- `signedPolicy.test.ts` cubre interoperabilidad Node/móvil de Ed25519 y rechaza alteraciones de bundle, activación o firmas, raíces no integradas, canal/entorno/tools/protocolo incompatibles y JSON no canónico.
- `policyDeployment.test.ts` cubre el schema exacto del puntero, rechazo de URLs arbitrarias, requisito de `success` y caché de cinco minutos para éxitos y fallos.
- `signedPolicySelection.test.ts` cubre migración, fronteras de activación, actualizaciones críticas y rollback, recuperación desde la copia anterior, fallback integrado, error de almacenamiento, idempotencia y monotonía de secuencia.
- `agentPolicyRuntime.test.ts` garantiza que el lease congela prompt, guardrail y atribución del mismo bundle.
