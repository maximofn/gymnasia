---
type: guía de gobernanza de políticas
title: Gobierno de cambios sensibles y política de prompt
description: Explica el procedimiento vigente para generar, verificar, firmar y promocionar las instrucciones del agente y la política sanitaria, incluidas las puertas que evitan la deriva y la activación segura en el cliente.
tags: [security, policy, prompt, health-safety, signed-policy, github-actions]
sources:
  - id: openwiki-source-3badd8a08db3c41b38b437ed
    resource: repo://.github/prompt-policy.json
  - id: openwiki-source-41cda0ace3fa591e5a98d40a
    resource: repo://.github/workflows/owner-authorization.yml
  - id: openwiki-source-0820b15716e58461fe98c290
    resource: repo://.github/workflows/promote-policy.yml
  - id: openwiki-source-20c0a5fed6edf138cc34eb1e
    resource: repo://apps/mobile/agent/chatSystemPrompt.test.ts
  - id: openwiki-source-07cb7eed054f7e41355c6c1d
    resource: repo://apps/mobile/agent/chatSystemPrompt.ts
  - id: openwiki-source-2d700f6a4bc31347c3488941
    resource: repo://apps/mobile/agent/policyDeployment.ts
  - id: openwiki-source-a9edace0149f999b4868ad8d
    resource: repo://apps/mobile/agent/signedPolicyRuntime.ts
  - id: openwiki-source-12eb5a2ff2aba163c7cf41d3
    resource: repo://apps/mobile/agent/signedPolicySelection.ts
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-8b741701f8108bee557e6f1d
    resource: repo://policy/health-safety/manifest.json
  - id: openwiki-source-602fdf716e72233c1c36c709
    resource: repo://policy/signing/bundle.config.json
  - id: openwiki-source-b8a29657a8fc15f77c92ee7d
    resource: repo://policy/signing/current.bundle.json
  - id: openwiki-source-61e696ba1387a574d3f42c7f
    resource: repo://scripts/health-safety/check.mjs
  - id: openwiki-source-171441732a73f3f1dd2fdcde
    resource: repo://scripts/health-safety/policy.mjs
  - id: openwiki-source-7ed64eca70bf77df500e0252
    resource: repo://scripts/health-safety/policy.test.mjs
  - id: openwiki-source-e2eb1c483ea51be5dbdb8cd7
    resource: repo://scripts/health-safety/sync.mjs
  - id: openwiki-source-998a40a0ef9b779eac1dd944
    resource: repo://scripts/policy-promotion/bundle.mjs
  - id: openwiki-source-e0c3f7fceb80e364ed355786
    resource: repo://scripts/policy-promotion/check-bundled-snapshot.mjs
  - id: openwiki-source-501264d892006294197d0b9b
    resource: repo://scripts/policy-promotion/policy-audit.mjs
  - id: openwiki-source-be753912f4c59051b89efc97
    resource: repo://scripts/policy-promotion/policy-contract.test.mjs
  - id: openwiki-source-a7c2a4372bd38ad6a4a65c9a
    resource: repo://scripts/policy-promotion/prepare-policy-snapshot.mjs
  - id: openwiki-source-d89cdda8746df6dbfedfcf69
    resource: repo://scripts/policy-promotion/sign-policy.mjs
  - id: openwiki-source-4b65cd3ef4936bf82d57892b
    resource: repo://scripts/policy-promotion/signing.mjs
  - id: openwiki-source-6a1824e771a5dbdf61c860d4
    resource: repo://scripts/policy-promotion/signing.test.mjs
  - id: openwiki-source-03a7380db806da21d43fce93
    resource: repo://scripts/policy-promotion/verify-artifacts.mjs
  - id: openwiki-source-cf7c9acb7f23cfca2b8f4fcd
    resource: repo://scripts/prompt-policy/policy.mjs
  - id: openwiki-source-474b79ed26ba42a638eb6faa
    resource: repo://scripts/prompt-policy/reconcile-owner-authorization.mjs
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Gobierno de cambios sensibles y política de prompt

