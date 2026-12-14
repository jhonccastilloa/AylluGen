# Health — reglas acordadas y plan de migración

## Estado

Core, repositorio Prisma, validación inversa de fechas en Animal y presentación HTTP implementados. La composición monta las ocho operaciones en `/api/sanity` y OpenAPI utiliza sus esquemas nuevos. Se retiró el flujo legacy de Salud, conservando únicamente el esquema de creación que todavía consume Sync. El schema Prisma y la migración SQL están preparados; la migración no se ha aplicado ni verificado contra PostgreSQL.

## Intervención e identidad

Cada registro representa una intervención concreta sobre un único animal. Una sola tabla `HealthRecord`, conservando el nombre físico `health_records`, contiene intervenciones programadas, realizadas o canceladas. Completar una programación actualiza el mismo registro y conserva su fecha programada.

El nombre base del módulo es `Health`: `HealthEntity`, `IHealthRepository`, `HealthValidator`, `CreateHealthUseCase`, `HealthPrismaRepository` y `HealthController`. `HealthRecord` es el nombre del modelo Prisma. Por compatibilidad, HTTP conserva el parámetro `healthRecordId` y la página `{ records, total }`; Sync sigue consumiendo `healthRecordCreateSchema`.

Se puede registrar directamente una intervención ya realizada. Cada próxima dosis o intervención se crea como otro registro independiente, con su propio estado; se retira `nextDueDate`. No se generan próximas intervenciones automáticamente.

Cada cuenta administra exclusivamente sus registros y animales. `userId` procede de la autenticación, nunca del body. Los identificadores ajenos devuelven 404, igual que los inexistentes. `animalId` es inmutable: una asignación equivocada se corrige eliminando el registro y creándolo en el animal correcto.

## Campos

| Campo                    | Regla                                                           |
| ------------------------ | --------------------------------------------------------------- |
| `id`                     | UUID permanente generado por el servidor                        |
| `animalId`               | Animal obligatorio de la misma cuenta                           |
| `type`                   | `VACCINATION`, `DEWORMING`, `CHECKUP`, `TREATMENT` o `SHEARING` |
| `title`                  | Texto obligatorio de 1 a 150 caracteres                         |
| `status`                 | `SCHEDULED`, `COMPLETED` o `CANCELLED`                          |
| `scheduledDate`          | Fecha programada, obligatoria para programados y cancelados     |
| `performedDate`          | Fecha real, obligatoria exclusivamente para realizados          |
| `notes`                  | Texto opcional de hasta 2000 caracteres                         |
| `cancellationReason`     | Texto opcional de hasta 500 caracteres, exclusivo de cancelados |
| `userId`                 | Propietario interno                                             |
| `createdAt`, `updatedAt` | Timestamps del servidor                                         |

Los textos se recortan en los extremos; los opcionales se limpian con `null`. Un texto vacío tras recortarlo es inválido, también para campos opcionales. Campos omitidos conservan su valor al actualizar. Creación y edición descartan campos desconocidos y rechazan actualizaciones sin campos editables. Completar y cancelar rechazan campos desconocidos. Cancelar admite `{}` porque el motivo es opcional.

Se sustituyen `date`, `completed` y `nextDueDate` por los nuevos campos explícitos. Se conservan en persistencia los timestamps técnicos necesarios para la infraestructura existente.

El módulo cubre salud y cuidados: `SHEARING` registra la intervención de esquila; la cantidad de fibra obtenida pertenece a Producción. Se admiten varias intervenciones del mismo tipo y fecha, sin una restricción de unicidad artificial.

## Estados y operaciones

| Estado      | `scheduledDate` | `performedDate` | `cancellationReason` |
| ----------- | --------------- | --------------- | -------------------- |
| `SCHEDULED` | Obligatoria     | `null`          | `null`               |
| `COMPLETED` | Opcional        | Obligatoria     | `null`               |
| `CANCELLED` | Obligatoria     | `null`          | Opcional             |

Operaciones de negocio:

- Crear una intervención programada.
- Registrar directamente una intervención realizada.
- Completar una programada indicando la fecha real.
- Cancelar una programada, con motivo opcional.
- Reprogramar una programada conservando su identidad.
- Corregir los datos de una realizada sin devolverla al estado pendiente.
- Consultar, listar y eliminar registros.

`COMPLETED` y `CANCELLED` son estados finales. Retomar una intervención cancelada requiere una nueva programación. Completar antes o después de lo previsto es válido: las fechas programada y real no tienen que coincidir.

## Fechas y Animal

Las fechas de negocio son strings `YYYY-MM-DD` en el core y columnas PostgreSQL `DATE`. El día UTC es la referencia para hoy, siguiendo Animal. Los timestamps técnicos conservan su representación de instante.

