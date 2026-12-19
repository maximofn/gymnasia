---
type: guía de contribución
title: Guía rápida para cambiar Gymnasia
description: Ruta de entrada para localizar el dominio de un cambio en Gymnasia y aplicar la validación mínima que corresponde. Orienta cambios en la app Expo local-first, el agente, el contenido y las integraciones auxiliares.
tags: [quickstart, contribution, mobile, testing, local-first]
sources:
  - id: openwiki-source-338e77d1d6cb373155f08ceb
    resource: repo://.github/workflows/agent-tests.yml
  - id: openwiki-source-88e87a6a49f8c4bba044cff2
    resource: repo://apps/anthropic_proxy/README.md
  - id: openwiki-source-45602fc0f28e2e3187ce8790
    resource: repo://apps/feedback-worker/README.md
  - id: openwiki-source-12bdb95b5f863aab1ff9964a
    resource: repo://apps/mobile/index.js
  - id: openwiki-source-e86fe7b76c693666bc2cb828
    resource: repo://apps/mobile/package.json
  - id: openwiki-source-bd210931c947e300164b7a63
    resource: repo://apps/mobile/scripts/catalogs.e2e.mjs
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-2cc0790639fb245db6d26267
    resource: repo://scripts/catalogs/generate.mjs
  - id: openwiki-source-92ee27e969d35b12e4aae573
    resource: repo://scripts/data-inventory/check.mjs
generated: { by: "openwiki/0.6.0", at: "2026-12-19T13:40:42.272Z" }
verified:
  - by: openwiki/0.6.0
    at: 2026-12-19T13:40:42.272Z
---

# Guía rápida para cambiar Gymnasia

Gymnasia tiene una única aplicación de producto en `apps/mobile`, registrada por `index.js` para Android, iOS y web. Es *local-first*: los datos de entrenamiento, dieta, medidas, conversaciones, preferencias y la configuración BYOK son del cliente; no hay una API de producto ni sincronización central obligatoria. Antes de añadir red, identidad, sincronización o una dependencia remota, lea [Arquitectura local-first y fronteras del sistema](architecture/overview.md).

Esta página enruta una tarea; no sustituye el contrato de su dominio. El código, sus checks y sus pruebas ejecutables son la fuente de verdad. `arquitectura-agente/`, planes, roadmaps e informes históricos pueden servir para investigar, pero no definen el comportamiento del producto.

Para acotar un cambio, primero identifique en la tabla el sistema que posee el contrato; siga su página hasta los invariantes y la prueba focalizada, y añada después los controles transversales que cruce (límites móviles, inventario de datos, configuración nativa o política). No sustituya esa evidencia por una exportación web o por una suite raíz verde.

## Arranque y señal inicial

Desde la raíz, instale exactamente el lockfile y arranque Expo:

```bash
npm ci
npm run dev:mobile
```

Los destinos de desarrollo del workspace móvil fijan `APP_ENV=development`. Use el destino necesario y haga typecheck antes de ampliar la validación:

```bash
npm --workspace apps/mobile run web
npm --workspace apps/mobile run android
npm --workspace apps/mobile run ios
npm --workspace apps/mobile run build:web
npm --workspace apps/mobile exec tsc --noEmit
```

Para Expo Go en un dispositivo físico, reenvíe los argumentos a Expo tras el segundo separador:

```bash
npm --workspace apps/mobile run start -- --tunnel --clear
```

`build:web` y TypeScript no ejercitan permisos, `SecureStore`, notificaciones, audio, instalación ni actualización nativos. Si se toca una frontera nativa, siga [Build, release y estrategia de pruebas](operations/build-release-and-testing.md) y compruebe una build y un dispositivo representativos.

## Enrutamiento por tarea