Las instrucciones que el modelo lee no se tratan como texto de aplicación ordinario. El prompt canónico `prompts/AGENTS.md`, la política declarativa de `policy/health-safety/`, las herramientas requeridas y la configuración de firma forman una superficie de seguridad. Esta página explica el mecanismo **vigente** para cambiarla, revisar su contenido, crear un bundle firmado y hacerlo disponible en los canales de política. Para el consumo del bundle en el cliente, véase [Entrega y activación de políticas firmadas](../architecture/policy-delivery.md); para el uso del lease en un turno de chat, [Runtime del agente](../agent/runtime.md).

## Fuentes canónicas y salidas derivadas

La política sanitaria se compone de un manifiesto versionado, reglas, casos, esquemas JSON, una evaluación LLM únicamente informativa y `runtime.json`. El manifiesto fija categorías y reglas publicables obligatorias, la versión de la release y que el cierre requiera revisión profesional. Una regla `approved` exige esa revisión profesional; las reglas `provisional` también se publican para proteger al usuario, mientras que los borradores no se incorporan al prompt.

`scripts/health-safety/sync.mjs` genera de forma determinista el bloque delimitado por `<!-- HEALTH-SAFETY:START -->` y `<!-- HEALTH-SAFETY:END -->` en `prompts/AGENTS.md`, además del snapshot de runtime de la app. Por tanto, no se edita ese bloque a mano. `npm run sync:health-safety` encadena después `sync:chat-prompt` para actualizar el snapshot móvil del prompt. Si el bloque o cualquiera de los snapshots ya no corresponde a su fuente, las comprobaciones fallan en vez de aceptar deriva.

El bundle firmado toma como entradas el prompt normalizado, `policy/health-safety/runtime.json` y `policy/signing/bundle.config.json`. La construcción exige que la configuración tenga exactamente los campos de esquema esperados y rechaza una tool requerida que no figure en `AGENT_TOOL_DEFINITIONS`; así no se puede firmar ni promocionar una política que el cliente no anuncie. La comprobación del bundle vuelve a verificar tanto la firma como la igualdad con esas fuentes canónicas.

### Configuración y artefacto actuales

La configuración vigente (`schemaVersion: 1`) declara la versión `2026.12.9`, `critical: false`, `minClientProtocol: 1` y estas siete tools requeridas: `create_feature_issue`, `delete_personal_data`, `list_personal_data_keys`, `read_field_description`, `read_field_value`, `save_personal_data` y `search_exercises`. El artefacto comprometido `current.bundle.json` refleja esos mismos valores y se identifica como `policy-v2026.12.9-632699096b01`; su sobre de firma declara Ed25519, el digest firmado y el certificado del firmante. Estos ficheros son el resultado firmado actual, no una alternativa editable a las tres fuentes de entrada.

Una modificación de versión, criticidad, protocolo mínimo o tools es un cambio coordinado: actualice la fuente correspondiente, compruebe la compatibilidad del catálogo móvil, firme de nuevo con `npm run policy:bundle:sign` y ejecute `npm run policy:bundle:check`. Este último no requiere la clave privada, pero falla si la firma, las raíces, el contrato del paquete o la equivalencia con las fuentes dejan de ser válidos.

### Copia integrada y fallback del prompt

Además del mecanismo de paquete firmado descrito en [Entrega y activación de políticas firmadas](../architecture/policy-delivery.md), `chatSystemPrompt.ts` define una selección aislada para el snapshot de prompt: intenta remoto, después caché actual, opcionalmente caché heredada y por último la copia integrada. El remoto y la caché se normalizan, deben ser texto no vacío ni HTML y se aceptan solo si su SHA-256 y sus metadatos de entorno, canal y candidato son válidos; la caché actual también exige las versiones de esquema y normalización. La copia integrada debe contener texto válido y un SHA con formato correcto, versión derivada de ese SHA y metadatos del ámbito esperado. Una respuesta remota válida se guarda en la caché, pero un fallo de lectura, escritura o diagnóstico no impide elegir una copia que sí haya validado. La copia integrada es el último recurso y falla cerrada si sus metadatos o contenido son inválidos.

Esta selección no verifica por sí misma un paquete Ed25519 ni autoriza una promoción: conserva la disponibilidad de la **copia de prompt** dentro de su ámbito. La confianza y activación de una política firmada siguen correspondiendo a la cadena de bundle, raíces y activación; no mezcle los dos mecanismos al cambiar el runtime.