### Intervenciones realizadas

- La fecha real no puede ser futura ni anterior al nacimiento conocido.
- Puede coincidir con el nacimiento o la salida.
- Si existe una fecha de venta o fallecimiento, la fecha real no puede ser posterior a ella.
- Se admite registrar retrospectivamente intervenciones de animales vendidos o fallecidos.
- Una fecha de salida desconocida no establece un límite inventado: se validan los datos conocidos.

### Intervenciones programadas

- Solo se crean o reprograman para animales activos.
- Se admite una fecha pasada para registrar tareas ya pendientes.
- La fecha programada no puede preceder al nacimiento conocido.
- Vencida significa `SCHEDULED` con fecha anterior a hoy; es una condición calculada, no otro estado persistido.

### Salida y correcciones del animal

La venta o el fallecimiento conserva las tareas pendientes, que dejan de aparecer en la agenda operativa. Permanecen consultables en el historial y pueden cancelarse o completarse retrospectivamente si las fechas lo permiten. No se cancelan automáticamente.

Corregir el nacimiento o la salida de Animal debe revalidar las reglas cronológicas de Salud en la dirección correspondiente. Esta integración forma parte de la migración: validar únicamente al escribir Salud dejaría inconsistencias posibles al editar Animal.

Mientras exista cualquier registro sanitario, se mantienen las restricciones de Animal: no se permite su eliminación ni cambiar su especie o sexo.

## Eliminación

Se permite el borrado físico de registros sanitarios para corregir errores, siempre que no existan referencias que impidan eliminarlos. Cancelar expresa que una tarea no se realizó; borrar elimina un registro incorrecto.

La relación desde Salud hacia Animal sigue siendo restrictiva. Se conserva el seguimiento técnico de borrados existente.

## Historial y agenda

El historial es paginado y admite filtros combinables por animal, tipo, estado, rango de fecha realizada y rango de fecha programada. Los dos rangos tienen significado explícito e independiente.

La agenda incluye exclusivamente registros `SCHEDULED` de animales activos. Permite consultar vencidos, tareas de hoy y próximas dentro de un intervalo. Las tareas vencidas siguen siendo consultables.

Las respuestas con información del animal incluyen un resumen con `id`, `code`, `crotal` y `status`; no necesitan incorporar genealogía completa.

## Contrato HTTP implementado

Se conserva el prefijo existente `/api/sanity`. Todas las operaciones requieren Bearer y reciben el propietario desde la autenticación. Los parámetros `healthRecordId` y `animalId` son UUID. La ruta estática `/upcoming` se registra antes de `/:healthRecordId`.

| Método y ruta relativa           | Operación                                           | Respuesta                 |
| -------------------------------- | --------------------------------------------------- | ------------------------- |
| `POST /`                         | Programar o registrar una intervención realizada    | 201, registro             |
| `GET /`                          | Listar el historial con filtros combinables         | 200, `{ records, total }` |
| `GET /upcoming`                  | Consultar la agenda, incluidas tareas vencidas      | 200, `{ records, total }` |
| `GET /:healthRecordId`           | Consultar un registro                               | 200, registro             |
| `PUT /:healthRecordId`           | Corregir datos o reprogramar; actualización parcial | 200, registro             |
| `POST /:healthRecordId/complete` | Completar una intervención programada               | 200, registro             |
| `POST /:healthRecordId/cancel`   | Cancelar una intervención programada                | 200, registro             |
| `DELETE /:healthRecordId`        | Borrar físicamente un registro                      | 204 sin cuerpo            |

### Creación

Campos comunes obligatorios: `animalId`, `type`, `title` y `status`. `status` es explícito y solo admite `SCHEDULED` o `COMPLETED` al crear. `notes` es opcional y admite `null`.

- Para `SCHEDULED`: `scheduledDate` es obligatoria y no nula; `performedDate` se omite o es `null`.
- Para `COMPLETED`: `performedDate` es obligatoria y no nula; `scheduledDate` es opcional y admite `null`.
- `cancellationReason` no es un campo de creación. No se crean registros directamente cancelados.
- Los opcionales omitidos se inicializan como `null`. El servidor genera el ID y los timestamps.
- Se ignoran `userId`, timestamps técnicos, `date`, `completed`, `nextDueDate` y `cancellationReason` al crear.

Ejemplo de programación:

```json
{
  "animalId": "550e8400-e29b-41d4-a716-446655440000",
  "type": "VACCINATION",
  "title": "Segunda dosis de vacunación",
  "status": "SCHEDULED",
  "scheduledDate": "2026-12-10"
}
```

Ejemplo de intervención realizada directamente:

