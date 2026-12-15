# Arquitectura y guía del refactor

## Dirección y estado actual

La migración es incremental: las reglas de negocio y casos de uso se extraen a `packages/core`, y cada aplicación implementa sus adaptadores. **Species es la referencia del flujo nuevo de la API.** La existencia de módulos antiguos no convierte sus patrones en reglas para módulos nuevos.

Esta guía describe lo implementado y distingue las garantías pendientes. No implica que todos los módulos o clientes ya utilicen esta estructura.

## Distribución de responsabilidades

Rutas relativas a la raíz del monorepo:

```text
packages/core/src/
  shared/errors/DomainError.ts       contrato de errores de negocio
  species/domain/                   entidad, errores y puertos
  species/application/use-cases/    casos de uso
apps/api/src/
  composition/infrastructure.ts    construye repositorios, UUID, bcrypt y JWT
  composition/container.ts         ensambla casos de uso y controladores
  modules/specie/
    presentation/http/             controlador, DTOs, mapper, Zod y router
    infrastructure/persistence/    repositorio Prisma
  presentation/http/HttpResult.ts   resultado del controlador HTTP
  presentation/errors/             traducción común de errores
  presentation/middlewares/        autenticación y manejo HTTP
  presentation/routes/index.ts     registro de rutas activas
  index.ts                         arranque y composición
  server.ts                        configuración de Express
```

`modules/specie` (singular) es el adaptador nuevo. `modules/species` (plural) pertenece a la implementación anterior.

## Flujo de una solicitud

```text
Express → autenticación → SpecieRouter → SpecieController
        → caso de uso del core → puerto de repositorio → SpeciePrismaRepository
```

- El router extrae el usuario autenticado y adapta `HttpResult` a Express mediante handlers `async`. Express 5 propaga automáticamente los rechazos de sus promesas al middleware de errores; las operaciones deben esperarse con `await` o devolverse con `return`.
- El controlador recibe entradas `unknown`, valida con Zod, ejecuta el caso de uso y proyecta un DTO. No recibe `Request` ni `Response`.
- El core contiene reglas y orquestación de negocio; depende de puertos, no de Express, Prisma, Inversify o apps.
- El repositorio recibe `userId` por operación y aplica el alcance por propietario. No mantiene un usuario configurado permanentemente.
- `buildInfrastructure` construye los adaptadores y expone repositorios, generador de IDs, hasher y servicio de tokens mediante sus puertos. `buildContainer` recibe esas dependencias y ensambla los casos de uso y controladores al arrancar.
- Los repositorios reciben el cliente de persistencia por constructor. Species, User, Animal y Salud reciben `PrismaTransaction`. Auth y las unidades de trabajo de Animal, Salud y Reproducción reciben `PrismaClient` porque inician transacciones. Reproducción admite el cliente raíz para lecturas coherentes o el cliente de la transacción en curso. `buildInfrastructure` inyecta la instancia Prisma; cada unidad de trabajo construye adaptadores locales con el cliente transaccional.
- Los adaptadores de persistencia seleccionan explícitamente las propiedades de dominio al reconstruir entidades, evitando propagar filas completas mediante spread. Sus métodos públicos declaran los retornos definidos por el puerto, incluido `Promise<Entidad | null>` para búsquedas que pueden no encontrar resultados.
- Cada controlador recibe un objeto `I<Modulo>UseCases` con propiedades explícitas terminadas en `UseCase`. Todos los controladores se construyen en variables locales antes del retorno del contenedor.

### JWT y autenticación HTTP

- `JwtTokenService`, en `modules/auth/infrastructure/security`, encapsula firma, verificación y validación Zod del payload. Recibe secretos y duraciones por constructor. `tokenService.ts`, en el mismo directorio, construye y exporta una única instancia configurada, compartida por `buildInfrastructure` y el middleware HTTP.
- `ITokenService` mantiene `issue()` y `verifyRefresh()` como operaciones del core. `buildInfrastructure` expone la instancia compartida mediante ese puerto y los casos de uso la reciben por constructor. `verifyAccess()` pertenece al adaptador y lo utiliza directamente `authMiddleware`.
- Los routers importan `authMiddleware` directamente. El middleware extrae Bearer y llama a `tokenService.verifyAccess(token)` conservando el contexto de la instancia. `App` y el agregador de rutas reciben los controladores; la autenticación se conecta dentro de los routers. En pruebas, la clase JWT admite configuraciones independientes y el middleware compartido utiliza la configuración de la aplicación o un mock de su módulo.
- El adaptador distingue access y refresh mediante `tokenUse`, genera un `jti` único por refresh y obtiene su vencimiento del `exp` del token recién emitido. La lectura de `exp` es privada y no sustituye la verificación de tokens recibidos. Las duraciones conservan formatos como `15m` y `7d`.
- `verifyRefresh()` traduce errores JWT a `AuthError` con `INVALID_REFRESH_TOKEN`. Los errores JWT de access llegan al mapper HTTP, conservando `INVALID_TOKEN` y `TOKEN_EXPIRED`.
- Se retiró `shared/utils/jwt.ts`. Las pruebas del adaptador están en `tests/unit/infrastructure/jwt-token-service.test.ts`.