| Si el cambio afecta a… | Empiece por | Validación mínima a sumar |
| --- | --- | --- |
| Capas mobile, estado local, variantes, red o dependencias entre módulos | [Arquitectura local-first](architecture/overview.md) | TypeScript, `npm test` y `npm run check:mobile-boundaries` |
| Backup, recuperación, cifrado portable, borrado o privacidad | [Estado local y copias](mobile/local-state-and-backup.md) y [cifrado y recuperación](mobile/portable-encryption-and-recovery.md) | `npm test`, la E2E de recuperación, borrado o privacidad afectada, y el inventario si cambian claves, hosts o permisos |
| Shell Expo, destinos, navegación o diferencias web/móvil | [Shell y navegación móvil](mobile/application-shell.md) | TypeScript, `npm --workspace apps/mobile run build:web` y `npm run test:shell:e2e` si cambia el recorrido |
| Entrenamiento, plantillas, series, descansos o historial | [Entrenamiento móvil](mobile/training.md) | `npm test` y la E2E `test:train:*:e2e` que cubra el flujo |
| Dieta, comidas, estimación o catálogo que consume Dieta/Coach | [Dieta, catálogo y estimación de alimentos](mobile/diet-and-food-estimation.md) | `npm run test:diet:e2e`; añada la prueba del agente si interviene una *tool* |
| Medidas, fotos de progreso o rendimiento del historial | [Medidas y fotos de progreso](mobile/measurements.md) | `npm test` y `npm run test:measurements:performance:e2e` cuando cambien sus contratos web o de rendimiento |
| Turno Coach, contexto, *tools*, consentimiento, proveedores o streaming | [Runtime del agente Coach](agent/runtime.md) y [transporte, streaming y proveedores](agent/provider-streaming.md) | Prueba focalizada y `npm run test:agent:e2e` si cambia un recorrido web |
| Configuración de proveedor o BYOK | [Configuración de proveedores](agent/provider-configuration.md) | Pruebas del contrato afectado; una E2E con dobles no demuestra disponibilidad real del proveedor |
| Prompt, reglas sanitarias, bundle firmado o promoción de política | [Gobierno de cambios sensibles y política de prompt](operations/prompt-policy-governance.md) | `npm run check:health-safety && npm run test:health-safety`, más los checks de política aplicables |
| Datos o artefactos offline de alimentos, ejercicios, recetas, BLS o CIQUAL | [Catálogos nutricionales y de ejercicios](content/repositories.md) | Check y regresiones del artefacto, más `npm run test:catalogs:e2e` para el consumidor |
| Imágenes de alimentos o ejercicios | [Generación y validación de imágenes](content/image-generation.md) | El check de catálogo, BLS o CIQUAL correspondiente; proyecte explícitamente imágenes CIQUAL a móvil cuando proceda |
| Permisos, plugins Expo, configuración nativa, build o release | [Build, release y estrategia de pruebas](operations/build-release-and-testing.md) | Checks de permisos/configuración nativa, typecheck y build/dispositivo representativos |
| Proxy CORS de Anthropic para depuración web | [Proxy Anthropic y frontera de transporte](services/anthropic-proxy.md) | `npm run check:anthropic-proxy && npm run test:proxy` |
| Feedback opcional o entrega a GitHub | [Worker de feedback](services/feedback-worker.md) | `npm --workspace apps/feedback-worker run test` |
| Tablero estático o conciliación con Linear | [Tablero de arquitectura y sincronización con Linear](services/architecture-board.md) | `npm run test:linear && npm run test:board-automation && npm run test:board && npm run test:board:e2e` |
| Automatización de esta wiki | [Automatización de OpenWiki](operations/openwiki-automation.md) | `npm run test:openwiki` |

## Elegir evidencia y pruebas

`npm test` encadena la suite determinista móvil, el check y las pruebas del *dev store*, los tests de límites arquitectónicos móviles y las evaluaciones de memoria. No ejecuta las E2E web específicas. Agente, catálogos, entrenamiento, dieta, recuperación de memoria o almacenamiento, borrado, privacidad, consentimiento sanitario y shell se ejecutan mediante scripts separados. Añada el que cubra el flujo modificado en lugar de deducir cobertura desde la suite raíz.

Las E2E web exportan y ejercitan el cliente en un navegador con fixtures e interceptaciones de red. Demuestran el recorrido controlado del cliente bajo esas condiciones; no la disponibilidad de proveedores externos ni capacidades de Android o iOS. Las evaluaciones con LLM también están separadas de la CI determinista.

La CI instala con `npm ci` y ejecuta, además de sus checks deterministas, `test:dev-store:e2e`, la suite del Worker, los tests de OpenWiki, la verificación de release y el typecheck móvil. Esa cobertura automatizada no elimina la necesidad de escoger la prueba focalizada y la comprobación nativa o de proveedor que exija el cambio.

Cuando se introduzca o elimine almacenamiento local, un host HTTPS o permisos, mantenga el inventario publicable alineado con el código:

```bash
npm run check:data-inventory
npm run test:data-inventory
```

Para texto legal o una experiencia de privacidad publicada, añada `npm run check:legal && npm run test:legal` y, si aplica, `npm run test:privacy:e2e`.

### Catálogos: comprobar antes de escribir

Los checks detectan *drift* sin materializar salidas. `check:catalogs` siempre valida todos los dominios y no acepta `--domain`; `sync:catalogs` escribe todas las salidas. El generador permite limitar solo la escritura a un dominio:

```bash
npm run check:catalogs
npm run test:catalogs
npm run test:catalogs:e2e
npm run sync:catalogs
node scripts/catalogs/generate.mjs --write --domain alimentos
```

BLS y CIQUAL mantienen importadores y checks independientes. Una modificación de CIQUAL o de imágenes requiere su ruta específica: `check:ciqual:mobile` también encadena el índice móvil de imágenes, mientras `sync:ciqual:images:mobile` escribe expresamente esa proyección. Consulte la matriz de [catálogos](content/repositories.md) o la guía de [imágenes](content/image-generation.md) antes de regenerar.

## Fronteras que deben conservarse

- `apps/feedback-worker` es un canal remoto opcional que crea incidencias privadas de GitHub, no un backend de producto. La app debe seguir siendo utilizable sin configuración o ante un fallo del canal.
- El proxy de Anthropic sirve solo para depuración web mediante loopback; no debe ser infraestructura desplegada ni requisito de la app publicada.
- Catálogos y política son entradas validadas y cacheables, no sincronización de datos personales. Conserve validación de esquema, procedencia, integridad y *fallback*.
- `arquitectura-agente/` es un espejo versionado de Linear, no el runtime de la aplicación. Contraste sus estados con contratos y pruebas del dominio antes de describir comportamiento ejecutable.

Antes de modificar código, siga la página elegida hasta sus invariantes y pruebas focalizadas. Después, vuelva a esta guía para no sustituir una señal nativa, de release o de política por una prueba web verde.