```mermaid
flowchart TD
    Health["Reglas y runtime sanitarios"] --> Sync["Sincronización determinista"]
    Prompt["prompts/AGENTS.md"] --> Sync
    Sync --> Snapshots["Snapshots de la aplicación"]
    Prompt --> Bundle["Bundle canónico"]
    Health --> Bundle
    Config["Configuración del bundle"] --> Bundle
    Tools["Catálogo de tools móviles"] --> Bundle
    Bundle --> Sign["Firma y activación"]
    Sign --> Staging["Release y deployment Staging"]
    Staging --> Production["Deployment Production"]
    Staging --> Client["Snapshot de build y cliente"]
    Production --> Client
```

*Las fuentes controlan tanto los snapshots locales como el candidato firmado; Staging precede a Production.*

## Puertas locales y de PR

`npm run check:health-safety` valida esquemas y referencias, IDs únicos, cobertura de categorías, fuentes y revisión de reglas publicadas, equivalencia de reglas publicadas con el runtime, casos/fixtures/tools y el bloque gestionado. También rechaza patrones de exfiltración en política o prompt y exige que los informes LLM sean no autorizantes. Después compara el prompt y runtime con los snapshots móviles y ejecuta los casos seguros contra fixtures sin red, secretos ni evaluación LLM autorizadora.

La fuente declarativa `.github/prompt-policy.json` separa dos ámbitos:

- **Rutas sensibles:** requieren la autorización de propietario cuando una PR externa las modifica. Incluyen Actions, instrucciones de repositorio, aplicación móvil, `policy/`, `prompts/` y los scripts que aplican estos controles.
- **Rutas de promoción:** son `prompts/` y `policy/health-safety/`. Además de ser sensibles, obligan al estado `gymnasia/policy-promotion` para el SHA exacto.

El generador de política deriva `CODEOWNERS` y el payload versionado del ruleset de `main`; `npm run sync:prompt-policy` materializa esas salidas y `npm run check:prompt-policy` detecta deriva y revisa las restricciones de workflows. El ruleset requiere los estados `prompt-policy`, `gymnasia/owner-authorization` y `gymnasia/policy-promotion`, resolución de conversaciones y PR; bloquea borrado y avance no rápido. No exige una revisión CODEOWNERS por sí misma: para rutas sensibles, la autorización efectiva se publica como estado.

`owner-authorization.yml` usa `pull_request_target` exclusivamente para reconciliar metadatos con el SHA base confiable. Tiene permisos de solo lectura sobre contenido, PR y deployments, y escritura solo de estados; no hace checkout ni ejecuta el head de una PR, no instala dependencias y no recibe secretos. Para una PR sensible, el autor configurado queda autorizado si coinciden su login e ID numérico; una PR externa queda `pending` hasta que la última revisión decisiva del propietario para el SHA actual sea `APPROVED`. Una aprobación de un commit anterior, una solicitud posterior de cambios o una revisión desestimada no autoriza el head. Las PR sin rutas sensibles pasan este check, pero el merge sigue siendo manual.

El check `gymnasia/policy-promotion` queda `success` automáticamente si la PR no cambia rutas de promoción. Si las cambia, queda `pending` hasta que exista para el mismo SHA un deployment exitoso `gymnasia-policy` en `Production`. Esta señal solo acredita que el SHA exacto tiene un deployment de Production exitoso; no sustituye las demás puertas técnicas de la promoción.

## Firma, publicación y promoción

La firma usa JSON canónico, SHA-256 y Ed25519. Las raíces públicas autorizadas se versionan en `policy/signing/trusted-roots.json`; el certificado del firmante tiene propósito `gymnasia-policy`, está firmado por una raíz y tiene vigencia delimitada. El repositorio conserva únicamente material público y artefactos firmados; la custodia y uso del material privado permanecen fuera de este procedimiento documentado. `npm run policy:bundle:sign` construye y firma los inputs actuales; `npm run policy:bundle:check` verifica la firma y que el bundle aún coincide con sus fuentes.

Una activación firmada vincula bundle, digest, canal (`Staging` o `Production`), criticidad, acción y secuencia positiva. El verificador rechaza JSON no canónico, tamaños o codificación inválidos, firmas/certificados/raíces inválidos, canal o digest incoherentes, tools desconocidas y un protocolo mínimo que el cliente no soporte. En la promoción, además, la activación debe tener menos de 24 horas y el certificado del firmante debe estar vigente en ese momento. Así, tener una release o conocer una URL no basta para que un paquete sea aceptable.

