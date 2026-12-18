# Sync — contrato de datos y seguimiento de cambios

El [MVP](MVP.md#sincronización-por-registros-con-watermelondb) utiliza el [protocolo estándar de WatermelonDB](https://watermelondb.dev/docs/Sync/Backend). La API expone Pull y Push para las seis colecciones. El [controlador](../src/modules/sync/presentation/http/SyncController.ts) usa [DTOs](../src/modules/sync/presentation/http/syncDto.ts) y [esquemas Zod](../src/modules/sync/presentation/http/syncSchema.ts) compartidos con OpenAPI.

## Contrato de datos v1

Las dos solicitudes usan `Content-Type: application/json` y `Authorization: Bearer <accessToken>`. El servidor obtiene el `userId` del token. La versión `1` identifica el primer esquema local de este contrato. No es la versión de los datos de una cuenta ni el número de migración de Prisma.

### Pull — `POST /api/sync/pull`

```json
{ "lastPulledAt": null, "schemaVersion": 1, "migration": null }
```

- Primera descarga: `lastPulledAt` es `null` o `0`. En las siguientes se envía la marca del último Pull aplicado completamente. La versión 1 es la base inicial, por lo que `migration` debe ser `null`. Otras versiones o migraciones requieren soporte explícito antes de aceptarse.
- Respuesta 200 con `Cache-Control: no-store`: `{ changes, timestamp }`. `changes` incluye las seis colecciones, aunque sus listas estén vacías. `timestamp` es la versión de `sync_clocks` de la cuenta, un entero entre 1 y `Number.MAX_SAFE_INTEGER`. Se guarda sin convertirlo a fecha, solo después de aplicar toda la respuesta.
- [Ejemplo completo de descarga inicial](examples/sync-pull.json): una madre, su ciclo con un empadre y un parto, una cría vinculada y su revisión sanitaria programada.

Ante un error, conservar la última marca aplicada. No se devuelve una descarga parcial.

| HTTP | Motivo                                                                                                                                             |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`: solicitud inválida, campos adicionales, versión o migración incompatible.                                                      |
| 401  | Falta el token de acceso, es inválido o ha vencido.                                                                                                |
| 409  | `SYNC_CURSOR_AHEAD`: `lastPulledAt` supera la versión de la cuenta.                                                                                |
| 500  | Error interno, por ejemplo si falta el reloj o una fila no se puede representar en el contrato público. La respuesta no incluye datos de esa fila. |

### Push — `POST /api/sync/push`

Tras aplicar el Pull, enviar `{ lastPulledAt, changes }` con la marca positiva recién recibida. Se pueden omitir las colecciones sin cambios. Un conjunto vacío no modifica datos. La API devuelve **204 sin cuerpo** y `Cache-Control: no-store` después de confirmar la transacción completa. El cliente no debe intentar leer JSON de esa respuesta ni sustituir la marca de Pull. Ante cualquier error debe conservar los cambios locales pendientes.

| HTTP | Motivo y acción                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400  | `INVALID_JSON`, `VALIDATION_ERROR` con `details` o datos de negocio inválidos. Corregir el envío.                                                                              |
| 401  | Renovar la sesión o autenticar de nuevo la misma cuenta.                                                                                                                       |
| 404  | Referencia inexistente o no accesible para esta cuenta.                                                                                                                        |
| 409  | `SYNC_CONFLICT`: repetir desde Pull. `SYNC_CURSOR_AHEAD`: revisar la marca de la cuenta. Otros conflictos, como un código duplicado, requieren corregir la ficha identificada. |
| 413  | `PAYLOAD_TOO_LARGE`: el JSON supera el límite de Push. Revisar el límite del servidor antes de reintentar el mismo envío.                                                      |
| 415  | `UNSUPPORTED_MEDIA_TYPE`: usar `application/json` con una codificación admitida.                                                                                               |
| 429  | Esperar a que se restablezca la cuota de solicitudes.                                                                                                                          |
| 500  | Error interno sin datos privados. Conservar los pendientes y reintentar desde Pull.                                                                                            |

[Ejemplo de envío incremental](examples/sync-push.json): la revisión del ejemplo anterior se completó un día después de lo previsto. Se transmite el registro sanitario completo, conservando `scheduled_date`, incorporando `performed_date` y actualizando `updated_at`.

### Forma de los cambios

Cada colección incluida tiene las tres listas `created`, `updated` y `deleted`. En **Pull**, `created` siempre está vacía y `updated` contiene las filas completas, tanto nuevas como editadas. En **Push**, se aceptan filas completas en `created` y en `updated`. En ambas direcciones, `deleted` solo admite IDs, incluso para eliminar un vínculo. Un ID puede aparecer una sola vez por colección entre las tres listas. El orden de las listas no representa el orden de ejecución de las acciones del ganadero.

```json
{
  "created": [],
  "updated": [],
  "deleted": ["77777777-7777-4777-8777-777777777777"]
}
```

En `breeding_offspring`, este ejemplo elimina el vínculo del parto. No elimina la ficha de la cría ni sus progenitores.

### Reconciliación con WatermelonDB

El cliente debe activar `sendCreatedAsUpdated` y entregar directamente la respuesta de Pull a WatermelonDB, tanto en la descarga inicial como en las incrementales:

```ts
import { synchronize } from "@nozbe/watermelondb/sync";

await synchronize({
  database,
  sendCreatedAsUpdated: true,
  pullChanges: pullV1,
  pushChanges: pushV1,
});
```

`pullV1` envía la solicitud autenticada, completando con `null` la marca inicial y la migración si faltan, y devuelve la respuesta HTTP v1 validada. `pushV1` solo resuelve al recibir el 204. Ambos deben propagar los errores.

Como Push no adelanta la marca de Pull, el dispositivo puede descargar una ficha que acaba de subir y que ya eliminó localmente. Recibirla en `created` haría que WatermelonDB 0.28.0 la recreara. Al recibirla en `updated`, conserva la baja pendiente y la envía en el siguiente Push. Las fichas que aún no existen localmente se crean de forma normal.

### Campos de cada fila

Los nombres del protocolo son `camelCase` para los parámetros de sincronización y `snake_case` para las tablas y sus columnas. Los siguientes campos son obligatorios en todas las altas y modificaciones:

| Campo        | Formato                   | Persistencia                               |
| ------------ | ------------------------- | ------------------------------------------ |
| `id`         | UUID textual estable      | `id` de la fila; se conserva al reintentar |
| `created_at` | Entero, milisegundos Unix | `clientCreatedAt`, inmutable tras el alta  |
| `updated_at` | Entero, milisegundos Unix | `clientUpdatedAt`, última edición local    |

Las marcas del dispositivo admiten los años 0001 a 9999. No determinan conflictos. `createdAt` y `updatedAt` de PostgreSQL son datos de auditoría del servidor. REST y Sync validan los identificadores y referencias con `z.uuid()`, incluidos los IDs de `deleted`. Las altas locales usan UUID generados en el dispositivo y se conservan literalmente al sincronizar. El [MVP](MVP.md) empieza con una base nueva, sin importar los identificadores del catálogo de pruebas anterior.

Además de esos tres campos, cada tabla contiene exactamente las siguientes columnas. `?` significa **admite `null`**, no que pueda omitirse. Las fechas de negocio son cadenas de calendario `YYYY-MM-DD`, sin hora ni conversión de zona. Los campos `*_id` son referencias por UUID.

| Colección            | Campos adicionales                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `species`            | `name`, `description?`                                                                                                                                                       |
| `animals`            | `code`, `crotal?`, `species_id`, `sex`, `birth_date?`, `status`, `exit_date?`, `father_id?`, `mother_id?`                                                                    |
| `health_records`     | `animal_id`, `type`, `title`, `status`, `scheduled_date?`, `performed_date?`, `notes?`, `cancellation_reason?`                                                               |
| `breedings`          | `female_id`, `male_id?`, `status`, `confirmation_date?`, `confirmation_notes?`, `expected_delivery_date?`, `outcome_date?`, `outcome_notes?`, `live_births?`, `stillbirths?` |
| `matings`            | `breeding_id`, `mating_date`, `method?`, `notes?`                                                                                                                            |
| `breeding_offspring` | `breeding_id`, `animal_id`                                                                                                                                                   |

Los identificadores de animales, textos, estados, métodos y cantidades respetan los límites y enumeraciones de [Species](SPECIES_MODULE.md), [Animal](ANIMAL_MODULE.md), [Salud](HEALTH_MODULE.md) y [Reproducción](BREEDING_MODULE.md). Las cantidades de nacimientos son enteros no negativos; `null` y `0` no son equivalentes. `outcome_date` es la fecha del parto en `DELIVERED`.

- Los registros son planos. No se envían objetos anidados, `isFounder`, totales de nacimientos, fechas de inicio calculadas ni resultados de consanguinidad.
- En Push se ignoran únicamente los metadatos locales `_status` y `_changed` de cada fila. En Pull no se incluyen. Se rechazan tablas y campos desconocidos, incluidos `user_id`, versiones internas y marcas de auditoría del servidor.
- Zod valida el formato, tipos, fechas, límites e IDs repetidos. Push comprueba la propiedad, la cronología, las transiciones y las relaciones contra el estado previo y el conjunto final de filas.

## Qué se conserva y por qué

**Decisión para el MVP:** conservar en `sync_records.data` una copia JSONB del último estado de cada registro vigente. Así Pull obtiene los cambios de las seis colecciones en una sola consulta de registros y Push puede comparar las filas recibidas con el estado anterior. Aceptamos el coste de almacenamiento adicional para simplificar ambas lecturas. Al editar se reemplaza la copia; al eliminar se conserva la marca de baja con `data = NULL`.

| Componente                           | Responsabilidad                                                                                                                                                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sync_clocks`                        | Una versión por cuenta, desde 1 hasta `Number.MAX_SAFE_INTEGER`. La misma fila serializa las escrituras de Species, Animal, Health y Breeding. Su incremento se revierte si falla la transacción.                     |
| `sync_records`                       | Una fila por tabla e ID, con propietario, última versión y estado actual. Varias ediciones antes de descargar producen un único cambio.                                                                               |
| `deleted`                            | Al eliminar, se conserva la identidad y su versión, con `data = NULL`. El dispositivo puede llevar tiempo desconectado: no se purgan estas marcas por antigüedad.                                                     |
| `data`                               | Copia interna del último registro para consultar cambios sin buscar cada ficha por separado. Contiene campos de persistencia: el adaptador de salida debe seleccionar y convertir explícitamente los campos públicos. |
| `clientCreatedAt`, `clientUpdatedAt` | Fechas del dispositivo. La primera se conserva y la segunda puede cambiar. Ninguna determina el orden de los cambios del servidor.                                                                                    |
| `createdAt`, `updatedAt`             | Fechas de auditoría asignadas por PostgreSQL. Las fechas de negocio, como `matingDate`, siguen siendo fechas de calendario.                                                                                           |
| `changedAt`                          | Fecha del último cambio para diagnóstico, incluso tras una eliminación. El cursor usa `version`.                                                                                                                      |

`sync_assert_relationships` y los triggers de Salud y Reproducción protegen propiedad, genealogía y cronología también en las escrituras REST. El nombre de estas funciones no implica que se puedan retirar junto con un adaptador de sincronización.

## Correcciones de persistencia

La [migración de seguimiento](../prisma/migrations/20261215020000_sync_tracking/migration.sql) amplía el esquema existente. No se reinician versiones ni se cambian identificadores. Los empadres y vínculos ya existentes se publican en una nueva versión por cuenta afectada. Una versión puede corresponder a varios registros; hay que leerlos todos antes de avanzar la marca. No se pueden reconstruir eliminaciones de estas dos tablas anteriores al inicio de su seguimiento.

- `sync_prepare` asigna fechas del servidor y preserva la identidad antes de escribir. `sync_capture` actualiza el reloj y el registro **después** de una escritura efectiva, dentro de la misma transacción. Antes, `INSERT ... ON CONFLICT DO NOTHING` podía publicar una fila descartada.
- `matings` y `breeding_offspring` derivan el propietario de `breedings`. Para una baja se usa la cuenta registrada al guardar el hijo: el ciclo ya puede haber desaparecido por el borrado en cascada. Desvincular una cría solo elimina el vínculo.
- Si la cuenta existe pero falta su reloj, también se rechazan los borrados. Si una transacción fuerza las restricciones a modo inmediato y sigue escribiendo, se invalida la comprobación anterior de relaciones.
- Antes de migrar se comprueba que cada usuario tenga reloj y que las copias activas de las cuatro tablas principales correspondan a las filas reales. Una discrepancia detiene la migración para revisión. La comprobación y la carga inicial de hijos se ejecutan bloqueando las escrituras de las tablas implicadas.

### Retirada de metadatos obsoletos

La [migración de simplificación](../prisma/migrations/20261217000000_simplify_sync_tracking/migration.sql) actualiza el trigger y retira `sync_records.createdVersion` y la tabla `sync_receipts`. Conserva los relojes, versiones actuales, copias JSONB, fechas `changedAt` y marcas de eliminación. Pull solo necesita la última versión de cada registro.

Antes de actualizar una base que ya tiene el seguimiento antiguo, comprobar en el esquema de destino:

```sql
SELECT count(*) AS recibos FROM sync_receipts;
SELECT count(*) AS versiones_invalidas FROM sync_records
WHERE "createdVersion" < 1 OR "createdVersion" > version;
```

Ambos resultados deben ser cero. Si hay recibos, revisar su contenido y acordar su conservación antes de proceder. La migración repite las comprobaciones bajo bloqueo y aborta la transacción si alguna falla. [La prueba de migración](../tests/integration/sync-tracking.test.ts) verifica que un recibo existente sobrevive al intento fallido. Detener la API anterior antes de migrar: su lector todavía solicita la columna retirada.

## Consistencia de Pull

[SyncPrismaReader](../src/modules/sync/infrastructure/persistence/SyncPrismaReader.ts) lee el reloj y los registros de las seis colecciones de la cuenta autenticada en una misma transacción `RepeatableRead`. Una escritura confirmada entre ambas consultas se verá en el siguiente Pull. Así, la marca nunca avanza más allá de los datos leídos.

[PullSyncUseCase](../../../packages/core/src/sync/application/use-cases/PullSyncUseCase.ts) clasifica los cambios:

- Inicial (`lastPulledAt` nulo o cero): todas las filas existentes en `updated`, incluidos los animales vendidos o fallecidos y su historial. Se omiten las eliminaciones anteriores.
- Incremental (`lastPulledAt < version <= timestamp`): última versión de cada ficha vigente afectada en `updated` y solo el ID en `deleted` para una eliminación.

[SyncDtoMapper](../src/modules/sync/presentation/http/SyncDtoMapper.ts) selecciona los campos públicos y valida la respuesta completa. Las marcas del dispositivo almacenadas sin zona se interpretan como UTC. Las fechas de calendario se conservan literalmente. El JSON interno, las versiones por fila y los datos de auditoría quedan fuera de la respuesta.

## Diseño acordado para Push

El [MVP](MVP.md#confirmación-y-errores-del-push) exige confirmar o revertir el envío entero. WatermelonDB transmite el resultado acumulado de las ediciones, sin indicar en qué orden se hicieron.

REST y Push comparten las reglas para detectar cambios de sexo o especie, reconocer programaciones y reprogramaciones sanitarias, comparar la ficha de una cría con el parto y exigir la desvinculación de las crías antes de borrar un ciclo. Los tres planificadores de Push aplican esas reglas al conjunto final de registros y ordenan las escrituras. Si una validación ya identificó la fila responsable, las validaciones externas conservan su tabla e ID.

### Una transacción por envío

1. `SyncDtoMapper.toPushInput` transforma el contrato v1 validado en cambios tipados. Recibe el propietario por separado. Agrupa altas y ediciones porque su efecto depende del registro existente.
2. [withSyncPush](../../../packages/core/src/sync/application/services/withSyncPush.ts) entra en `ISyncUnitOfWork.withOwnerTransaction`. [SyncPrismaUnitOfWork](../src/infrastructure/database/SyncPrismaUnitOfWork.ts) obtiene la versión con el [bloqueo de la cuenta](../src/infrastructure/database/ownerTransaction.ts) que comparten las escrituras REST. El bloqueo se conserva hasta terminar la transacción.
3. [SyncPrismaTransaction](../src/modules/sync/infrastructure/persistence/SyncPrismaTransaction.ts) lee en una consulta las identidades afectadas y los empadres expuestos a borrado en cascada. Para una identidad ajena solo indica que no está disponible. El core comprueba conflictos, campos inmutables y bajas, y omite filas idénticas antes de entregar el plan al validador.
4. [PushSyncUseCase](../../../packages/core/src/sync/application/use-cases/PushSyncUseCase.ts) valida y ordena los cambios de las seis colecciones dentro de la transacción. Salud y Reproducción comprueban las referencias y la cronología contra las fichas de Animal resultantes.
5. `tx.writeAll` persiste el plan ordenado con los UUID y las marcas de dispositivo. Los triggers mantienen auditoría, versiones y bajas. La ruta autenticada solo devuelve 204 tras confirmar también las restricciones diferidas.

### Conflictos y reintentos

Rechazar un cursor futuro con `SYNC_CURSOR_AHEAD`. Para un cursor válido comparar las versiones **antes** de aplicar cambios propios. Que el reloj avance por una ficha independiente no implica conflicto. Incluir en la comparación las filas que se borrarían en cascada, aunque el dispositivo no las enumere.

| Situación                                          | Conducta acordada                                                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Alta o edición sin registro ni marca de borrado    | Crear con el UUID recibido, incluso si llegó en `updated`.                                                                                             |
| Alta o edición de una fila propia vigente          | Tratar ambas como edición. Respetar campos inmutables y omitir la escritura si los datos normalizados y las marcas ya coinciden.                       |
| Fila vigente afectada con `version > lastPulledAt` | Abortar con 409 `SYNC_CONFLICT`, incluso si parece un reintento. Hacer otro Pull antes de reenviar.                                                    |
| Alta o edición sobre una identidad eliminada       | No recrearla. Si la baja es posterior al cursor, pedir otro Pull; si ya se descargó, señalar la identidad inválida para evitar un bucle de reintentos. |
| Baja de un registro ya ausente                     | Ignorarla sin modificar el reloj.                                                                                                                      |
| Identidad o referencia ajena                       | Nunca escribir sobre otra cuenta ni revelar sus datos. Tratar referencias ajenas como inexistentes y rechazar altas con IDs no disponibles.            |

Si se pierde el 204, el siguiente Pull incluye lo que ya se confirmó. La prueba HTTP de reenvío idéntico verifica tanto las filas como el reloj para las seis colecciones. Los reintentos se resuelven por identidad, versión y contenido del registro.

### Species y Animal en Push

[planLivestock](../../../packages/core/src/sync/application/services/planLivestock.ts) normaliza las filas con `SpecieEntity.create` y `AnimalEntity.create`. Si los campos normalizados y las marcas del dispositivo ya coinciden, omite la escritura. Un error de dominio conserva su código y mensaje y añade la tabla y el ID del cambio que se debe corregir.

- [SyncPrismaLivestock](../src/modules/sync/infrastructure/persistence/SyncPrismaLivestock.ts) calcula las claves de nombres mediante `species_name_key` de PostgreSQL. Carga por cuenta las fichas afectadas, los titulares actuales de códigos y crotales, los descendientes directos, los antepasados de los progenitores propuestos y las fichas de especies que se quieren borrar.
- El core aplica los cambios sobre esa vista. Comprueba unicidad, especies, sexo y cronología de los progenitores, incluidos los hijos ya registrados. Recorre la genealogía resultante sin límite de generaciones para detectar ciclos entre fichas nuevas o existentes. Este control es independiente del cálculo de consanguinidad.
- Un cambio de sexo o especie y el borrado de una ficha requieren que se hayan liberado sus referencias previas. Si un progenitor pasa de padre a madre o viceversa, se valida el nuevo vínculo. Si otra cría lo conserva en el rol anterior, se rechaza la corrección. Se conserva la protección de Producción histórica. `AnimalValidator.validateHistory` comparte con REST las comprobaciones de fechas y del parto vinculado sobre el historial no reemplazado por el envío.
- Primero se guardan especies y luego animales, con los progenitores antes que las crías. Las bajas se aplican después de liberar referencias, primero los hijos y al final las especies. Para intercambiar valores sujetos a índices únicos inmediatos se asignan claves temporales solo a los titulares que ceden su valor a otra fila. Todo ocurre bajo el mismo bloqueo. Los triggers pueden consumir versiones intermedias, pero Pull solo ve el resultado confirmado.

### Salud en Push

[planHealth](../../../packages/core/src/sync/application/services/planHealth.ts) valida las filas completas con `HealthEntity.create` y las [reglas de Salud](HEALTH_MODULE.md). Normaliza título, notas y motivo de cancelación antes de comparar el resultado con el servidor.

- Una intervención nueva puede llegar en cualquiera de los tres estados. Si llega cancelada, tuvo que poder programarse primero. Se admite una intervención realizada directamente como hecho histórico. En registros existentes solo `SCHEDULED` puede cambiar de estado; corregir un registro terminal conserva su estado y su animal.
- Se permite programar o reprogramar si el animal estaba activo, queda activo o se creó en el envío. Una venta posterior no elimina las tareas. Si ya estaba inactivo y sigue inactivo se puede completar o cancelar una tarea previa, respetando la cronología.
- Para validar cambios de nacimiento o salida, el lector de Animal omite las fechas antiguas de las intervenciones corregidas o eliminadas en el envío. Salud comprueba cada intervención resultante contra la ficha final, también cuando el animal no se envió. El resto del historial sigue limitando las fechas, incluidas las tareas canceladas.
- Solo las eliminaciones liberan referencias sanitarias previas. Se borran las intervenciones indicadas, se guardan especies y animales, se guardan las intervenciones y por último se eliminan los animales y especies sin referencias. Un error revierte todo el envío.

### Reproducción en Push

[planBreeding](../../../packages/core/src/sync/application/services/planBreeding.ts) agrupa los cambios por ciclo, incluso si solo se envía un empadre o un vínculo. Carga los ciclos afectados con todos sus hijos, los ciclos abiertos de las hembras implicadas y los partos que ya ocupan las fichas de crías propuestas. Reconstruye cada ciclo completo con las entidades de Reproducción y escribe solo las filas modificadas.

- **Etapas:** desde `MATED` se puede recibir un segundo empadre, la confirmación y el parto juntos. Si la gestación ya estaba confirmada, se pueden corregir los empadres previos pero no agregar otros. Los ciclos cerrados conservan su resultado y la presencia o ausencia de confirmación. Los empadres existentes solo se eliminan al borrar el ciclo.
- **Actividad:** una apertura puede preceder a la venta o fallecimiento de la hembra en el periodo sin conexión. Si la hembra ya estaba inactiva y sigue inactiva se admite un parto histórico directo, sin inventar una etapa abierta. Las fechas de los eventos deben respetar la cronología de ambos reproductores.
- **Cronología:** si un empadre enviado contradice las fechas del ciclo o de los reproductores, el error identifica `matings` y su ID, incluso si se envió también el ciclo. Si solo se corrigió el ciclo, identifica `breedings` y su ID.
- **Crías:** cada vínculo ocupa una plaza de nacimiento vivo y la cría solo puede pertenecer a un parto. La ficha final debe coincidir con la especie de la madre, los progenitores y la fecha del parto. Si se identifica al padre antes desconocido, el envío debe completar también las fichas vinculadas. Mientras quede un vínculo previo no se puede cambiar la fecha del parto ni sustituir o quitar un padre ya identificado.
- **Correcciones y borrados:** para las comprobaciones inversas de Animal se excluyen las versiones anteriores de los ciclos reconstruidos y se validan los nuevos valores. Las referencias que sobreviven siguen protegiendo las fichas. Desvincular conserva el animal y su genealogía. Para borrar un ciclo deben desaparecer explícitamente todos sus vínculos. Los empadres se eliminan en cascada.

### Persistencia, errores y capacidad

El orden del JSON no determina el orden SQL. Primero se liberan los vínculos y se borran los ciclos indicados. Los cierres se guardan antes de abrir el siguiente ciclo de la misma hembra. El [trigger de apertura](../prisma/migrations/20261214010000_breeding_guards/migration.sql) exige una hembra activa en el momento del alta. Si su baja también llega en el envío, se guarda después de abrir el ciclo; una ficha nueva se inserta activa primero. Pull solo puede leer el estado confirmado.

Distinguir `SYNC_CONFLICT` (otro Pull) de un error de negocio corregible. Para este último devolver el código de dominio, mensaje público, colección e ID enviados, por ejemplo `{ "code": "ANIMAL_DUPLICATE_CODE", "error": "El código ya está en uso.", "table": "animals", "id": "…" }`. Informar del primer error sin confirmar parcialmente. Un fallo inesperado mantiene el 500 genérico.

El [router de Sync](../src/modules/sync/presentation/http/SyncRouter.ts) autentica antes de analizar el JSON. Solo Push admite `SYNC_PUSH_LIMIT_MIB` (1–64, por defecto 5 MiB = 5 242 880 bytes). Pull y las rutas REST mantienen el límite de 100 KiB. Ajustar también el límite del proxy si corresponde.

La transacción de Push dispone de 30 segundos. Para reducir viajes a PostgreSQL, el adaptador agrupa hasta 500 altas consecutivas de animales o intervenciones de la misma tabla en cada `createMany`. Todas las sentencias comparten la misma transacción, sin confirmaciones parciales. El límite en bytes no garantiza que cualquier combinación de cambios termine dentro del tiempo disponible.

Las correcciones de nacimiento, progenitores o salida pueden requerir consultas de historial por animal. Para el MVP se pospone agrupar estas lecturas. Ver [mediciones y criterio para retomar A6](BACKEND_AUDIT.md#a6-decisión-para-el-mvp).

### Escenarios de aceptación

- Alta de madre, parto, cría, vínculo e intervención en desorden; descarga posterior con los mismos UUID y marcas.
- Diez animales con un código duplicado, fallo tardío de integridad y conflicto en un empadre que se borraría en cascada: en cada caso, ninguna escritura ni avance del reloj atribuible al envío.
- Respuesta perdida, siguiente Pull, reenvío idéntico y nueva edición local; verificar que la edición posterior se conserve.
- Escritura REST entre Pull y Push, tanto sobre la misma ficha como sobre una independiente. Referencias ajenas y bajas repetidas.
- Programación antes de la venta, ciclos cerrados, intercambio de identificadores y cargas grandes con el parser real de la API.

## Verificación

Desde la raíz ejecutar `pnpm build:shared`. Desde `apps/api`, con `SYNC_TEST_DATABASE_URL` apuntando a PostgreSQL aislado, ejecutar:

```sh
pnpm exec jest --runInBand tests/unit/validation/sync-contract.test.ts tests/unit/presentation/sync-pull.test.ts tests/unit/validation/openapi.test.ts
pnpm exec jest --runInBand tests/unit/application/sync-push.test.ts tests/unit/presentation/sync-push.test.ts
pnpm exec jest --runInBand tests/integration/sync-tracking.test.ts tests/integration/sync-pull.test.ts tests/integration/sync-push.test.ts tests/integration/sync-livestock.test.ts tests/integration/sync-health.test.ts tests/integration/sync-breeding.test.ts tests/integration/sync-http.test.ts
```

Las pruebas unitarias verifican los ejemplos, el contrato v1, la autenticación y los errores HTTP. Las suites de integración crean esquemas temporales y se omiten si falta la variable. [Seguimiento](../tests/integration/sync-tracking.test.ts) comprueba la migración con datos previos, las bajas, las inserciones ignoradas y el rollback. [Pull](../tests/integration/sync-pull.test.ts) verifica las seis colecciones, el aislamiento entre cuentas y una escritura confirmada entre la lectura del reloj y la de los registros. [Push](../tests/integration/sync-push.test.ts) ejercita el bloqueo, los conflictos, los reintentos y el rollback con filas de prueba ya ordenadas. [Species y Animal](../tests/integration/sync-livestock.test.ts) ejecuta el caso de uso con fichas desordenadas, intercambios de claves, conflictos y ciclos genealógicos, y comprueba el resultado mediante Pull.

[Salud](../tests/integration/sync-health.test.ts) verifica transiciones, actividad previa y final, correcciones conjuntas, referencias de otras cuentas, borrados y reintentos mediante Push y Pull del core.

[Reproducción](../tests/integration/sync-breeding.test.ts) verifica las seis colecciones juntas, partos múltiples, correcciones de progenitores, apertura y baja en el mismo envío, unicidad de ciclos y vínculos, borrados y reintentos.

[Sync por HTTP](../tests/integration/sync-http.test.ts) prueba Pull → Push → Pull en la aplicación Express con PostgreSQL, incluidos cambios REST concurrentes, reintentos, aislamiento entre cuentas y envíos mayores de 100 KiB. [La suite de transporte](../tests/unit/presentation/sync-push.test.ts) comprueba la autenticación previa al análisis, el límite exacto de bytes y los errores sin confirmación.

### Pruebas pendientes del refactor móvil

La API comprueba el contrato HTTP. Para verificar la [reconciliación](#reconciliación-con-watermelondb), ejecutar estos seis escenarios desde el cliente móvil con sus modelos reales, SQLite en el dispositivo, `synchronize()` y la API conectada a PostgreSQL aislado. Usar una especie sin animales asociados para las bajas.

| Escenario                                                                                           | Resultado esperado                                                                                       |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Descargar el [ejemplo inicial](examples/sync-pull.json) en un dispositivo vacío.                    | Las seis colecciones conservan sus UUID y fechas. No hay pendientes ni se genera un Push.                |
| Crear y sincronizar una especie. Eliminarla después del 204 y antes del siguiente Pull.             | La descarga del alta en `updated` respeta la baja pendiente. El siguiente Push envía el ID en `deleted`. |
| Eliminar la especie mientras el Push del alta está en curso.                                        | La confirmación del alta no limpia la baja posterior. La siguiente sincronización la envía.              |
| Perder la respuesta del alta ya confirmada en PostgreSQL y eliminar la especie antes de reintentar. | El reintento descarga el alta y envía la baja sin recrear la ficha local.                                |
| Perder el 204 del alta y reintentar sin editar.                                                     | Queda una única ficha con el mismo UUID en ambas bases y el reloj del servidor no vuelve a avanzar.      |
| Editar el nombre tras confirmar el alta y antes del siguiente Pull.                                 | El cambio local prevalece al recibir el alta y el nuevo nombre se guarda en ambas bases.                 |

Comprobar `hasUnsyncedChanges()` antes y después de confirmar los cambios. Solo Pull avanza `lastPulledAt`. En las tres bajas, verificar el ID enviado, la ausencia de la ficha en ambas bases y que una sincronización adicional no la haga reaparecer.
