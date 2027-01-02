---
type: guía de contribución
title: Inicio rápido y mapa de tareas
description: Arranque de Expo y selección de pruebas para cambios en Gymnasia. Mapa hacia las páginas de arquitectura, dominios móviles, operaciones y servicios.
tags: [quickstart, contribution, mobile, testing, local-first]
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
sources:
  - id: openwiki-source-338e77d1d6cb373155f08ceb
    resource: repo://.github/workflows/agent-tests.yml
  - id: openwiki-source-88e87a6a49f8c4bba044cff2
    resource: repo://apps/anthropic_proxy/README.md
  - id: openwiki-source-45602fc0f28e2e3187ce8790
    resource: repo://apps/feedback-worker/README.md
  - id: openwiki-source-a6ba9053969a3e00cd971742
    resource: repo://apps/mobile/app.config.ts
  - id: openwiki-source-3de323c9f3752d72d82de839
    resource: repo://apps/mobile/app.json
  - id: openwiki-source-12bdb95b5f863aab1ff9964a
    resource: repo://apps/mobile/index.js
  - id: openwiki-source-e86fe7b76c693666bc2cb828
    resource: repo://apps/mobile/package.json
  - id: openwiki-source-24f6532ac4ba8d7b256b82fb
    resource: repo://apps/mobile/platform/alertSound.ts
  - id: openwiki-source-f0c30949361dd30d241675c9
    resource: repo://apps/mobile/platform/index.ts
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
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
---

# Inicio rápido y mapa de tareas

Gymnasia tiene una única aplicación de producto, `apps/mobile`, registrada para Android, iOS y web. Es *local-first*: el estado de entrenamiento, dieta, medidas, conversaciones, preferencias y la configuración BYOK pertenecen al cliente; no hay una API de producto ni sincronización central obligatoria. Antes de introducir red, identidad o sincronización, consulte [Arquitectura local-first y fronteras del sistema](architecture/overview.md).

Esta página decide **dónde empezar** y **qué clase de evidencia falta**. No sustituye el contrato, los invariantes ni la matriz de pruebas de la página propietaria. El código y las pruebas ejecutables prevalecen sobre planes, tableros e informes históricos. El Worker de feedback es una excepción remota opcional para crear incidencias privadas de GitHub; no es backend de producto y su ausencia o fallo no debe impedir usar la aplicación.

## Arranque local

Desde la raíz, instale el lockfile y arranque Expo:

```bash
npm ci
npm run dev:mobile
```

La entrada `apps/mobile/index.js` registra `App`. Los destinos de desarrollo fijan `APP_ENV=development`; use el que corresponda y compruebe tipos antes de ampliar la validación:

```bash
npm --workspace apps/mobile run web
npm --workspace apps/mobile run android
npm --workspace apps/mobile run ios
npm --workspace apps/mobile run build:web
npm --workspace apps/mobile exec tsc --noEmit
```

Para Expo Go en un dispositivo físico, reenvíe los argumentos a Expo:

```bash
npm --workspace apps/mobile run start -- --tunnel --clear
```

Los scripts de arranque usan `APP_ENV=development`; `build:web` usa esa variante por defecto, pero respeta un `APP_ENV` explícito. La configuración exige `development`, `staging` o `production` y asigna a cada variante su identificador y espacio de almacenamiento. Development usa por defecto un proveedor falso; `DEV_PROVIDER_MODE=byok` permite probar con claves propias. La exportación web y TypeScript no acreditan permisos, foco de audio, almacenamiento seguro, instalación, actualización ni entrega de notificaciones en nativo.

## Mapa de enrutamiento