La entrada operativa es `npm run policy:promote -- --operation staging|production|rollback ...`. La operación necesita un motivo de un catálogo cerrado. Para Staging exige exactamente una PR abierta a `main` que haya pasado `prompt-policy` y `gymnasia/owner-authorization`, salvo el bootstrap único y explícito desde el `main` protegido. El workflow vuelve a ejecutar `npm run check:health-safety` sobre el commit candidato sin secretos, verifica artefactos mediante código confiable de `main` y publica una release prerelease inmutable con bundle, firma, informe sanitario y evidencia de promoción.

Production descarga ese candidato inmutable y vuelve a ejecutar la puerta sanitaria y la verificación contra el código fuente exacto. Para una activación normal exige que sea el candidato más reciente de Staging, que no sea ya el activo y que su secuencia supere todas las de Production. Las operaciones se serializan por canal; una política crítica usa el entorno protegido `Production Critical`. Solo tras publicar el deployment exitoso de Production se escribe el estado `gymnasia/policy-promotion` del commit fuente.

Un rollback es también una nueva activación firmada: el destino debe ser un bundle histórico distinto del activo que haya tenido éxito en Staging y Production. Conserva una secuencia nueva y declara `fromBundleId`, por lo que restaurar contenido anterior no rebaja la monotonía anti-rollback.

### Snapshot para una build y selección en el cliente

`npm run prepare:policy-snapshot -- --environment staging|production` no copia el prompt editable. Resuelve un deployment exitoso `gymnasia-policy` del canal solicitado, exige un payload con el candidato, commit, digest y URLs exactas de assets de la release, descarga el bundle y su firma con límites de tipo, tamaño y UTF-8, y comprueba el digest antes de verificar el paquete contra las raíces y el catálogo de tools. También exige un informe sanitario no autorizante y evidencia que vincule candidato, commit, digest y una puerta `npm run check:health-safety` superada.

Solo tras esas comprobaciones genera los módulos de prompt y runtime, incluido el prompt de repaso si está presente, el paquete firmado integrado y `policySnapshot.generated.json` bajo `apps/mobile/agent/generated/`. Son **salidas de build**, no fuentes editables. `check-bundled-snapshot.mjs` vuelve a verificar firma, canal y correspondencia entre paquete, metadatos y módulos generados; en `development` admite el snapshot local sin firma. El consumidor móvil verifica el paquete ligado a su entorno/canal antes de fusionar el runtime sanitario.

En `Staging` y `Production`, el cliente busca el último deployment exitoso del canal, pero acepta únicamente punteros con URLs de release esperadas y un payload de esquema exacto; el resultado, incluido un fallo, se cachea cinco minutos. El puntero sigue siendo la autoridad de identidad: en Web, tras validar su `sourceCommit`, `policyAssetUrls` sustituye esas URLs por los ficheros `policy/signing/current.*` de ese commit en `raw.githubusercontent.com`, porque los assets de Releases no exponen CORS. Después descarga el bundle, verifica su digest y firma, y conserva en almacenamiento una política activa, una anterior y una pendiente. Una secuencia remota inferior —o la misma secuencia con otro identificador de activación— se rechaza como rollback. Las actualizaciones ordinarias quedan pendientes hasta iniciar una conversación nueva; en el límite de turno solo se activan de inmediato las críticas o los rollbacks. Ante red, caché o paquete inválidos, se conserva la mejor copia previamente verificada o el snapshot integrado; si este último no verifica, la carga falla cerrada.

```mermaid
flowchart TD
    Deploy["Deployment exitoso del canal"] --> Pointer["Payload con URLs y digest"]
    Pointer --> Download["Descarga limitada"]
    Download --> Verify["Digest firma raíces y contrato"]
    Verify --> Generated["Snapshot generado para build"]
    Generated --> Bundled["Copia firmada integrada"]
    Verify --> Remote["Paquete remoto verificado"]
    Remote --> Decision{"Límite de activación"}
    Decision -->|"Nueva conversación"| Active["Activa y guarda anterior"]
    Decision -->|"Turno crítico o rollback"| Active
    Decision -->|"Otro caso"| Pending["Guarda como pendiente"]
    Bundled --> Fallback["Fallback verificado"]
    Pending --> Active
    Fallback --> Active
```