DTOs, esquemas y mappers cumplen responsabilidades distintas; no aplica la antigua prohibición general de DTOs. Tampoco se exige un árbol de cuatro capas dentro de cada módulo de la API.

### Contratos y mapeo de respuestas HTTP

En los módulos migrados, los contratos de respuesta y su conversión siguen este patrón dentro de `presentation/http`:

- `<modulo>Dto.ts` define interfaces `I<Modulo>ResponseDto`, como `IUserResponseDto` e `IAuthResponseDto`.
- `<Modulo>DtoMapper.ts` expone una clase con el método estático `toResponse(...)`, con retorno explícito del DTO correspondiente.
- El mapper selecciona explícitamente los campos públicos, convierte fechas a ISO cuando corresponde y reutiliza otros mappers para respuestas anidadas. Evitar propagar entidades o resultados completos mediante spread a la respuesta HTTP.
- Los métodos del controlador declaran `Promise<HttpResult<DTO>>`, `Promise<HttpResult<DTO[]>>` para listas o `Promise<HttpResult<null>>` para respuestas sin contenido. Construyen el resultado con `ok`, `created` o `noContent`.
- Los DTOs HTTP pertenecen a presentación; el core devuelve entidades o resultados de aplicación. Los esquemas Zod y OpenAPI deben mantenerse alineados con los contratos HTTP.
- Usar `z.object()` en Auth, creación y edición. Zod descarta las propiedades desconocidas; pasar al caso de uso solo el resultado de `parse()`, el usuario autenticado y los identificadores de la ruta. En PUT parciales debe quedar al menos un campo editable después de descartar los extras.
- Usar `z.strictObject()` en filtros, paginación y acciones donde ignorar un error de escritura cambiaría el resultado, como completar o cancelar una intervención. Los campos adicionales producen `400 VALIDATION_ERROR`. En las pruebas, validar las respuestas con esquemas estrictos para detectar campos privados inesperados.

Por ejemplo, registro, login y refresh usan `AuthDtoMapper.toResponse(...)` para devolver `IAuthResponseDto`; este mapper delega la conversión del usuario a `UserDtoMapper.toResponse(...)`. Logout y cambio de contraseña devuelven `HttpResult<null>` con estado 204.

### Paginación compartida

Los listados paginados usan `limit` y `offset`. Este estándar ya se aplica al listado de animales, hijos directos, historial sanitario y agenda.

| Parámetro | Significado                                             | Rango inclusivo             | Si se omite |
| --------- | ------------------------------------------------------- | --------------------------- | ----------- |
| `limit`   | Máximo de elementos de la página                        | 1–100                       | 50          |
| `offset`  | Cantidad de coincidencias que se omiten desde el inicio | 0–`Number.MAX_SAFE_INTEGER` | 0           |

En HTTP cada parámetro admite una sola cadena de dígitos decimales. Los valores vacíos, espacios, signos, fracciones, notación exponencial o hexadecimal, parámetros repetidos y campos desconocidos devuelven `400 VALIDATION_ERROR`. Por ejemplo, `?limit=20&offset=20` solicita la segunda página de 20 elementos; `?limit=1e2` y `?offset=` son inválidos.

**Cómo añadir un listado:**

