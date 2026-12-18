# PostgreSQL y Prisma

## Preparación y migraciones

El [MVP](../../../docs/MVP.md) parte de una base PostgreSQL 16 vacía con la intercalación ICU `pg_catalog."und-x-icu"`. Configurar [la conexión](../README.md#preparación-y-ejecución) y comprobar que `DATABASE_URL` apunta al destino previsto. Desde `apps/api`:

```sh
pnpm exec prisma validate
pnpm prisma:generate
pnpm prisma:deploy
pnpm exec prisma migrate status
```

El [esquema Prisma](../prisma/schema.prisma) describe los modelos. Las [migraciones SQL](../prisma/migrations) también crean índices de expresión, triggers y restricciones diferidas. `prisma db push` no sustituye ese historial y un diff vacío no comprueba esos objetos. Para crear migraciones en desarrollo, usar `pnpm prisma:migrate`.

Al actualizar Prisma, mantener `prisma`, `@prisma/client` y `@prisma/adapter-pg` en la misma versión y comprobar la compatibilidad con `pg`. Regenerar el cliente, verificar los comandos anteriores en una base aislada vacía y ejecutar las [pruebas de integración](TESTING.md#integración-con-postgresql).

### Antes de actualizar una base existente

**Revisar las migraciones pendientes sobre una copia y detener los escritores incompatibles.** Confirmar el destino y la conservación de los datos antes de desplegar.

- Las migraciones de [Salud](../prisma/migrations/20261114000000_health_lifecycle/migration.sql) y [Reproducción](../prisma/migrations/20261214000000_breeding_cycles/migration.sql) **eliminan los registros anteriores** de `health_records` y `breedings`, respectivamente. Conservan los animales, la genealogía y las marcas de eliminación.
- Si está pendiente el [índice de nombres](#migración-del-índice-de-nombres), revisar los duplicados por cuenta.
- La [simplificación de Sync](../prisma/migrations/20261217000000_simplify_sync_tracking/migration.sql) exige `sync_receipts` vacía y `createdVersion` entre 1 y `version`. Si falla, revisar los datos antes de reintentar. La API anterior depende de la columna que se retira.

## Escrituras por cuenta

Las escrituras ganaderas de REST y Push usan [withPrismaOwnerTransaction](../src/infrastructure/database/ownerTransaction.ts) con `ReadCommitted`. Antes de leer datos de negocio, la transacción bloquea la fila de la cuenta en `sync_clocks`. Si falta, la operación se cancela. Los escritores externos deben respetar el mismo bloqueo.

Los adaptadores de la operación comparten el cliente transaccional hasta la confirmación. Si falla una validación, una escritura o una restricción diferida, PostgreSQL revierte también las versiones y las marcas de eliminación.

Por ejemplo, si se registra primero un animal, ya no se puede borrar su especie. Si se elimina primero la especie, falla el alta del animal. El bloqueo permite que la segunda operación valide el resultado confirmado de la primera.

## Identidad y fechas de registros sincronizables

Cada registro sincronizable tiene su propio UUID, incluidos los empadres y los vínculos entre partos y crías. Al recrear una ficha eliminada se asigna otro UUID.

| Dato                                 | Uso                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| `clientCreatedAt`, `clientUpdatedAt` | Creación y edición en el dispositivo. La primera marca es inmutable.               |
| `createdAt`, `updatedAt`             | Auditoría de las escrituras en el servidor.                                        |
| Fechas de negocio                    | Columnas `DATE` y valores `YYYY-MM-DD` en el core, sin conversión de zona horaria. |
| `version`                            | Orden de sincronización por cuenta, independiente del reloj del dispositivo.       |

## Cuentas y sesiones

`AuthPrismaRepository` crea la cuenta y su primera sesión de forma atómica. El inicio de sesión, la renovación y el cambio de contraseña bloquean la fila del usuario y comprueban que el hash verificado siga vigente.

Las contraseñas se protegen con bcrypt. De cada token de renovación se guarda únicamente su huella SHA-256 hexadecimal. Ver [cuentas y sesiones](../../../docs/domain/AUTH_USER.md).

## Integridad del ganado

### Migración del índice de nombres

El [índice único por cuenta](../prisma/migrations/20261215000000_species_name_uniqueness/migration.sql) y la búsqueda del repositorio usan `species_name_key`. La función recorta extremos y convierte a minúsculas con ICU sin alterar el nombre almacenado. La migración se detiene si detecta duplicados; no fusiona ni renombra fichas.

### Animales y salud

- Las claves foráneas restringen el borrado de una especie con animales y de un animal con hijos o referencias de Salud, Reproducción o Producción histórica.
- `sync_assert_relationships` protege la pertenencia a la cuenta y la genealogía en REST y Sync. Los triggers sanitarios comprueban la cronología tanto al modificar una intervención como al corregir el nacimiento o la salida del animal.
- Una fecha programada puede superar la salida; una intervención realizada no. Las tareas canceladas conservan su fecha programada. Las [transiciones sanitarias](../../../docs/domain/HEALTH.md#estados-y-operaciones) se validan en el core.

### Reproducción

Un índice único parcial impide dos ciclos abiertos para la misma hembra. `breeding_offspring.animalId` es único: una cría solo puede estar vinculada a un parto. El vínculo restringe el borrado de ambas fichas. Eliminar un ciclo sin vínculos elimina sus empadres en cascada.

Los empadres y vínculos derivan el propietario del ciclo. Las restricciones diferidas comprueban fechas, cantidades y compatibilidad de las crías al confirmar. El repositorio conserva los UUID de las filas sin cambios. Ver [reglas de Reproducción](../../../docs/domain/BREEDING.md).

## Seguimiento de cambios

`sync_clocks` mantiene una versión por cuenta. `sync_records` conserva por tabla e ID el propietario, la última versión y una copia JSONB del estado vigente. Esta copia permite obtener los cambios de las seis colecciones sin consultar cada ficha y comparar los reintentos de Push.

`sync_prepare` preserva la identidad y asigna las fechas del servidor. `sync_capture` actualiza el reloj y la copia solo tras una escritura efectiva, en la misma transacción. `changedAt` sirve para diagnóstico.

Una eliminación conserva el ID y su versión con `deleted = true` y `data = NULL`. Estas marcas no caducan: el dispositivo puede pasar largos periodos sin conexión. También se registran las bajas de empadres eliminados en cascada.

### Lectura de Pull

[SyncPrismaReader](../src/modules/sync/infrastructure/persistence/SyncPrismaReader.ts) lee el reloj y las filas de la cuenta en una misma transacción `RepeatableRead`. Una escritura confirmada entre ambas consultas aparecerá en el siguiente Pull. Varios registros pueden compartir versión; se deben aplicar todos antes de [avanzar el cursor](../../../docs/sync/SYNC.md#consistencia-de-pull).

### Una transacción por envío

1. [SyncPrismaUnitOfWork](../src/infrastructure/database/SyncPrismaUnitOfWork.ts) bloquea la cuenta y obtiene su versión. Se comprueban los registros afectados, incluidos los empadres que se eliminarían en cascada.
2. El core valida el estado final y ordena las escrituras por dependencia. Por ejemplo, si el envío incluye la apertura de un ciclo y la venta posterior de la hembra, el ciclo se abre mientras la hembra sigue activa.
3. [SyncPrismaTransaction](../src/modules/sync/infrastructure/persistence/SyncPrismaTransaction.ts) agrupa hasta 500 altas consecutivas de animales o intervenciones de la misma tabla. El servidor devuelve 204 solo después de confirmar todo el envío.

La transacción dispone de 30 segundos. Ver [capacidad de Push](../../../docs/sync/SYNC.md#capacidad-de-push) y [pruebas con PostgreSQL](TESTING.md#integración-con-postgresql).