```json
{
  "animalId": "550e8400-e29b-41d4-a716-446655440000",
  "type": "CHECKUP",
  "title": "Revisión general",
  "status": "COMPLETED",
  "performedDate": "2026-11-10",
  "notes": "Sin observaciones."
}
```

### Actualización parcial

Se conserva `PUT`, siguiendo Animal. Debe enviarse al menos un campo editable. `id`, `animalId`, `status`, propietario y timestamps no son editables por esta operación.

| Campo editable       | `SCHEDULED`       | `COMPLETED`       | `CANCELLED`       |
| -------------------- | ----------------- | ----------------- | ----------------- |
| `type`, `title`      | Sí, no nulos      | Sí, no nulos      | Sí, no nulos      |
| `notes`              | Sí, admite `null` | Sí, admite `null` | Sí, admite `null` |
| `scheduledDate`      | Sí, no nula       | Sí, admite `null` | Sí, no nula       |
| `performedDate`      | No                | Sí, no nula       | No                |
| `cancellationReason` | No                | No                | Sí, admite `null` |

Un campo no editable en el estado actual es inválido incluso si se envía como `null`. Se valida el estado completo resultante tras combinar los campos recibidos con los persistidos.

Cambiar la fecha de un registro `SCHEDULED` es reprogramar y exige un animal activo. Corregir textos de una tarea pendiente de un animal inactivo sigue permitido. En estados finales, corregir fechas modifica el dato histórico, sin reabrir ni programar una tarea. La fecha programada, cuando exista, debe respetar el nacimiento conocido en cualquier estado; no se limita por la fecha de salida ni por la fecha real, porque puede representar un plan que se adelantó o se canceló.

### Completar y cancelar

`POST /:healthRecordId/complete` recibe únicamente `{ "performedDate": "YYYY-MM-DD" }`. Exige estado actual `SCHEDULED`, conserva `scheduledDate`, título, tipo y notas, y cambia a `COMPLETED`. Se revalidan las fechas con el animal actual, permitiendo completar retrospectivamente tareas de animales inactivos.

`POST /:healthRecordId/cancel` recibe `{}` o `{ "cancellationReason": "Motivo" }`; el motivo también admite `null`. Exige estado actual `SCHEDULED`, conserva los demás datos y cambia a `CANCELLED`. Se permite cancelar tareas de animales inactivos.

El parser de Express interpreta un cuerpo vacío con `Content-Type: application/json` como `{}` y permite cancelar sin motivo. Una solicitud sin cuerpo ni tipo JSON no aporta un objeto y se rechaza con 400.

Repetir cualquiera de estas acciones sobre un estado final devuelve 409. No son operaciones de alternancia ni reabren registros. Si compiten completar y cancelar, solo una transición puede ganar; la otra debe observar el nuevo estado y fallar con 409.

### Eliminación

Se permite eliminar registros de cualquier estado y de animales activos o inactivos. La operación está acotada al propietario. Repetir un borrado devuelve 404. Las referencias restrictivas, si existen, impiden el borrado con 409 mediante el manejo de conflictos de persistencia.

### Filtros y paginación del historial