1. **Core:** usar [Pagination.ts](../../packages/core/src/shared/pagination/Pagination.ts). La entrada del caso de uso extiende `Partial<IPagination>` y la consulta del repositorio extiende `IPagination`. Aplicar `withPaginationDefaults(input)` y comprobar `isValidPagination` antes de leer el repositorio. Si falla, lanzar el error de validación propio del módulo. El core recibe números, incluso cuando se invoca sin HTTP.
2. **HTTP:** importar [paginationSchema](src/presentation/http/paginationSchema.ts). Usarlo directamente si solo se pagina, como en hijos directos, o extenderlo con los filtros del módulo. Evitar `z.coerce.number()` y las copias locales de límites o valores predeterminados.
3. **Persistencia:** aplicar propietario y filtros tanto al listado como al conteo. Ordenar de forma determinista con un desempate único, por ejemplo `id ASC`. En Prisma usar `take: query.limit` y `skip: query.offset`. `total` cuenta todas las coincidencias antes de paginar; si el desplazamiento supera el total, devolver una lista vacía con el total filtrado. El orden estable no garantiza una instantánea entre solicitudes concurrentes.
4. **OpenAPI y pruebas:** registrar en `request.query` el mismo esquema que valida el controlador. Comprobar límites, valores omitidos, parámetros inválidos y el total filtrado. Añadir la ruta a [la prueba del contrato compartido](tests/unit/validation/pagination.test.ts) para verificar los parámetros generados.

Ejemplo de consulta con filtros, como en [Animal](src/modules/animal/presentation/http/animalSchema.ts):

```ts
export const animalQuerySchema = paginationSchema.extend({
  speciesId: z.uuid().optional(),
  sex: sexSchema.optional(),
  status: z.enum([...ANIMAL_STATUSES, "ALL"]).default("ACTIVE"),
  search: z.string().trim().max(ANIMAL_IDENTIFIER_MAX_LENGTH).optional(),
});
```

El nombre de la colección pertenece al contrato de cada módulo: Animal devuelve `{ animals, total }`, Salud devuelve `{ records, total }` y Reproducción devuelve `{ cycles, total }`.

### Contratos de los casos de uso

- Las entradas compuestas se definen como interfaces `I<Operacion>Input` junto al caso de uso que las recibe, como `ICreateSpecieInput`, `IRegisterInput`, `ILoginInput` e `IChangePasswordInput`.
- Las operaciones que reciben únicamente un identificador o token mantienen ese parámetro directo. El usuario autenticado puede pasarse como argumento separado, como en el cambio de contraseña.
- Todos los métodos `execute()` declaran su retorno explícitamente: una entidad, una colección, un resultado de aplicación o `Promise<void>`, según la operación.
- Si una salida compuesta pertenece a un único caso de uso, su interfaz `I<Operacion>Result` se define junto a él. Cuando basta con devolver una entidad o colección, se utiliza ese tipo directamente.
- Los resultados compartidos se ubican en `application/results`. Registro, login y refresh devuelven `IAuthResult`, definido en `auth/application/results/AuthResult.ts`, con tokens y `UserEntity`.
- El sufijo `Result` describe los datos de una operación exitosa; los errores se propagan mediante excepciones de dominio. La carpeta `results` es una convención del proyecto para contratos compartidos.
- El mapper HTTP transforma el resultado de aplicación en el DTO de respuesta. `AuthDtoMapper.toResponse(result: IAuthResult)` devuelve `IAuthResponseDto`, cuyo usuario es `IUserResponseDto`. El core permanece independiente de los contratos HTTP.

### Constantes del dominio

Animal y Salud definen sus valores permitidos y límites de texto en `domain/constants/AnimalConstants.ts` y `domain/constants/HealthConstants.ts`. Las listas se declaran con `as const` y los tipos se derivan con `(typeof LISTA)[number]`. Las entidades, validadores y esquemas Zod reutilizan estas constantes. `ALL` solo amplía los filtros de consulta; cada operación conserva sus restricciones, como admitir únicamente `SCHEDULED` o `COMPLETED` al crear una intervención.

Prisma mantiene sus propios enums. Después de generar el cliente, `tests/unit/infrastructure/domain-enums.test.ts` compara sus valores con los del core sin depender del orden de declaración.

### Construcción y reconstrucción de entidades