*La preparación de build y la selección en ejecución comparten verificación criptográfica, pero la segunda mantiene estado de activación y anti-rollback.*

## Auditoría y fallos operativos

Al terminar —incluso si la validación o publicación falla— el workflow ejecuta `audit-and-notify`. Registra un deployment distinto con task `gymnasia-policy-audit`, resultado, motivo, actor, commit, candidato y activación cuando sean válidos. El payload se limita a metadatos operativos: no debe contener el prompt, mensajes, claves, entradas, salidas ni datos de salud. La alerta de Telegram es idempotente; si falta configuración o falla el envío, queda reflejado en auditoría y no cambia por sí solo el resultado de política.

No existe bypass documentado del ruleset. Si un check falla, se debe reparar o reejecutar la PR, conservar el SHA y registrar el incidente y los comandos ejecutados; no se corrige con un push directo a `main`. Tras un cambio de gobierno, compruebe también en GitHub que el ruleset remoto y los emisores de estados son los esperados: el JSON versionado describe la configuración deseada, no acredita por sí solo su aplicación remota.

## Procedimiento de cambio vigente

1. Determine si el cambio toca `prompts/` o `policy/health-safety/`; esas son las rutas que requieren una promoción de Production para el SHA exacto.
2. Modifique la fuente canónica. Para reglas sanitarias, mantenga los esquemas, referencias, casos y runtime consistentes; no edite el bloque gestionado ni snapshots a mano.
3. Si cambia la política sanitaria, ejecute `npm run sync:health-safety`, que también sincroniza el prompt móvil. Si cambia la política de rutas o workflows, ejecute `npm run sync:prompt-policy` y revise las salidas generadas.
4. Ejecute las puertas focalizadas:

```bash
npm run check:health-safety
npm run test:health-safety
npm run check:chat-prompt
npm run check:prompt-policy
npm run test:prompt-policy
npm run policy:bundle:check
npm run check:policy-trust
```

5. Abra una PR y espere los estados obligatorios. La promoción a Staging/Production es una operación manual separada del merge y requiere sus environments, verificaciones y firmas.
6. Para producir una build firmada, deje que el flujo de release prepare el snapshot desde el deployment de Production; no sustituya ese paso por copiar un prompt local. Véase [Build, release y estrategia de validación](build-release-and-testing.md).

## Cobertura de pruebas y extensión segura

Las pruebas de `scripts/health-safety` cubren validación de política, revisión profesional de reglas aprobadas, exfiltración, deriva del bloque gestionado, referencias, tools y fixtures, corpus determinista e invariantes de generación. Las pruebas de promoción y firma ejercitan bundles/activaciones canónicos, alteraciones, certificados no autorizados o fuera de vigencia, incompatibilidad de canal/protocolo/tools, rollback y los contratos del workflow, incluida la separación entre Staging y Production. `apps/mobile/agent/chatSystemPrompt.test.ts` cubre el orden remoto–caché–integrado, rechazo por hash o metadatos, migración heredada y el hecho de que errores de diagnóstico o de persistencia no bloqueen una selección válida.

Al ampliar esta superficie, trate como cambio coordinado cualquier ajuste de esquema, regla, runtime, tool requerida, fuente del bundle o workflow. Añada casos y pruebas que demuestren el nuevo invariante, conserve la generación determinista y no convierta una evaluación LLM, un informe o una notificación en una autorización. La firma verificable y los checks de PR cubren capas distintas y deben mantenerse independientes.

## Contexto histórico

Los despliegues y bundles antiguos son evidencia histórica o candidatos explícitos de rollback, no fuentes alternativas desde las que copiar instrucciones al cliente. Los comentarios de incidentes, simulacros y procedimientos anteriores no sustituyen el flujo vigente descrito aquí. Para un cambio presente de prompt o salud, siempre prevalecen las fuentes canónicas y las comprobaciones ejecutables actuales.
procedimientos anteriores no sustituyen el flujo vigente descrito aquí. Para un cambio presente de prompt o salud, siempre prevalecen las fuentes canónicas y las comprobaciones ejecutables actuales.