| Si el cambio afecta a… | Página propietaria | Añada como evidencia mínima |
| --- | --- | --- |
| Capas, persistencia local, dependencias entre módulos, red o una nueva capacidad nativa | [Arquitectura local-first y fronteras del sistema](architecture/overview.md) | TypeScript, `npm test` y `npm run check:mobile-boundaries`; ejecute además `npm run check:data-inventory` si añade claves, hosts HTTPS o permisos. |
| Shell Expo, navegación, hidratación, diferencias web/móvil o aviso de descanso en primer plano | [Shell y navegación móvil](mobile/application-shell.md) | Prueba focalizada del shell o del puerto afectado; `npm --workspace apps/mobile run build:web` y la E2E de shell si cambia un recorrido web. |
| Reproducción o previsualización de sonidos de aviso, limpieza del reproductor o foco de audio | [Shell y navegación móvil](mobile/application-shell.md) | Pruebas de `alertSound` y del puerto de plataforma; después, build Android y prueba física con otra aplicación reproduciendo audio. |
| Permisos, plugins Expo, sonidos empaquetados, manifest, cuota AsyncStorage o prebuild Android | [Configuración nativa, permisos y cuota Android](operations/android-permissions.md) | `check` y `test` de permisos y configuración nativa, inventario y prebuild limpio; inspección del artefacto y dispositivo si se publica. |
| Build Production, AAB/APK, firma, publicación, actualización instalada o selección de pruebas | [Build, release y estrategia de pruebas](operations/build-release-and-testing.md) | Gates de fuente, build y verificación de artefacto; instalación o actualización en dispositivo para migraciones, permisos, alarmas, notificaciones o audio. |
| Diagnóstico local, trazas, degradación, muestra LangSmith o una anomalía del loop de tools | [Comportamiento operativo, trazas y degradación](operations/runtime-behavior.md) y [Runtime del agente Coach](agent/runtime.md) | Prueba del contrato del loop o de la traza; trate una extracción de runs como muestra, no como tasa de flota ni prueba de disponibilidad del proveedor. |
| Turno Coach, contexto, consentimiento, *tools*, proveedores o streaming | [Runtime del agente Coach](agent/runtime.md) | Prueba focalizada; añada `npm run test:agent:e2e` solo si cambia el recorrido web controlado. |
| Backup, recuperación, cifrado portable, borrado o privacidad | [Estado local y copias](mobile/local-state-and-backup.md) | Pruebas del formato o recuperación y la E2E/validación de privacidad que cubra el flujo. |
| Entrenamiento, dieta, medidas o sus recorridos de interfaz | [Entrenamiento](mobile/training.md), [dieta](mobile/diet-and-food-estimation.md) o [mediciones](mobile/measurements.md) | `npm test` más la E2E específica del flujo cuando exista. |
| Catálogos offline, BLS, CIQUAL, recetas, ejercicios o imágenes | [Catálogos nutricionales y de ejercicios](content/repositories.md) | Check y regresiones del artefacto, más `npm run test:catalogs:e2e` para su consumidor. BLS, CIQUAL y sus imágenes mantienen controles propios; `check:ciqual:mobile` incluye el índice móvil de imágenes. |
| Prompt, reglas sanitarias o promoción de política | [Gobierno de cambios sensibles y política de prompt](operations/prompt-policy-governance.md) | Checks de política y salud aplicables, además de la prueba del consumidor. |
| Proxy CORS de Anthropic en desarrollo web | [Proxy Anthropic y frontera de transporte](services/anthropic-proxy.md) | `npm run check:anthropic-proxy && npm run test:proxy`. No lo convierta en infraestructura de producción. |
| Feedback opcional o tablero de Linear | [Worker de feedback](services/feedback-worker.md) o [tablero](services/architecture-board.md) | La suite del componente correspondiente; el tablero estático no es evidencia del runtime móvil. |

## Fronteras que no se intercambian

- **Avisos no son solo notificaciones.** El shell usa el puerto `alertSound` para el aviso en primer plano y la previsualización. Su implementación mantiene un único reproductor, libera listener y recursos al terminar, al fallar o tras 15 segundos, y desactiva el audio si no observó final para soltar foco. La prueba con dobles verifica ese ciclo, pero no demuestra audibilidad ni comportamiento de foco en hardware.
- **La configuración fuente no es el artefacto.** `app.json` declara cuatro permisos Android, bloquea seis y configura `expo-audio` sin micrófono ni grabación; `app.config.ts` exige una variante válida y añade `expo-notifications` con los sonidos de `notificationSounds.json`. El prebuild, el manifest fusionado, AAB/APK y dispositivo son fronteras de evidencia sucesivas. Dirija cualquier cambio de esta cadena a la página Android, no al shell ni a esta guía.
- **Una E2E web no es Android.** Las E2E exportan el cliente y ejercitan un navegador con fixtures o interceptaciones. Prueban el recorrido controlado, no un proveedor real, permisos, SecureStore, alarmas, audio, instalación ni actualización nativos.
- **Las trazas no son telemetría de flota.** Las trazas locales y una extracción LangSmith sirven para investigar un caso y formular una hipótesis. No publique payloads sensibles ni convierta tokens ausentes, una muestra seleccionada o un estado puntual de proveedor en coste, disponibilidad o SLO.

## Elegir pruebas sin convertir la guía en un inventario

`npm test` cubre la suite determinista móvil, el *dev store*, las fronteras arquitectónicas móviles y las evaluaciones de memoria. Las E2E de agente, catálogos, entrenamiento, dieta, recuperación, borrado, privacidad, consentimiento sanitario y shell son scripts separados: elija la que cubra el flujo alterado. En catálogos, `check:catalogs` valida sin materializar y `sync:catalogs` escribe los artefactos; el generador puede limitar la escritura a un dominio, pero el check sigue validando todos.

La CI también instala con `npm ci` y ejecuta sus checks deterministas, la E2E del *dev store*, las suites de feedback, OpenWiki y release, y el typecheck móvil. Esa cobertura no reemplaza la prueba focalizada ni la evidencia nativa o de proveedor exigida por un cambio.

Cuando se introduzca o elimine almacenamiento local, un host HTTPS o permisos, mantenga el inventario publicable alineado con el código:

```bash
npm run check:data-inventory
npm run test:data-inventory
```

Antes de editar, siga la página propietaria hasta sus invariantes. Antes de cerrar, vuelva a esta tabla para comprobar si el cambio cruzó una frontera de Android, release o runtime que una prueba web verde no puede acreditar.