- Las entidades tienen constructor privado y `create()` valida las invariantes de creación. Species valida identidad, nombre y descripción, y normaliza sus textos. User exige ID y hash no vacíos, DNI de ocho dígitos y fechas `Date` válidas; conserva los valores originales. RefreshToken exige usuario y token no vacíos y una fecha válida, que puede estar en el pasado.
- Las entidades seleccionan y copian las propiedades recibidas para que modificar el objeto de entrada no altere su estado. Los valores mutables, como `Date`, se copian tanto al construir como al devolverlos mediante getters.
- `restore()` se reserva para entidades reconstruidas por adaptadores de persistencia. En User y Species confía en los datos persistidos: omite las validaciones de `create()` (incluidas las fechas de User) y la normalización, conservando los valores almacenados. Mantiene las mismas copias defensivas que la creación y espera los tipos declarados, incluidas instancias `Date`; no es una entrada para datos HTTP.
- RefreshToken utiliza únicamente `create()`, ya que actualmente no necesita reconstrucción desde persistencia. Se añade `restore()` cuando existe ese uso concreto.
- Animal utiliza strings `YYYY-MM-DD` para fechas de calendario y `Date` con copias defensivas para timestamps. `create()` valida y normaliza código/crotal; `restore()` confía en persistencia. `isFounder` es derivado, no persistido.
- Animal y Salud usan `shared/dates/isCalendarDate.ts` del core para comprobar el formato `YYYY-MM-DD` y la existencia del día (años 0001–9999). Cada dominio decide qué fechas pueden ser futuras y qué error devolver. Por ejemplo, Salud permite programar para mañana, pero no registrar como realizada una intervención de mañana.

## Errores

`DomainError` expone `code`, `kind` y un mensaje apto para el consumidor. `SpecieError` lo especializa con códigos `SPECIE_*`; no existen aliases plurales en el contrato nuevo.

El mapper HTTP común traduce `validation` a 400, `not_found` a 404, `conflict` a 409 y `unauthenticated` a 401, conservando el código específico. También maneja Zod, autenticación/JWT y errores conocidos del parser. Los fallos desconocidos devuelven un 500 genérico.

La autenticación utiliza `UnauthenticatedError`; acepta un único token Bearer con esquema insensible a mayúsculas y verifica el JWT. El middleware de errores añade `WWW-Authenticate: Bearer` a las respuestas 401.

Los mensajes técnicos de Prisma no deben convertirse en mensajes públicos de dominio. `AppError`, el manejo HTTP anterior, el middleware de validación antiguo y el contenedor `shared/di` fueron retirados. Sus consumidores pendientes conservan imports rotos hasta su migración; es una decisión explícita de esta etapa.

Los casos de uso conservan sus errores de negocio específicos. Como respaldo global, `presentation/errors/mapHttpError.ts` traduce errores conocidos de Prisma: `P2002` a 409 `RESOURCE_CONFLICT`, `P2003` a 409 `RELATION_CONFLICT` y `P2025` a 404 `RESOURCE_NOT_FOUND`. Este último puede indicar un registro relacionado requerido, no necesariamente el recurso de la URL. Las respuestas usan mensajes públicos fijos y no exponen mensajes ni metadatos de Prisma. Los demás errores, incluidos fallos de conexión o validación de consultas Prisma, conservan el 500 genérico. Los repositorios no necesitan capturar estas excepciones y el core no depende de Prisma.

## Borrado de Species

El borrado es físico y solo se permite si ningún animal del usuario referencia la especie, incluidos vendidos y fallecidos. La clave foránea `Animal.speciesId` conserva `onDelete: Restrict` como garantía de base de datos. El nombre queda disponible al eliminar la fila; una creación posterior recibe un ID nuevo. No existe restauración de especies. El trigger existente mantiene el registro técnico del borrado en `sync_records`.

La migración `20261101010000_species_physical_deletion` termina los borrados lógicos anteriores y retira `Species.deletedAt`. Si una especie previamente eliminada todavía tiene animales asociados, la clave foránea impide aplicar esa limpieza; no se eliminan animales en cascada.

## Añadir el siguiente módulo

### Referencia Animal

Animal está migrado con creación, actualización parcial, consulta con padres directos, listado filtrado/paginado, hijos directos paginados y eliminación física restringida. Sus contratos y decisiones se detallan en [Animal](docs/ANIMAL_MODULE.md). Las rutas y su registro OpenAPI reflejan este alcance.

Las mutaciones usan `IAnimalUnitOfWork.withOwnerTransaction`, que entrega `IAnimalTransaction` con `animals: IAnimalRepository`, `species: ISpecieReader`, `health: IHealthHistoryReader` y `breeding: IBreedingHistoryReader`. Animal importa los lectores de sus módulos de origen para comprobar la especie, los límites cronológicos y los datos de un parto vinculado.

