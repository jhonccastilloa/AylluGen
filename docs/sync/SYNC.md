# Sincronización entre el dispositivo y el servidor

El cliente sigue el [protocolo de WatermelonDB](https://watermelondb.dev/docs/Sync/Backend): primero descarga y aplica los cambios de la cuenta (**Pull**); después envía los cambios locales pendientes (**Push**). **Solo Pull avanza `lastPulledAt`.**

## Contrato de datos v1

Ambas solicitudes requieren `Content-Type: application/json` y `Authorization: Bearer <accessToken>`. El token identifica la cuenta. Mantener separados los datos, el cursor y los cambios pendientes de cada cuenta.

### Pull — `POST /api/sync/pull`

```json
{ "lastPulledAt": null, "schemaVersion": 1, "migration": null }
```

Enviar siempre `schemaVersion: 1` y `migration: null`. En la primera descarga, `lastPulledAt` admite `null` o `0`. Después, enviar el cursor del último Pull aplicado por completo.

La respuesta **200** con `Cache-Control: no-store` contiene `{ changes, timestamp }`. `changes` incluye las seis colecciones, aunque estén vacías. `timestamp` es un cursor entero de la cuenta entre 1 y `Number.MAX_SAFE_INTEGER`. No convertirlo a fecha.

[Ejemplo de descarga inicial](examples/sync-pull.json): una madre, su ciclo con un empadre y un parto, una cría vinculada y una revisión sanitaria programada.

### Consistencia de Pull

- **Inicial:** `updated` contiene todas las fichas vigentes y su historial, incluidos los animales vendidos o fallecidos. Se omiten las bajas anteriores.
- **Incremental:** se reciben los cambios posteriores a `lastPulledAt` y hasta `timestamp` inclusive. Cada ficha afectada aparece una vez: su último estado en `updated` o su ID en `deleted`.
- **Al aplicar:** guardar `timestamp` como `lastPulledAt` solo tras aplicar las seis colecciones. Si la descarga falla, conservar el cursor anterior. Si después falla Push, conservar el cursor recién aplicado.

### Push — `POST /api/sync/push`

Enviar `{ lastPulledAt, changes }` con el cursor positivo del Pull recién aplicado. Se pueden omitir las colecciones sin cambios. Un conjunto vacío no modifica datos.

La respuesta **204 sin cuerpo** con `Cache-Control: no-store` confirma el envío completo. No intentar leer JSON. Si falla la solicitud o se pierde la respuesta, conservar los cambios pendientes y seguir las [reglas de reintento](#conflictos-y-reintentos).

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

| Campo        | Formato                   | Regla                                                                       |
| ------------ | ------------------------- | --------------------------------------------------------------------------- |
| `id`         | UUID textual estable      | Generarlo en el dispositivo para altas locales y conservarlo al reintentar. |
| `created_at` | Entero, milisegundos Unix | Fecha de creación local, inmutable tras el alta.                            |
| `updated_at` | Entero, milisegundos Unix | Fecha de la última edición local.                                           |

Las marcas del dispositivo admiten los años 0001 a 9999. Conservarlas al aplicar Pull: no determinan los conflictos. Usar UUID estándar para las identidades, referencias y bajas.

Además de esos tres campos, cada tabla contiene exactamente las siguientes columnas. `?` significa **admite `null`**, no que pueda omitirse. Las fechas de negocio son cadenas de calendario `YYYY-MM-DD`, sin hora ni conversión de zona. Los campos `*_id` son referencias por UUID.

| Colección            | Campos adicionales                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `species`            | `name`, `description?`                                                                                                                                                       |
| `animals`            | `code`, `crotal?`, `species_id`, `sex`, `birth_date?`, `status`, `exit_date?`, `father_id?`, `mother_id?`                                                                    |
| `health_records`     | `animal_id`, `type`, `title`, `status`, `scheduled_date?`, `performed_date?`, `notes?`, `cancellation_reason?`                                                               |
| `breedings`          | `female_id`, `male_id?`, `status`, `confirmation_date?`, `confirmation_notes?`, `expected_delivery_date?`, `outcome_date?`, `outcome_notes?`, `live_births?`, `stillbirths?` |
| `matings`            | `breeding_id`, `mating_date`, `method?`, `notes?`                                                                                                                            |
| `breeding_offspring` | `breeding_id`, `animal_id`                                                                                                                                                   |

Los identificadores de animales, textos, estados, métodos y cantidades respetan los límites y enumeraciones de [Species](../domain/SPECIES.md), [Animal](../domain/ANIMAL.md), [Salud](../domain/HEALTH.md) y [Reproducción](../domain/BREEDING.md). Las cantidades de nacimientos son enteros no negativos; `null` y `0` no son equivalentes. `outcome_date` es la fecha del parto en `DELIVERED`.

- Los registros son planos. No se envían objetos anidados, `isFounder`, totales de nacimientos, fechas de inicio calculadas ni resultados de consanguinidad.
- En Push se ignoran únicamente los metadatos locales `_status` y `_changed` de cada fila. En Pull no se incluyen. Se rechazan tablas y campos desconocidos, incluidos `user_id`, versiones internas y marcas de auditoría del servidor.

## Errores y recuperación

| HTTP | Acción del cliente                                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | Corregir el JSON (`INVALID_JSON`), los campos indicados en `details` (`VALIDATION_ERROR`), la versión de esquema o los datos de negocio.                                              |
| 401  | Renovar la sesión o [autenticar de nuevo la misma cuenta](../domain/AUTH_USER.md#vencimiento-de-la-sesión-sin-conexión).                                                              |
| 404  | Revisar la referencia inexistente o inaccesible para esa cuenta.                                                                                                                      |
| 409  | Con `SYNC_CONFLICT`, repetir desde Pull. Con `SYNC_CURSOR_AHEAD`, comprobar la cuenta y el cursor: supera la versión del servidor. Para otros conflictos, corregir la ficha indicada. |
| 413  | `PAYLOAD_TOO_LARGE`: revisar el [límite de Push](#capacidad-de-push) antes de reenviar.                                                                                               |
| 415  | `UNSUPPORTED_MEDIA_TYPE`: usar `application/json` con una codificación admitida.                                                                                                      |
| 429  | Esperar a que se restablezca la cuota de solicitudes.                                                                                                                                 |
| 500  | Conservar los pendientes y reintentar desde Pull.                                                                                                                                     |

Un error de negocio identifica la primera fila que se debe corregir. Por ejemplo, si dos animales comparten un código, el ganadero corrige la ficha señalada y reenvía todos los cambios pendientes:

```json
{
  "code": "ANIMAL_DUPLICATE_CODE",
  "error": "El código ya está en uso.",
  "table": "animals",
  "id": "77777777-7777-4777-8777-777777777777"
}
```

## Validación de Push

Enviar el estado final de cada ficha modificada, sin reconstruir las acciones intermedias. El servidor valida las seis colecciones en conjunto, incluidas las relaciones con fichas que no se enviaron. Si una fila falla, se [rechaza todo el envío](../MVP.md#confirmación-y-errores-del-push).

### Conflictos y reintentos

Solo importan los cambios posteriores al Pull que afecten a las filas del envío, incluidos los empadres que se eliminarían al borrar su ciclo. Un cambio en una ficha independiente no genera conflicto.

| Situación                                          | Conducta acordada                                                                                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Alta o edición sin registro ni marca de borrado    | Crear con el UUID recibido, incluso si llegó en `updated`.                                                                                          |
| Alta o edición de una fila propia vigente          | Tratar ambas como edición. Respetar campos inmutables y omitir la escritura si los datos normalizados y las marcas ya coinciden.                    |
| Fila vigente afectada con `version > lastPulledAt` | Abortar con 409 `SYNC_CONFLICT`, incluso si parece un reintento. Hacer otro Pull antes de reenviar.                                                 |
| Alta o edición sobre una identidad eliminada       | Si la baja es posterior al cursor, repetir desde Pull (`SYNC_CONFLICT`). Si ya se descargó, el UUID no se puede reutilizar (`SYNC_ID_UNAVAILABLE`). |
| Baja de un registro ya ausente                     | Ignorarla sin modificar el reloj.                                                                                                                   |
| Identidad o referencia ajena                       | Nunca escribir sobre otra cuenta ni revelar sus datos. Tratar referencias ajenas como inexistentes y rechazar altas con IDs no disponibles.         |

Si se pierde el 204, volver a empezar por Pull. Así se recuperan los cambios ya confirmados. Conservar los UUID originales y las ediciones o bajas realizadas mientras se enviaban los datos.

### Species y Animal en Push

Se pueden intercambiar nombres de [especies](../domain/SPECIES.md), códigos o crotales en un mismo envío si el resultado es único por cuenta. Enviar las fichas implicadas con sus valores definitivos.

Para corregir el sexo de un progenitor registrado en el rol equivocado, corregir también todas las crías que lo conservan en ese rol. Se valida la [genealogía resultante](../domain/ANIMAL.md#genealogía-y-correcciones) sin límite de generaciones para detectar ciclos.

### Salud en Push

- Una vacuna programada y cancelada sin conexión llega como una sola fila `CANCELLED`. Debió ser posible programarla. Una intervención realizada puede llegar directamente como `COMPLETED`.
- Se permite programar o reprogramar si el animal estaba activo, queda activo o se creó en el envío. Si ya estaba inactivo y sigue inactivo, se puede completar o cancelar una tarea previa según las [reglas de Salud](../domain/HEALTH.md#salida-y-correcciones-del-animal).
- Al corregir juntos un nacimiento y una vacuna se validan las fechas finales. Las intervenciones eliminadas dejan de limitar las fechas; las canceladas conservan su fecha programada. Corregir una intervención no libera su vínculo con el animal.

### Reproducción en Push

Enviar solo las filas modificadas de `breedings`, `matings`, `breeding_offspring` y `animals`. El servidor valida el [ciclo completo](../domain/BREEDING.md#ciclo-reproductivo).

- Desde `MATED` se pueden enviar juntos otro empadre, la confirmación y el parto. Si la gestación ya estaba confirmada, solo se pueden corregir empadres previos. Los ciclos cerrados conservan el resultado y la presencia o ausencia de confirmación.
- El ciclo pudo abrirse antes de vender la hembra sin conexión. Si ya estaba inactiva y sigue inactiva, se admite un parto histórico directo.
- Si un empadre enviado contradice la cronología, el error señala `matings` y su ID. Si solo se corrigió el ciclo, señala `breedings` y su ID.
- Si se identifica al padre antes desconocido, completar también las fichas de las crías vinculadas. Mientras quede un vínculo previo no se puede cambiar la fecha del parto ni sustituir o quitar un padre ya identificado.
- Para borrar un ciclo, enviar explícitamente las bajas de sus vínculos. Los empadres se eliminan con el ciclo, nunca por separado. Las fichas de las crías conservan su genealogía.

### Capacidad de Push

El cuerpo JSON de Push admite **5 MiB** por defecto (5 242 880 bytes), configurables mediante `SYNC_PUSH_LIMIT_MIB` de 1 a 64. El límite de 100 KiB de Pull se aplica a la solicitud, no a la descarga.

**A6: se pospone agrupar las consultas de historial.** Corregir la fecha de nacimiento de un animal puede exigir revisar su parto vinculado y sus historiales sanitario y reproductivo. Con la API compilada y PostgreSQL 16.16 en el mismo equipo, corregir 100 animales con 300 tareas programadas tomó 527 ms de mediana en tres envíos (407 llamadas a PostgreSQL por envío). Una prueba con 1.000 animales y 3.000 tareas tomó 4,09 s.

Un envío de 10.000 correcciones sin historial (2,77 MiB) agotó los 30 segundos de la [transacción](../../apps/api/docs/DATABASE.md#una-transacción-por-envío). El Pull posterior confirmó que no hubo cambios ni avance del cursor. Antes de desplegar, repetir la prueba con 100 animales, varios años de historial, cambios acumulados sin conexión y la latencia real del servidor. Si los envíos habituales se acercan al límite, agrupar primero las lecturas y volver a medir.

## Escenarios de aceptación

- Alta de madre, parto, cría, vínculo e intervención en desorden; descarga posterior con los mismos UUID y marcas.
- Diez animales con un código duplicado, fallo tardío de integridad y conflicto en un empadre que se borraría en cascada: en cada caso, ninguna escritura ni avance del reloj atribuible al envío.
- Respuesta perdida, siguiente Pull, reenvío idéntico y nueva edición local; verificar que la edición posterior se conserve.
- Escritura REST entre Pull y Push, tanto sobre la misma ficha como sobre una independiente. Referencias ajenas y bajas repetidas.
- Programación antes de la venta, ciclos cerrados, intercambio de identificadores y cargas grandes con el parser real de la API.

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

[Reglas de trabajo sin conexión](../MVP.md#alcance-del-trabajo-sin-conexión) · [Pruebas de la API](../../apps/api/docs/TESTING.md#sincronización) · [Índice general](../../README.md)
