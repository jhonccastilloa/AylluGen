# Pruebas y verificación del backend

## Comprobaciones generales

Con las [variables de entorno](../README.md#preparación-y-ejecución) configuradas, ejecutar desde la raíz del monorepo:

```sh
pnpm install --frozen-lockfile
pnpm test:shared
cd apps/api
pnpm prisma:generate
pnpm build
pnpm exec tsc -p tsconfig.test.json
pnpm lint
pnpm exec jest tests/unit --runInBand
```

`pnpm test:shared` compila Core y Shared y comprueba límites de dependencias, contratos, exportaciones y tipos. Los comandos directos `pnpm exec` necesitan los paquetes ya compilados. Las pruebas unitarias de presentación usan dobles: comprueban el contrato HTTP, no los bloqueos de la base de datos.

## Integración con PostgreSQL

Configurar estas variables en el proceso que ejecuta Jest. Pueden apuntar a la misma **base aislada** con ICU y permisos para crear y eliminar esquemas. Cada suite crea su propio esquema temporal, aplica el historial SQL y lo elimina al terminar. Una variable ausente omite sus suites; no se recurre a `DATABASE_URL`.

| Variable                     | Cobertura principal                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `AUTH_TEST_DATABASE_URL`     | Registro, migración de sesiones, renovación concurrente, cambio de contraseña y rollback. |
| `SPECIES_TEST_DATABASE_URL`  | Unicidad por cuenta, edición parcial y eliminación concurrente con altas de animales.     |
| `ANIMAL_TEST_DATABASE_URL`   | Migración, genealogía, restricciones, identificadores, fechas e historial.                |
| `HEALTH_TEST_DATABASE_URL`   | Reinicio sanitario, agenda, cronología bidireccional y completar frente a cancelar.       |
| `BREEDING_TEST_DATABASE_URL` | Reinicio de ciclos, partos, transiciones, agenda, parentesco y crías concurrentes.        |
| `SYNC_TEST_DATABASE_URL`     | Seguimiento, Pull, Push y flujo HTTP con las seis colecciones.                            |

Desde `apps/api`, con las seis variables configuradas:

```sh
pnpm exec jest --runInBand
```

Comprobar que no haya suites ni pruebas omitidas. Las ejecuciones focalizadas sirven para diagnosticar cambios y no sustituyen la verificación completa.

## Pruebas focalizadas

```sh
pnpm exec jest --runInBand openapi pagination domain-enums
pnpm exec jest --runInBand auth-account auth-config jwt-token-service auth-persistence
pnpm exec jest --runInBand specie-errors specie-entity specie-deletion specie-persistence
pnpm exec jest --runInBand animal health
pnpm exec jest --runInBand breeding
```

## Sincronización

```sh
pnpm exec jest --runInBand tests/unit/validation/sync-contract.test.ts tests/unit/presentation/sync-pull.test.ts tests/unit/validation/openapi.test.ts
pnpm exec jest --runInBand tests/unit/application/sync-push.test.ts tests/unit/presentation/sync-push.test.ts
pnpm exec jest --runInBand tests/integration/sync-tracking.test.ts tests/integration/sync-pull.test.ts tests/integration/sync-push.test.ts tests/integration/sync-livestock.test.ts tests/integration/sync-health.test.ts tests/integration/sync-breeding.test.ts tests/integration/sync-http.test.ts
```

Las pruebas unitarias verifican los ejemplos, el contrato v1, la autenticación y los errores HTTP. Las suites de integración crean esquemas temporales y se omiten si falta la variable. [Seguimiento](../tests/integration/sync-tracking.test.ts) comprueba la migración con datos previos, las bajas, las inserciones ignoradas y el rollback. [Pull](../tests/integration/sync-pull.test.ts) verifica las seis colecciones, el aislamiento entre cuentas y una escritura confirmada entre la lectura del reloj y la de los registros. [Push](../tests/integration/sync-push.test.ts) ejercita el bloqueo, los conflictos, los reintentos y el rollback con filas de prueba ya ordenadas. [Species y Animal](../tests/integration/sync-livestock.test.ts) ejecuta el caso de uso con fichas desordenadas, intercambios de claves, conflictos y ciclos genealógicos, y comprueba el resultado mediante Pull.

[Salud](../tests/integration/sync-health.test.ts) verifica transiciones, actividad previa y final, correcciones conjuntas, referencias de otras cuentas, borrados y reintentos mediante Push y Pull del core.

[Reproducción](../tests/integration/sync-breeding.test.ts) verifica las seis colecciones juntas, partos múltiples, correcciones de progenitores, apertura y baja en el mismo envío, unicidad de ciclos y vínculos, borrados y reintentos.

[Sync por HTTP](../tests/integration/sync-http.test.ts) prueba Pull → Push → Pull en la aplicación Express con PostgreSQL, incluidos cambios REST concurrentes, reintentos, aislamiento entre cuentas y envíos mayores de 100 KiB. [La suite de transporte](../tests/unit/presentation/sync-push.test.ts) comprueba la autenticación previa al análisis, el límite exacto de bytes y los errores sin confirmación.

Los ejemplos de [Pull](../../../docs/sync/examples/sync-pull.json) y [Push](../../../docs/sync/examples/sync-push.json) son entradas de las pruebas. Si cambia el contrato, actualizar los ejemplos y las pruebas en el mismo cambio. La comprobación en dispositivo requiere los [seis escenarios con SQLite](../../../docs/sync/SYNC.md#pruebas-pendientes-del-refactor-móvil).

## Despliegue con Compose

**Pendiente: construir la imagen y comprobar el arranque y la comunicación entre contenedores.** Compose v2.40.3 validó la configuración con variables de prueba. Las pruebas de integración se ejecutaron con PostgreSQL 16.16 nativo.

Usar una copia aislada del proyecto, sin `apps/api/postgres` previo, y configurar [el entorno de Compose](../README.md#conexión-con-postgresql-de-compose). Con Docker Engine activo, desde `apps/api`:

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose logs backend
```

Comprobar que PostgreSQL esté saludable, que se apliquen las migraciones y que la API responda en `/api-docs`. Registrar una cuenta de prueba y consultar `GET /api/users/me` con su token para verificar la comunicación entre contenedores. Al terminar, ejecutar `docker compose down` en la copia aislada. El directorio montado conserva los datos.

[Ejecución](../README.md) · [Base de datos](DATABASE.md)