`AnimalPrismaUnitOfWork` construye `AnimalPrismaRepository`, `SpeciePrismaReader`, `HealthHistoryPrismaReader` y `BreedingHistoryPrismaReader` con el mismo cliente transaccional. El repositorio de Animal conserva la genealogía y `hasReferences`, una consulta de relaciones entrantes. El detalle y los listados usan directamente el repositorio raíz. La consulta de hijos incluye todos los estados, mientras que el listado general usa activos por defecto.

`AnimalValidator` recibe el contexto local en `validateCreation(stores, animal)` y `validateUpdate(stores, previousAnimal, nextAnimal)`. Estos métodos estáticos coordinan las comprobaciones de especie, unicidad, parentesco, fechas y referencias. Las reglas puras entre animales permanecen en el dominio.

`20261110000000_animal_lifecycle` retira el trigger destructivo `sync_animal_deleted`, reemplaza cascadas/desvinculaciones por restricciones y añade claves foráneas para reproductores macho/hembra. Conserva el seguimiento técnico y las comprobaciones de ownership, actualizadas al nuevo modelo, con comprobación adicional de ciclos y cronología parental. Mantiene timestamps de dispositivo como infraestructura. Las pruebas PostgreSQL son opt-in; su omisión no acredita integración ni aplicación de la migración.

### Referencia Salud

Salud tiene core en `packages/core/src/health`, repositorio `HealthPrismaRepository` y unidad de trabajo `IHealthUnitOfWork` en `health/application/ports`. El repositorio conserva las operaciones sanitarias y los listados con proyección del animal; la búsqueda individual de animales pertenece a `IAnimalReader`, del módulo Animal. Las consultas reciben ambos contratos y las mutaciones reciben la unidad de trabajo.

`HealthPrismaUnitOfWork` entrega `animals: IAnimalReader` y `health: IHealthRepository`. Reutiliza `AnimalPrismaRepository` y construye un repositorio sanitario con el mismo cliente transaccional; cada callback recibe instancias nuevas.

Las unidades de Animal y Salud comparten `withPrismaOwnerTransaction` en `infrastructure/database/ownerTransaction.ts`. Abre la transacción Read Committed, bloquea la fila del propietario en `sync_clocks` antes de las lecturas y aborta si falta esa fila. El resultado del callback determina la confirmación o el rollback. La composición ensambla las ocho operaciones HTTP de Salud en `/api/sanity`. Consultar [contratos y verificación de Salud](docs/HEALTH_MODULE.md).

### Criterio de repositorios y transacciones