El historial y la agenda usan la [paginación compartida](../MODULAR_ARCHITECTURE.md#paginación-compartida). Ejemplo: `GET /api/sanity/upcoming?limit=10&offset=10`. La paginación inválida devuelve `400 VALIDATION_ERROR` en HTTP y `HEALTH_INVALID` al invocar el core directamente.

| Parámetro                      | Contrato                                                         |
| ------------------------------ | ---------------------------------------------------------------- |
| `animalId`                     | UUID opcional de un animal propio                                |
| `type`                         | Tipo de intervención opcional                                    |
| `status`                       | `SCHEDULED`, `COMPLETED`, `CANCELLED` o `ALL`; por defecto `ALL` |
| `scheduledFrom`, `scheduledTo` | Límites inclusivos opcionales de fecha programada                |
| `performedFrom`, `performedTo` | Límites inclusivos opcionales de fecha real                      |
| `limit`                        | Entero entre 1 y 100; por defecto 50                             |
| `offset`                       | Entero entre 0 y `Number.MAX_SAFE_INTEGER`; por defecto 0        |

Todos los filtros se combinan con AND. Se admiten rangos abiertos; cuando se envían ambos extremos, el inicial no puede superar al final. Los registros con fecha `null` no cumplen un filtro sobre esa fecha. Una combinación válida sin coincidencias devuelve `{ records: [], total: 0 }`.

El historial incluye animales de cualquier estado. Si se filtra por un animal ajeno o inexistente, devuelve 404; un animal propio sin registros devuelve una página vacía. El orden es `createdAt DESC, id ASC`: representa el orden de incorporación al historial, no la fecha de ejecución. Las fechas de intervención se consultan con sus filtros explícitos.

`total` cuenta todas las coincidencias antes de paginar. Un offset más allá del final devuelve una lista vacía conservando el total. El orden es determinista para un conjunto de datos dado; la paginación por offset no ofrece una instantánea estable entre solicitudes concurrentes.

### Filtros y valores por defecto de la agenda

`GET /upcoming` admite únicamente `animalId`, `type`, `scheduledFrom`, `scheduledTo`, `limit` y `offset`. Utiliza la misma validación de rangos, propiedad y paginación que el historial.

- Siempre filtra por registros `SCHEDULED` de animales `ACTIVE`.
- Si se omiten ambos extremos de fecha, aplica solamente `scheduledTo = hoy UTC + 30 días`, inclusivo. Así incluye todas las vencidas, las de hoy y las de los próximos 30 días.
- Si se envía algún extremo, respeta exactamente el intervalo solicitado; el extremo omitido queda abierto.
- Orden: `scheduledDate ASC, id ASC`, poniendo primero las tareas más antiguas.
- Un animal propio inactivo produce una página vacía, no un error de propiedad.
- `daysAhead` se sustituye por los límites explícitos. `status` y los filtros de fecha real no se aceptan en esta ruta.

Para consultar solo hoy se envían ambos extremos con la fecha actual; para vencidas se envía `scheduledTo` con ayer; para próximas se indican el inicio y el final deseados. El día de referencia se calcula una vez por operación, evitando límites incoherentes si la solicitud cruza medianoche UTC.

En ambas consultas se rechazan parámetros desconocidos, repetidos, arrays, objetos y valores vacíos. Las fechas son fechas de calendario válidas y los límites numéricos son enteros seguros. Las fechas de filtros pueden ser futuras, incluso para una consulta de realizados: en ese caso simplemente puede no haber coincidencias.

### Respuestas públicas

Creación, detalle, actualización, completar y cancelar devuelven el mismo DTO de registro. Cada elemento de historial y agenda utiliza también ese DTO:

```ts
interface IHealthResponseDto {
  id: string;
  animalId: string;
  animal: {
    id: string;
    code: string;
    crotal: string | null;
    status: "ACTIVE" | "SOLD" | "DECEASED";
  };
  type: "VACCINATION" | "DEWORMING" | "CHECKUP" | "TREATMENT" | "SHEARING";
  title: string;
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED";
  scheduledDate: string | null;
  performedDate: string | null;
  notes: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

interface IHealthPageResponseDto {
  records: IHealthResponseDto[];
  total: number;
}
```

Las fechas de negocio conservan `YYYY-MM-DD`; los timestamps se serializan como ISO. Los opcionales se incluyen como `null`, no se omiten. `animal` es un resumen del estado actual, no un snapshot histórico; la relación obligatoria y restrictiva permite exigirlo no nulo. No se exponen propietario ni timestamps de dispositivo. `HealthDtoMapper` selecciona los campos públicos y mapea también las páginas.

### Errores

Los errores de negocio son `HealthError`, derivados de `DomainError`. El core mantiene códigos y categorías, no estados HTTP; el mapper global aplica la traducción existente.

| Código                    | Categoría    | HTTP | Situación                                                  |
| ------------------------- | ------------ | ---- | ---------------------------------------------------------- |
| `HEALTH_INVALID`          | `validation` | 400  | Campos o combinación de datos inválidos                    |
| `HEALTH_INVALID_DATES`    | `validation` | 400  | Fechas incompatibles entre sí o con Animal                 |
| `HEALTH_NOT_FOUND`        | `not_found`  | 404  | Registro inexistente o ajeno                               |
| `HEALTH_ANIMAL_NOT_FOUND` | `not_found`  | 404  | Animal inexistente o ajeno                                 |
| `HEALTH_INVALID_STATE`    | `conflict`   | 409  | Completar o cancelar un registro que ya no está programado |
| `HEALTH_ANIMAL_INACTIVE`  | `conflict`   | 409  | Programar o reprogramar para un animal inactivo            |

La validación HTTP con Zod conserva `VALIDATION_ERROR` y sus detalles. Autenticación, JWT, errores de Prisma y fallos inesperados conservan el mapper global. Los errores de dominio devuelven `{ error, code }`. Al corregir fechas desde Animal se utiliza su propio `ANIMAL_INVALID_DATES` para contradicciones con Salud.

### Casos de uso implementados en core

`CreateHealthUseCase`, `UpdateHealthUseCase`, `CompleteHealthUseCase`, `CancelHealthUseCase`, `DeleteHealthUseCase`, `GetHealthUseCase`, `ListHealthUseCase` y `ListUpcomingHealthUseCase`.

Crear cubre las dos variantes de entrada; actualizar cubre las correcciones y la reprogramación. Completar y cancelar son acciones explícitas con comprobación del estado persistido. Las entradas nombradas se definen junto a cada caso de uso y los resultados compartidos en `application/results`. El resumen del animal forma parte del resultado de aplicación, no de las propiedades persistidas de la entidad sanitaria. Las mutaciones reciben `healthUnitOfWork`; las consultas reciben `healthRepository` y `animalReader`.

## Core implementado

Ubicación: `packages/core/src/health`, exportada mediante `@ayllugen/core/health/*`.

- `domain/entities/HealthEntity.ts`: constructor privado, validación y normalización en `create()`, reconstrucción confiada en `restore()`, selección explícita de propiedades y copias defensivas de timestamps. Fechas de calendario como strings, sin datos de infraestructura o DTOs HTTP.
- `domain/errors/HealthError.ts`: códigos específicos y categorías de dominio.
- `domain/services/HealthRules.ts`: reglas puras de cronología con Animal, animal activo para programación y estado programado para completar/cancelar. `HealthDate.ts` valida fechas de calendario y se reutiliza en entidad y filtros.
- `domain/ports/HealthRepository.ts`: `IHealthRepository` contiene únicamente búsquedas, listados y escrituras sanitarias, con `IHealthQuery` para sus filtros. No expone `findAnimalById` ni administra transacciones. El listado conserva su proyección relacional del animal para evitar consultas por elemento.
- `domain/ports/HealthHistoryReader.ts`: Salud expone `IHealthHistoryReader.hasDateConflict` para que Animal compruebe la cronología del historial al corregir el nacimiento o la salida.
- `animal/domain/ports/AnimalReader.ts`: puerto de Animal `IAnimalReader.findById`, de solo lectura, con `IAnimalSummary`. Incluye identidad/propietario, código/crotal, estado y fechas necesarias para las reglas. `IAnimalRepository` satisface este contrato devolviendo su entidad existente; no se duplica la búsqueda Prisma de Animal. El mapper HTTP selecciona únicamente los campos públicos.
- `application/ports/HealthUnitOfWork.ts`: `IHealthUnitOfWork.withOwnerTransaction` entrega `IHealthTransaction`, con `animals: IAnimalReader` y `health: IHealthRepository`. Ambos contratos están vinculados a la misma transacción, después del bloqueo del propietario. Resolver el callback confirma; rechazarlo revierte. Es una unidad de trabajo acotada a las operaciones sanitarias.
- `application/services/HealthValidator.ts`: métodos estáticos que reciben explícitamente el repositorio sanitario para `requireHealth` o el lector de Animal para `requireAnimal` y las validaciones de creación/actualización. Devuelve el animal consultado para evitar otra lectura al construir el resultado. No almacena adaptadores ni estado compartido.
- `application/services/HealthQueryValidator.ts`: validación común de paginación, tipos, estados y rangos para historial/agenda.
- `application/results`: resultados compartidos de registro con animal y página con total. El puerto devuelve proyecciones compatibles y no depende de resultados de aplicación.
- `application/use-cases`: ocho operaciones con entradas y retornos explícitos, inyección por constructor y export agrupado en `index.ts`.

Crear, corregir, completar, cancelar y borrar ejecutan sus lecturas, validaciones y escritura exclusivamente mediante los adaptadores entregados por la unidad de trabajo. La reconstrucción del estado actualizado ocurre después de leer dentro de esa transacción. Consultar detalle, historial y agenda recibe repositorios de lectura desde composición y no adquiere ese bloqueo.

Cada mutación captura una sola referencia temporal para timestamps y validación de fecha realizada. La agenda calcula su límite por defecto a partir de una sola lectura del reloj UTC. Las pruebas fijan ese reloj para comprobar límites de día, mes y año bisiesto.

Los casos de uso aceptan entradas tipadas. Presentación valida transportes `unknown`, UUID, campos desconocidos y parámetros HTTP repetidos. La entidad y los servicios verifican las invariantes de negocio, las combinaciones por estado, las actualizaciones vacías y los rangos/paginación.

Al actualizar una programación, enviar su misma fecha conservada no cuenta como reprogramar: una corrección de texto puede realizarse sobre un animal inactivo. Cambiar realmente esa fecha exige que el animal esté activo. Completar/cancelar comprueba primero el estado actual y rechaza estados finales; los campos omitidos permanecen y los opcionales admiten limpieza con `null` según el estado.

La validación cronológica funciona en ambas direcciones. Salud valida los límites del animal consultado dentro de su transacción. `AnimalValidator.validateUpdate` consulta `IHealthHistoryReader.hasDateConflict` cuando cambia nacimiento o salida y rechaza contradicciones con `ANIMAL_INVALID_DATES`. Los triggers SQL preparados respaldan esas comprobaciones; no sustituyen la validación de aplicación ni su error de dominio.

## Persistencia implementada

`apps/api/src/modules/health/infrastructure/persistence/HealthPrismaRepository.ts` implementa el puerto sanitario del core. Recibe `PrismaTransaction` por constructor y `buildInfrastructure` lo expone como `repositories.health` para consultas fuera de la transacción de escritura.

- `infrastructure/database/HealthPrismaUnitOfWork.ts` recibe `PrismaClient` y se registra como `infrastructure.healthUnitOfWork`. Cada operación crea un `AnimalPrismaRepository` y un `HealthPrismaRepository` nuevos con el mismo cliente transaccional. Los repositorios compartidos conservan su cliente original.
- `withPrismaOwnerTransaction` en `infrastructure/database/ownerTransaction.ts` abre la transacción Read Committed y adquiere el bloqueo del propietario en `sync_clocks` antes de entregar esos adaptadores. `AnimalPrismaUnitOfWork` utiliza la misma función. Ambos caminos abortan antes del callback si falta la fila. La unidad de trabajo no sustituye el bloqueo ni garantiza por sí sola aislamiento frente a escritores que no lo respetan.
- Las búsquedas, actualizaciones y borrados se acotan al propietario. Los listados filtran también por el propietario del animal relacionado.
- Prisma ejecuta filtros combinables, rangos inclusivos, orden estable, paginación y conteo. El resumen del animal se obtiene como relación seleccionada, sin una consulta por cada registro.
- `create`/`update` seleccionan los campos de negocio explícitamente. La actualización no cambia identidad, propietario ni `animalId`; actualiza el timestamp técnico de modificación junto con los campos editables.
- El mapeo reconstruye entidades con `restore()` y convierte columnas `DATE` a `YYYY-MM-DD`. Los valores `null` permanecen nulos. Los timestamps del servidor se obtienen de la fila persistida.
- Los errores Prisma conservan el mapper global; el adaptador no los convierte en errores HTTP ni duplica las reglas del core.

`HealthHistoryPrismaReader.hasDateConflict` busca cualquier registro propio del animal con fecha programada/realizada anterior al nacimiento propuesto o realizada posterior a la salida propuesta. No filtra por estado: también cuenta la planificación conservada en registros cancelados. Los límites desconocidos se omiten y las comparaciones son estrictas para permitir igualdad. Si ambos límites son nulos, no necesita consultar Salud.

Las lecturas de páginas y totales siguen el patrón de Animal: consultas sin bloqueo por propietario, sin promesa de una instantánea consistente ante escrituras concurrentes. Las garantías de concurrencia de las mutaciones requieren comprobar los adaptadores con PostgreSQL real.

### Schema y migración preparados

`20261114000000_health_lifecycle` implementa el rediseño de persistencia dentro de una transacción SQL:

1. Bloquea escrituras sobre Animal y Salud durante el cambio.
2. Elimina todos los registros antiguos de Salud mediante `DELETE`, según la decisión explícita de comenzar este módulo vacío. No convierte datos ambiguos ni genera intervenciones ficticias. El trigger existente registra tombstones, conserva `createdVersion` y avanza el reloj del propietario; los tombstones anteriores permanecen. No se eliminan animales ni datos de otros módulos.
3. Ejecuta las comprobaciones diferidas pendientes antes de alterar la tabla.
4. Retira `date`, `completed` y `nextDueDate`; añade `title`, `status`, `scheduledDate`, `performedDate` y `cancellationReason`. `HealthStatus` no tiene valor por defecto: cada escritura debe indicar el estado.
5. Usa `DATE` para ambas fechas y `VARCHAR(150/2000/500)` para título, notas y motivo, respectivamente. Mantiene timestamps técnicos, claves foráneas restrictivas y seguimiento de snapshots.
6. Añade checks para textos no vacíos y recortados con `btrim`, combinaciones de estado y fechas, años 0001–9999 y fecha realizada no futura, tomando el día UTC de la transacción. Core y HTTP también normalizan los textos de entrada.
7. Añade triggers diferibles de cronología en Salud y en las actualizaciones de nacimiento/salida de Animal. Comprueban fechas programadas y realizadas frente al nacimiento conocido, y fechas realizadas frente a la salida conocida. Validan cada evento, también después de forzar constraints inmediatos dentro de una transacción.

Se conserva `sync_assert_relationships`, que ya comprueba ownership, genealogía y relaciones de otros módulos. Los nuevos triggers añaden exclusivamente las comprobaciones de fechas sanitarias.

Índices del nuevo modelo:

| Columnas                               | Uso                                                      |
| -------------------------------------- | -------------------------------------------------------- |
| `userId, createdAt DESC, id`           | Historial del propietario                                |
| `userId, animalId, createdAt DESC, id` | Historial de un animal                                   |
| `userId, status, scheduledDate, id`    | Agenda por estado y fecha programada                     |
| `userId, performedDate, id`            | Rango de intervenciones realizadas                       |
| `animalId`                             | Relación restrictiva y comprobación inversa desde Animal |

Se sustituyen los índices simples de propietario, tipo y fecha antigua por los compuestos. No se introduce unicidad por tipo o fecha.

Las comprobaciones de fila no implementan transiciones: programar/reprogramar solo animales activos, impedir reabrir estados finales, mantener `animalId` inmutable y traducir las contradicciones sanitarias a errores de dominio están implementados en los casos de uso de Salud. La unidad de trabajo implementa el bloqueo de propietario previo a las lecturas; la presencia de triggers por sí sola no sustituye ese protocolo.

Los consumidores de Sync y mobile continúan pendientes de su propia migración. La fixture sanitaria de integración de Animal ya utiliza los campos nuevos para poder aplicar todo el historial SQL.

## Presentación y retirada del legacy

`modules/health/presentation/http` contiene controlador, DTOs, mapper, esquemas Zod y router. `buildContainer` ensambla los ocho casos de uso y `createRoutes` monta el router autenticado. OpenAPI registra las mismas entradas y respuestas, con fechas de calendario, paginación, acciones explícitas y errores públicos.

Se retiraron servicio, entidad, puerto, repositorio concreto, controlador, router y pruebas del servicio legacy. Salud ya no importa contratos antiguos de Animal. `application/schemas/health.schema.ts` conserva `healthRecordCreateSchema` porque `sync/application/schemas/watermelon.schema.ts` lee su `.shape.type`; no es el contrato HTTP activo. Se eliminaron los demás esquemas y tipos sin consumidores. Los contratos antiguos de Animal todavía tienen consumidores en Producción, Reproducción y Sync.

## Verificación

### Separación de repositorios y unidad de trabajo (2026-11-15)

Después de `pnpm.cmd build:shared`, desde `apps/api`:

```sh
pnpm.cmd exec jest tests/unit/application/health.test.ts tests/unit/infrastructure/health-persistence.test.ts tests/unit/infrastructure/health-unit-of-work.test.ts tests/unit/infrastructure/animal-persistence.test.ts tests/unit/presentation/health.test.ts tests/unit/presentation/animal.test.ts tests/unit/application/animal-health-dates.test.ts tests/integration/health-persistence.test.ts --runInBand
```

Resultado: 104 pruebas aprobadas y 12 pruebas de integración omitidas por falta de `HEALTH_TEST_DATABASE_URL`. Build compartido y lint correctos. El typecheck general conserva los errores legacy y no reportó diagnósticos en los archivos de este refactor.

La suite de la unidad de trabajo verifica que el callback espera el bloqueo, ambos adaptadores usan el mismo cliente local, cada operación recibe instancias nuevas, los clientes raíz conservan su independencia y operaciones superpuestas no intercambian clientes. También comprueba propagación de fallos del callback y del commit, y rechazo cuando falta la fila de bloqueo. Son pruebas del contrato del adaptador; rollback y concurrencia reales siguen pendientes de PostgreSQL.

### HTTP, composición y OpenAPI

Después de `pnpm.cmd build:shared`, desde `apps/api`:

```sh
pnpm.cmd exec jest tests/unit/presentation/health.test.ts --runInBand
```

La suite utiliza `buildInfrastructure`, `buildContainer` y `createRoutes`, sustituyendo los repositorios de Salud/Animal y la unidad de trabajo sanitaria por dobles en memoria. Cubre las ocho operaciones, Bearer y ownership, estados finales, cronología, DTOs sin campos privados, filtros estrictos, agenda, paginación, cuerpos vacíos y generación OpenAPI. No acredita integración PostgreSQL.

Resultado: 42 pruebas HTTP de Salud aprobadas. Las suites de regresión de presentación Animal, Auth, Species y cierre del servidor aprobaron otras 66 pruebas. Build compartido y lint correctos; el typecheck general sigue fallando en módulos legacy y no reportó diagnósticos en el flujo HTTP nuevo de Salud. Las 51 pruebas PostgreSQL indicadas abajo permanecen omitidas por falta de conexiones aisladas.

### Core

Desde la raíz, `pnpm.cmd build:shared`. Desde `apps/api`:

```sh
pnpm.cmd exec jest tests/unit/validation/health-entity.test.ts tests/unit/application/health.test.ts --runInBand
```

Resultado: build compartido correcto y 64 pruebas aprobadas. Cubren invariantes, reconstrucción/copia de fechas, normalización, transiciones finales, correcciones parciales, cronología con animales inactivos, ownership, borrado, uso del store transaccional y consultas de historial/agenda.

`tests/helpers/HealthMemoryUnitOfWork.ts` prepara repositorios locales en memoria y confirma las escrituras sanitarias solo si termina la operación. Reutiliza `AnimalMemoryRepository` y `HealthMemoryRepository`. Permite comprobar el comportamiento del core; no acredita bloqueos, aislamiento ni concurrencia PostgreSQL. Las pruebas de consultas verifican el contrato y su orquestación; la suite de integración del adaptador comprueba filtros, orden y paginación en la base real cuando está disponible.

### Adaptador e integración inversa con Animal

Después de `pnpm.cmd build:shared`, desde `apps/api`:

```sh
pnpm.cmd exec jest tests/unit/infrastructure/health-persistence.test.ts tests/unit/infrastructure/animal-persistence.test.ts tests/unit/application/animal-health-dates.test.ts tests/unit/application/health.test.ts tests/unit/validation/health-entity.test.ts tests/unit/presentation/animal.test.ts tests/integration/health-persistence.test.ts tests/integration/health-schema.test.ts tests/integration/animal-persistence.test.ts --runInBand
```

Resultado de esta etapa: 97 pruebas aprobadas, build compartido y lint correctos. El typecheck general conserva errores legacy; no reportó diagnósticos en los archivos nuevos ni en la composición modificada. Se omitieron 51 pruebas PostgreSQL: 12 del adaptador Salud, 26 del schema Salud y 13 de Animal, por falta de las conexiones aisladas.

`tests/integration/health-persistence.test.ts` requiere `HEALTH_TEST_DATABASE_URL`, crea un schema temporal propio, aplica todas las migraciones y lo elimina al terminar. Utiliza los repositorios reales de Salud y Animal, `HealthPrismaUnitOfWork` y sus casos de uso. Cubre persistencia, ownership, proyecciones, cronología bidireccional, filtros y paginación, rollback de filas/snapshots/relojes, borrado restringido, completar contra cancelar, correcciones concurrentes y carreras entre Salud y cambios de nacimiento, salida o eliminación de Animal. Su omisión no verifica esas garantías.

### Schema y migración

Desde la raíz, `pnpm.cmd build:shared`. Desde `apps/api`:

```sh
pnpm.cmd exec prisma validate
pnpm.cmd exec prisma generate
pnpm.cmd exec jest tests/integration/health-schema.test.ts tests/integration/animal-persistence.test.ts tests/unit/infrastructure/animal-persistence.test.ts tests/unit/presentation/animal.test.ts tests/unit/validation/animal-entity.test.ts --runInBand
```

La suite `tests/integration/health-schema.test.ts` requiere `HEALTH_TEST_DATABASE_URL` aislada. Crea un schema temporal único, aplica todas las migraciones, prepara datos antiguos justo antes del cambio de Salud y elimina el schema al terminar. No usa `DATABASE_URL` como fallback.

Sus 26 casos cubren limpieza y tombstones, conservación de otros datos, snapshots nuevos, restricciones de estado/textos/fechas, ownership, borrado restrictivo, fechas en ambas direcciones, rollback de snapshots y relojes, constraints inmediatos y concurrencia entre escritores SQL que adquieren el bloqueo de propietario. No es una prueba de futuros casos de uso o endpoints de Salud.

Resultado de la etapa de schema: Prisma válido, cliente generado y build compartido correctos; 38 pruebas focalizadas de Animal aprobadas. Se omitieron 26 pruebas PostgreSQL de Salud y 13 de Animal por falta de sus conexiones aisladas. La migración SQL y sus garantías de persistencia siguen pendientes de ejecución real.

## Plan de implementación

- [x] Acordar y documentar las reglas de negocio.
- [x] Concretar contratos de operaciones y consultas: rutas, entradas, errores, orden estable, límites y valores por defecto de paginación/agenda.
- [x] Rediseñar Prisma y preparar la migración SQL, definiendo el tratamiento del legacy.
- [x] Implementar entidad, reglas, puertos y casos de uso del core.
- [x] Implementar persistencia transaccional e integración de validaciones con Animal.
- [x] Implementar controlador, DTO mapper, validaciones, rutas, composición y OpenAPI.
- [x] Retirar servicio y adaptadores antiguos de Salud, adaptar pruebas y eliminar sus imports legacy de Animal.
- [x] Eliminar contratos que pierdan su último consumidor y actualizar la lista de retirada de Animal.
- [ ] Verificar reglas, HTTP, persistencia, rollback y concurrencia Salud/Animal con PostgreSQL aislado.

Las pruebas de integración omitidas no acreditarán garantías transaccionales. La implementación debe actualizar este documento con el contrato final y los resultados reales de verificación.
