# Móvil — instrucciones para agentes

## Alcance del refactor

- La [aplicación actual](README.md) usa un protocolo anterior. Guiarse por el [MVP](../../docs/MVP.md) y la [arquitectura de Ayllu](../../docs/ARCHITECTURE.md). Acordar los cambios de negocio o arquitectura antes de implementarlos.
- Consultar las [reglas de negocio](../../README.md#reglas-de-negocio) y reutilizar `packages/core`, incluido el cálculo local de consanguinidad. Evitar duplicar reglas en pantallas o repositorios.

## Convenciones

- Usar React Native con TypeScript (`.ts` y `.tsx`). Nombrar componentes y pantallas en `PascalCase`, y hooks en `camelCase` con prefijo `use`.
- Usar `@/*` para imports desde `src`, `import type` para tipos y las [entradas públicas de los paquetes](../../packages/README.md#entradas-públicas). No importar `dist` directamente.
- Seguir la configuración local de ESLint y Prettier. Colocar las pruebas Jest junto al código (`*.test.ts` o `*.test.tsx`) o en `__tests__`.

## Trabajo sin conexión y sincronización

- Tras la descarga inicial, consultar y guardar los datos ganaderos en WatermelonDB con SQLite. El [trabajo sin conexión](../../docs/MVP.md#alcance-del-trabajo-sin-conexión) continúa aunque venzan los tokens.
- Aislar datos, cursores y pendientes por cuenta. Mantener cada solicitud en curso vinculada a su cuenta y base originales, incluso si cambia la sesión.
- Aplicar el [contrato de Sync v1](../../docs/sync/SYNC.md) con `synchronize()` y `sendCreatedAsUpdated: true`. Usar el seguimiento nativo de WatermelonDB, sin colas paralelas.
- Conservar UUID y fechas del dispositivo al aplicar Pull. No modificar la copia de cambios que WatermelonDB usa para confirmar Push. Solo Pull avanza el cursor.
- Ante errores, conservar el trabajo pendiente. Para el [cierre voluntario](../../docs/domain/AUTH_USER.md#cierre-de-sesión-voluntario), exigir que el servidor haya confirmado todos los cambios, incluidas las bajas. No reiniciar la base automáticamente.

## Preparación y verificación

- Seguir la [guía de entorno](README_SETUP.md). Desde la raíz, ejecutar `pnpm install --frozen-lockfile` y `pnpm build:shared`. Tras modificar paquetes compartidos, recompilar o usar `pnpm watch:shared`.
- Desde `apps/mobile`, ejecutar `pnpm test --runInBand`, `pnpm exec tsc --noEmit` y `pnpm lint` según el cambio. Usar una API aislada para pruebas que escriban datos.
- Distinguir las pruebas en memoria de los [escenarios con SQLite en dispositivo](../../docs/sync/SYNC.md#pruebas-pendientes-del-refactor-móvil). Informar qué se verificó y qué quedó pendiente.
- Usar Conventional Commits en inglés. Reservar [Fastlane](deploy/fastlane/fastlane_setup.md) para distribuciones autorizadas.