- Cada módulo publica sus lectores en archivos independientes de `domain/ports`. Las unidades de trabajo importan esos contratos con `import type` y definen únicamente el contexto transaccional y la unidad de trabajo. Por ejemplo, Salud consume `IAnimalReader`, que devuelve un `IAnimalSummary` compatible con la entidad existente.
- Repositorios y lectores definen contratos independientes. TypeScript comprueba su compatibilidad estructural al inyectarlos: `IAnimalRepository.findById` devuelve `AnimalEntity | null`, compatible con `IAnimalSummary | null` de `IAnimalReader`. Así Salud reutiliza la misma búsqueda. `ISpecieReader.exists` e `IHealthHistoryReader.hasDateConflict` usan adaptadores especializados que devuelven un booleano.
- Coordinar lecturas, reglas y escrituras que deban ser atómicas con una unidad de trabajo acotada. Los contratos pertenecen a aplicación/core y la implementación administra clientes y bloqueos en infraestructura. No pasar clientes Prisma a casos de uso ni cambiar el cliente de repositorios compartidos.
- Mantener consultas de lectura eficientes: los listados pueden combinar tablas y devolver proyecciones específicas. El resumen del animal en el historial sanitario no requiere cargar animales uno por uno.
- La unidad de trabajo no garantiza por sí sola exclusión mutua ni una instantánea estable. Definir aislamiento, bloqueos y protocolo de escritores según las reglas, y comprobarlos con integración real.
- Animal, Salud y [Reproducción](docs/BREEDING_MODULE.md#persistencia-e-integridad-entre-módulos) tienen unidades de trabajo independientes. Las de Animal y Reproducción reutilizan `buildAnimalTransaction` para construir los adaptadores locales con el cliente de la transacción en curso. Auth conserva operaciones atómicas específicas.

Referencias revisadas para esta decisión:

- [Esdrasmelo/typescript-hexagonal-architecture](https://github.com/Esdrasmelo/typescript-hexagonal-architecture/tree/8f39d31e6ec414d0cf6fbce1fbce949542773cb1): `AddMemberUseCase` coordina repositorios separados; `OrganizationPrismaRepository.createWithOwner` encapsula una escritura atómica específica. Sus lecturas de membresía no equivalen al protocolo de bloqueo de Ayllu.
- [Cockburn, arquitectura hexagonal](https://alistair.cockburn.us/hexagonal-architecture): puertos definidos por propósito e independencia de infraestructura; no prescribe un repositorio por tabla.
- [Cosmic Python, Unit of Work](https://www.cosmicpython.com/book/chapter_06_uow.html): coordinación de repositorios mediante una sesión transaccional común.
- [Microsoft, diseño de persistencia DDD](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/infrastructure-persistence-layer-design): repositorios por agregado y consultas de lectura que pueden combinar datos.

### Identidad y fechas de registros sincronizables

Todo registro que se sincronice de forma independiente, incluidos los vínculos que se puedan crear y eliminar sin conexión, tiene un UUID propio y cuatro marcas de tiempo en Prisma:

```prisma
id              String   @id @default(uuid())
clientCreatedAt DateTime @default(now())
clientUpdatedAt DateTime @default(now())
createdAt       DateTime @default(now())
updatedAt       DateTime @updatedAt
```

- Al sincronizar un alta offline, conservar el UUID generado en el dispositivo y las dos fechas del cliente. `clientCreatedAt` es inmutable; `clientUpdatedAt` refleja la última edición local, incluso si ocurrió antes del primer envío. Un reintento conserva el UUID. Recrear un registro eliminado requiere un UUID nuevo para no reutilizar una identidad con marca de eliminación (tombstone).
- `createdAt` y `updatedAt` registran las escrituras del servidor. Las fechas del cliente son metadatos de persistencia y Sync, no entradas de los casos de uso de negocio. Ninguna de las cuatro sustituye a la fecha del evento, como `matingDate`.
- Usar versiones del servidor para detectar cambios y conflictos. El reloj del dispositivo no determina el orden de sincronización.

### Pasos

1. Acordar reglas, ownership y alcance funcional de la migración.
2. Definir entidad, errores, puertos y casos de uso en el core siguiendo Species, sin añadir abstracciones para necesidades hipotéticas.
3. Implementar adaptador de persistencia y presentación en la API: esquemas, DTOs, mapper, controlador y router según lo necesario.
4. Construir dependencias en `src/composition` e inyectar el controlador al registro de rutas.
5. Añadir pruebas de comportamiento según el cambio. Usar integración real cuando sea necesario verificar restricciones o transacciones.
6. Registrar cada operación activa en [OpenAPI](OPENAPI_ARCHITECTURE.md) usando los esquemas del controlador. Al desactivar un router, retirar también su registro del índice y actualizar la prueba del inventario público.

Usar entradas públicas existentes como:

```ts
import { DomainError } from "@ayllugen/core/errors/domain";
import type { ISpecieRepository } from "@ayllugen/core/species/domain/ports/SpecieRepository";
```

Consultar `packages/core/package.json` para los exports. No reutilizar los antiguos paths `/species/create`, `/entity` o `/deletion-policy`. Cada módulo migrado exporta sus casos de uso explícitamente desde `application/use-cases/index.ts`; composición y controladores utilizan esa entrada.

Seguir nombres concretos como `SpecieEntity`, `CreateSpecieUseCase`, `SpeciePrismaRepository`, `SpecieController` y `SpecieRouter`. Mantener el estilo existente y no renombrar contratos públicos solo para uniformarlos.

### Interfaces, imports y errores

- Las interfaces propias de los módulos migrados llevan el prefijo `I`: `IUserProps`, `IRefreshTokenProps`, `ITokenIdentity`, `IIssuedTokens`, puertos, entradas, resultados y DTOs. Los aliases de tipos, como `AuthErrorCode`, conservan nombres sin ese prefijo.
- Usar `import type` para símbolos utilizados únicamente en anotaciones de tipos. Mantener imports de valor cuando se construyen instancias, se invocan métodos estáticos o se utiliza `instanceof`.
- Preferir nombres descriptivos para dependencias, como `idGenerator`. En los controladores, guardar la entrada validada en una variable local (`input` o un nombre específico para identificadores) antes de llamar al caso de uso, separando validación, ejecución y mapeo de respuesta.
- En los casos de uso, nombrar las dependencias de repositorio por módulo: `animalRepository`, `specieRepository`, `userRepository` y `authRepository`. Evitar nombres genéricos como `repository` o abreviados como `users` y `auth`, incluso cuando solo se inyecta un repositorio.
- Cada error de dominio declara `public readonly code` con la unión de códigos de su módulo. El mapa `kindByCode` utiliza `satisfies Record<ErrorCode, DomainErrorKind>` para comprobar que cubre todos los códigos con categorías válidas.
- Esta convención de tipos conserva los códigos y mensajes públicos existentes.

## Coexistencia durante la migración

Los casos de uso de Auth construyen `RefreshTokenEntity.create(...)` con usuario y token no vacíos y una fecha válida. Sus getters son de solo lectura y la fecha se copia para evitar mutaciones externas. Una fecha pasada es válida como dato; la vigencia se comprueba al renovar. El adaptador Prisma mapea explícitamente sus propiedades a los datos persistidos.

En Auth, registro y cambio de contraseña construyen `PlainPassword.create(...)`, un objeto de valor que valida la política antes del hashing. `IPasswordHasher.hash` recibe `PlainPassword`; `verify` recibe un `string` para no aplicar nuevas reglas a credenciales existentes. `UserEntity` conserva únicamente el hash. La representación de texto/JSON de `PlainPassword` está redactada; el adaptador de hashing accede explícitamente a `value`.

- Los módulos anteriores pendientes conservan servicios, Inversify y otras convenciones. User/Auth ya migraron: sus entidades, puertos y casos de uso están en `packages/core/src/user` y `auth`; los adaptadores de la API usan `presentation/http` e `infrastructure`. `AuthRepository` define operaciones atómicas de cuenta/sesiones sin exponer Prisma al core. El antiguo archivo `auth/application/schemas/auth.schema.ts` conserva únicamente la inicialización OpenAPI que todavía importa sync.
- Species, Animal, Salud, Reproducción, Auth y `/users/me` están montados. La reactivación de los demás módulos forma parte de migraciones posteriores.
- Reproducción expone [17 operaciones en `/api/breedings`](docs/BREEDING_MODULE.md#contrato-http). Solo mantiene `breeding/application/schemas/breeding.schema.ts` para los campos `projectedCOI` y `riskLevel` del esquema inactivo de Sync. El contrato HTTP usa `breeding/presentation/http/breedingSchema.ts`.
- Salud retiró servicio, entidad, puerto y adaptadores legacy, junto con sus imports antiguos de Animal. Conserva únicamente `health/application/schemas/health.schema.ts`, porque Sync consume `healthRecordCreateSchema.shape.type`. El contrato activo está en `health/presentation/http/healthSchema.ts`.
- Animal conserva únicamente contratos legacy que aún importan módulos pendientes: `domain/entities/Animal.ts`, `domain/repositories/IAnimalRepository.ts`, `domain/services/AnimalRules.ts` y `application/schemas/animal.schema.ts`. Sus antiguos servicio, repositorio concreto, controlador y router se retiraron. Sync/mobile requieren una migración posterior al nuevo contrato Animal antes de reactivarse.
- Conservar las migraciones SQL y sus constraints/triggers. Una reorganización de código no justifica cambiar garantías de persistencia.
- Los documentos especializados de sync y OpenAPI describen sus propios subsistemas y necesitan revisión cuando se trabaje en ellos.

## Pendientes explícitos de Species

- Verificar el manejo global de errores de persistencia con PostgreSQL real; las pruebas HTTP actuales simulan errores Prisma.
- Alinear la búsqueda de nombres sin distinción de mayúsculas con la unicidad de la base.
- Definir la política ante actualizaciones concurrentes y la garantía del borrado frente a asociaciones de animales.
- Ampliar información de diagnóstico cuando se defina una política para detalles técnicos. La composición inyecta la instancia compartida de `infrastructure/logging/logger.ts`, construida mediante `createLogger.ts`, con contrato `shared/logging/Logger.ts` y contexto HTTP antes de los parsers. La instancia compartida es transitoria hasta migrar los consumidores antiguos a inyección.
- Adaptar pruebas e imports antiguos.

El mapeo correcto de errores HTTP no garantiza atomicidad ni detección de actualizaciones perdidas. Consultar [README](README.md) para comandos y limitaciones de las verificaciones.
