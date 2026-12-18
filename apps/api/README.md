# AylluGen — backend

API Node.js/TypeScript con Express, Prisma/PostgreSQL, Zod y JWT dentro de un monorepo pnpm.

## Alcance

El [alcance del MVP](docs/MVP.md) fija la gestión individual de animales y prioriza la migración del backend antes del refactor móvil.

La API mantiene 44 operaciones: 36 de gestión ganadera para la futura web, seis de autenticación y cuenta, y dos de sincronización para el móvil. Un cambio confirmado por REST se incluye en el siguiente Pull que cubra su versión. Un cambio confirmado por Push queda disponible para las consultas REST.

El backend consta de siete módulos: **Species, Animal, User, Auth, Salud, Reproducción y Sync**. El dominio y los casos de uso están en `packages/core`, los adaptadores en `src/modules` y el ensamblaje explícito en `src/composition`. La retirada de código inactivo conserva el esquema Prisma, los datos históricos y las restricciones de integridad de PostgreSQL.

Salud tiene core, repositorio Prisma, integración inversa de fechas con Animal y ocho operaciones HTTP documentadas en OpenAPI. Sus mutaciones utilizan una unidad de trabajo acotada que coordina el lector de Animal y el repositorio sanitario dentro de la misma transacción y bloqueo por propietario. Ver [reglas, contratos y verificación](docs/HEALTH_MODULE.md). La migración sanitaria preparada elimina los registros antiguos de Salud conservando tombstones técnicos, según el reinicio acordado del módulo. Las nuevas operaciones y comprobaciones de fechas de Animal requieren aplicar ese schema.

[Reproducción](docs/BREEDING_MODULE.md#contrato-http) expone 17 operaciones en `/api/breedings`. `20261214000000_breeding_cycles` elimina los registros antiguos de `breedings` conservando sus tombstones, los animales y su genealogía. Animal y Reproducción requieren esta migración para comprobar los vínculos de nacimiento y los límites del historial reproductivo.

## Preparación y ejecución

Para el primer arranque del MVP, crear una base PostgreSQL vacía y configurar `DATABASE_URL` en `apps/api/.env` para apuntar a ella. Los datos de prueba anteriores quedan fuera de la carga inicial. Las migraciones se aplican en orden sobre la base nueva. Ver [decisión de compatibilidad](docs/MVP.md).

Desde la raíz del monorepo:

```sh
pnpm install --frozen-lockfile
pnpm build:shared
cd apps/api
pnpm prisma:generate
pnpm prisma:deploy
pnpm dev
```

Configurar en el entorno o en `.env` privado:

- `DATABASE_URL`: conexión PostgreSQL.
- `JWT_SECRET`: al menos 32 caracteres.
- `PORT`: opcional, por defecto `3000`.
- `NODE_ENV`: `development`, `production` o `test`.
- `REFRESH_TOKEN_SECRET`: mínimo 32 caracteres. En producción es obligatorio y debe ser distinto de `JWT_SECRET`. En desarrollo y pruebas, si se omite se utiliza `JWT_SECRET`.
- `JWT_EXPIRES_IN` y `REFRESH_TOKEN_EXPIRES_IN`: por defecto `15m` y `30d`. Usar enteros positivos con unidad `s`, `m`, `h`, `d` o `w`. Los valores explícitos del entorno prevalecen sobre los predeterminados.
- `SYNC_PUSH_LIMIT_MIB`: límite del cuerpo JSON de Push en MiB, entero de 1 a 64. Por defecto 5. La API autentica antes de leer el cuerpo. Pull y las rutas REST mantienen 100 KiB.

La fecha de vencimiento persistida del refresh token se obtiene de su claim `exp`. Cada renovación exitosa reinicia el plazo. `20261215010000_refresh_token_hashes` transforma las sesiones existentes en hashes SHA-256 sin modificar su vencimiento. Ver [Auth y User](docs/AUTH_USER_MODULE.md).

Los JWT identifican al propietario por `userId` y omiten el DNI. Se exige firma HS256, vencimiento válido y el propósito `tokenUse: "access"` o `tokenUse: "refresh"` correspondiente.

Para compilar y ejecutar el resultado: `pnpm build` y `pnpm start`. La compilación limpia `dist` para no distribuir archivos retirados.

La base requiere las migraciones SQL existentes, incluidos sus triggers, índices de expresión y constraints. Antes de desplegar, verificar la disponibilidad de ICU y [revisar posibles nombres de especies duplicados](docs/SPECIES_MODULE.md#migración-del-índice-de-nombres). Para aplicar el historial al destino configurado se utiliza `pnpm prisma:deploy`; `prisma db push` no es un sustituto. Para crear cambios de schema en desarrollo: `pnpm prisma:migrate`.

El cliente usa un pool PostgreSQL de hasta 10 conexiones por proceso y un tiempo máximo de 5 segundos para obtener una conexión. `DATABASE_URL` debe usar el protocolo `postgres:` o `postgresql:`. Al recibir `SIGINT` o `SIGTERM`, la API cierra HTTP, espera las solicitudes activas y desconecta Prisma; el cierre tiene un límite total de 30 segundos. Docker Compose espera a que PostgreSQL esté saludable antes de iniciar el backend.

Docker utiliza el contexto del monorepo: `docker build -f apps/api/Dockerfile .` desde la raíz.

### Conexión con PostgreSQL de Compose

En `apps/api/.env`, definir `POSTGRES_USER`, `POSTGRES_PASSWORD` y `POSTGRES_DB` para inicializar PostgreSQL en un volumen nuevo. Usar esas mismas credenciales y base en `DATABASE_URL` con el host y puerto correspondientes al proceso que se conecta:

| Dónde se ejecuta la API o Prisma                           | Host y puerto del PostgreSQL de Compose |
| ---------------------------------------------------------- | --------------------------------------- |
| En el equipo, por ejemplo con `pnpm dev`                   | `localhost:5438`                        |
| En el servicio `backend` del [Compose](docker-compose.yml) | `postgres:5432`                         |

El servicio `backend` carga `.env`, por lo que `NODE_ENV=development` del ejemplo sustituye el valor `production` de la imagen. Para verificar el comportamiento de producción, configurar `NODE_ENV=production`, secretos JWT distintos de al menos 32 caracteres y `PORT=3000`. El [Dockerfile](Dockerfile) aplica las migraciones antes de iniciar la API. `./postgres` conserva la base entre arranques; para el primer despliegue del MVP comprobar que el destino esté vacío.

## Rutas montadas actualmente

| Método             | Ruta                                           | Uso                                                       |
| ------------------ | ---------------------------------------------- | --------------------------------------------------------- |
| GET                | `/`                                            | Mensaje del servidor                                      |
| GET                | `/api-docs`                                    | Swagger UI                                                |
| GET / POST         | `/api/species`                                 | Listar / crear especies                                   |
| GET / PUT / DELETE | `/api/species/:id`                             | Consultar / actualizar / eliminar una especie             |
| POST               | `/api/auth/register`                           | Crear cuenta y sesión (201)                               |
| POST               | `/api/auth/login`                              | Crear sesión independiente (200)                          |
| POST               | `/api/auth/refresh`                            | Rotar refresh y devolver nuevos tokens y usuario (200)    |
| POST               | `/api/auth/logout`                             | Eliminar el refresh indicado, idempotente (204)           |
| POST               | `/api/auth/change-password`                    | Verificar contraseña actual y cambiarla (204, Bearer)     |
| GET                | `/api/users/me`                                | Consultar únicamente mi cuenta (Bearer)                   |
| POST               | `/api/sync/pull`                               | Descargar el historial inicial o cambios incrementales    |
| POST               | `/api/sync/push`                               | Guardar los cambios locales en una transacción (204)      |
| GET / POST         | `/api/animals`                                 | Listar con filtros y paginación / registrar animal        |
| GET / PUT / DELETE | `/api/animals/:id`                             | Consultar con padres / actualizar / borrado restringido   |
| GET                | `/api/animals/:id/children`                    | Listar hijos directos paginados, de todos los estados     |
| GET / POST         | `/api/breedings`                               | Historial paginado / iniciar ciclo                        |
| GET                | `/api/breedings/upcoming`                      | Próximos partos y estimaciones vencidas                   |
| GET / PUT / DELETE | `/api/breedings/:breedingId`                   | Consultar, corregir o eliminar ciclo                      |
| POST               | `/api/breedings/:breedingId/matings`           | Añadir empadre                                            |
| PUT                | `/api/breedings/:breedingId/matings/:matingId` | Corregir empadre                                          |
| POST               | `/api/breedings/:breedingId/confirm-pregnancy` | Confirmar gestación                                       |
| POST               | `/api/breedings/:breedingId/not-pregnant`      | Confirmar ausencia de gestación                           |
| POST               | `/api/breedings/:breedingId/pregnancy-loss`    | Registrar pérdida gestacional                             |
| POST               | `/api/breedings/:breedingId/delivery`          | Registrar parto                                           |
| POST               | `/api/breedings/:breedingId/offspring`         | Crear y vincular una cría                                 |
| POST               | `/api/breedings/:breedingId/offspring/link`    | Vincular una ficha existente                              |
| DELETE             | `/api/breedings/:breedingId/offspring/:linkId` | Desvincular conservando la ficha                          |
| POST               | `/api/breedings/calculate-coi`                 | Evaluar un posible cruce                                  |
| GET                | `/api/breedings/inbreeding/:animalId`          | Estimar consanguinidad individual                         |
| GET / POST         | `/api/sanity`                                  | Historial sanitario paginado / crear intervención         |
| GET                | `/api/sanity/upcoming`                         | Agenda de animales activos, incluidas tareas vencidas     |
| GET / PUT / DELETE | `/api/sanity/:healthRecordId`                  | Consultar / corregir parcialmente / eliminar intervención |
| POST               | `/api/sanity/:healthRecordId/complete`         | Completar una intervención programada                     |
| POST               | `/api/sanity/:healthRecordId/cancel`           | Cancelar una intervención programada                      |

Todas las rutas de Species, Animal, Reproducción, Salud y Sync requieren `Authorization: Bearer <token>` y operan sobre el usuario autenticado.

[Sync](docs/SYNC_MODULE.md): para la primera descarga enviar `{ "lastPulledAt": null, "schemaVersion": 1, "migration": null }`. Tras aplicar las seis colecciones, guardar `timestamp` como `lastPulledAt` y usarlo al enviar `{ lastPulledAt, changes }` a Push. Un 204 confirma el envío completo sin cambiar la marca local. Ante `409 SYNC_CONFLICT`, repetir desde Pull. Antes de aplicar `20261217000000_simplify_sync_tracking` en una base existente, [comprobar los recibos y las versiones anteriores](docs/SYNC_MODULE.md#retirada-de-metadatos-obsoletos).

**Paginación de Animal, Salud y Reproducción:** `limit` indica cuántos elementos devolver (1–100, por defecto 50) y `offset` cuántos omitir (por defecto 0). Por ejemplo, `GET /api/animals?limit=20&offset=20` y `GET /api/sanity/upcoming?limit=20&offset=20` solicitan la segunda página de 20 elementos. `total` cuenta las coincidencias antes de paginar. Usar solo dígitos decimales y enviar cada parámetro una vez. Ver el [estándar para nuevos listados](MODULAR_ARCHITECTURE.md#paginación-compartida).

Salud representa una intervención por animal con título obligatorio y estado `SCHEDULED`, `COMPLETED` o `CANCELLED`. Completar/cancelar son acciones explícitas; las fechas de negocio usan `YYYY-MM-DD`. El historial incluye todos los estados por defecto; la agenda incluye solo programadas de animales activos, desde todas las vencidas hasta hoy UTC + 30 días si no se indica un rango. Ambos listados usan `{ records, total }`, límite 50 por defecto y máximo 100.

Animal: código manual obligatorio, crotal opcional, ambos normalizados a mayúsculas y únicos por cuenta. Nacimiento y baja usan `YYYY-MM-DD`; `isFounder` se calcula a partir de los padres. Venta/fallecimiento conservan genealogía e historial. El borrado es físico y solo se permite sin referencias. El listado muestra activos por defecto (`status=ALL` incluye todos), acepta `speciesId`, `sex`, `search`, `limit` (50 por defecto, máximo 100) y `offset`. Ver [contrato y migración de Animal](docs/ANIMAL_MODULE.md).

User y Auth comparten la entidad y el puerto de usuarios del core. El DNI es fijo (8 dígitos). No se habilitan listado de usuarios, consulta por ID, edición genérica ni eliminación de cuenta. Registro y login reciben `{ dni, password }`; refresh y logout reciben `{ refreshToken }`. Registro/login/refresh devuelven `{ accessToken, refreshToken, user }`, con usuario `{ id, dni, createdAt, updatedAt }` y fechas ISO. Nunca se devuelve el hash.

Se permiten varias sesiones por usuario. Cada refresh incluye un `jti` único; al renovarlo, el anterior se consume una sola vez y el plazo configurado empieza de nuevo. Logout afecta al refresh enviado. Cambiar contraseña recibe `{ currentPassword, newPassword }`, requiere Bearer e invalida todos los refresh tokens de la cuenta; debe iniciarse sesión de nuevo. Los access tokens emitidos siguen vigentes hasta vencer.

Las contraseñas nuevas requieren al menos 8 caracteres, mayúscula, minúscula, número y carácter especial. El máximo de 72 bytes UTF-8 se aplica tanto al crear una contraseña como al verificarla, sin truncar ni normalizar. Si el login o el cambio de contraseña reciben una credencial actual que supera ese límite, el verificador la rechaza como credencial inválida antes de llamar a bcrypt.

La creación de cuenta y sesión usa una escritura anidada atómica. Login, rotación y cambio de contraseña usan transacciones con bloqueo de la fila del usuario y comparación del hash previamente verificado, sin mutar clientes compartidos. El trabajo de bcrypt se realiza antes de abrir la transacción.

Auth, creación y edición ignoran las propiedades JSON desconocidas. Por ejemplo, `PUT /api/species/:id` con `{ "name": "Alpaca", "extra": true }` actualiza el nombre; `{ "extra": true }` devuelve `400 VALIDATION_ERROR` porque no contiene campos editables. Los filtros, la paginación, las transiciones de Salud y Reproducción, la vinculación y la evaluación de cruces rechazan campos adicionales.

Swagger UI en `/api-docs` publica las operaciones activas bajo `/api` de [createRoutes](src/presentation/routes/index.ts). Ver [cobertura y registro OpenAPI](OPENAPI_ARCHITECTURE.md).

## Verificación

Desde la raíz, ejecutar `pnpm test:shared`. Después, desde `apps/api`:

```sh
pnpm exec jest tests/unit/presentation/specie-errors.test.ts --runInBand
pnpm exec tsc --noEmit
pnpm exec jest --runInBand
pnpm build
pnpm lint
```

[Species](docs/SPECIES_MODULE.md): configurar `SPECIES_TEST_DATABASE_URL` con una base aislada y ejecutar `pnpm exec jest tests/integration/specie-persistence.test.ts --runInBand`. Comprueba la unicidad por cuenta sin distinguir mayúsculas, las ediciones concurrentes y el borrado frente a altas de animales. La suite HTTP unitaria usa un repositorio simulado.

[Sync](docs/SYNC_MODULE.md#verificación): configurar `SYNC_TEST_DATABASE_URL` con PostgreSQL aislado y ejecutar `pnpm exec jest --runInBand sync-contract sync-tracking sync-pull sync-push sync-livestock sync-health sync-breeding sync-http`. Comprueba el contrato v1, el seguimiento de cambios, la validación transaccional y el flujo HTTP de las seis colecciones. La [reconciliación con WatermelonDB](docs/SYNC_MODULE.md#pruebas-pendientes-del-refactor-móvil) se verificará en el refactor móvil.

User/Auth: `pnpm exec jest tests/unit/presentation/auth-account.test.ts tests/unit/infrastructure/auth-persistence.test.ts tests/unit/validation/schemas.test.ts --runInBand`. Para verificar atomicidad y concurrencia con PostgreSQL real, configurar `AUTH_TEST_DATABASE_URL` con una base aislada y ejecutar `pnpm exec jest tests/integration/auth-persistence.test.ts --runInBand`. Esta suite aplica las migraciones en un schema único y lo elimina al terminar; se omite si falta la variable. No utiliza `DATABASE_URL` como alternativa.

Animal: `pnpm exec jest tests/unit/validation/animal-entity.test.ts tests/unit/presentation/animal.test.ts tests/unit/infrastructure/animal-persistence.test.ts --runInBand`. La suite `tests/integration/animal-persistence.test.ts` requiere `ANIMAL_TEST_DATABASE_URL` aislada, aplica todo el historial SQL en un schema único y lo elimina al terminar. Comprueba migración de filas antiguas, restricciones, rollback y concurrencia. Si se omite, no acredita esas garantías con PostgreSQL real.

Salud: `pnpm exec jest tests/unit/presentation/health.test.ts --runInBand` verifica HTTP, composición y OpenAPI con repositorio en memoria. Las suites `tests/integration/health-schema.test.ts` y `tests/integration/health-persistence.test.ts` requieren `HEALTH_TEST_DATABASE_URL` aislada. Ver [todos los comandos y resultados](docs/HEALTH_MODULE.md#verificación).

Reproducción: `pnpm exec jest tests/unit/presentation/breeding.test.ts --runInBand` verifica el contrato HTTP con repositorios en memoria. `pnpm exec jest tests/integration/breeding-schema.test.ts tests/integration/breeding-persistence.test.ts --runInBand` requiere `BREEDING_TEST_DATABASE_URL` aislada. Ver [cobertura y verificación](docs/BREEDING_MODULE.md#verificación).

## Limitación de solicitudes

La limitación de solicitudes se activa únicamente con `NODE_ENV=production`: límite general de 100 solicitudes por IP cada 15 minutos y límite de autenticación de 5 compartido entre registro, login y cambio de contraseña. En desarrollo y pruebas se omite. Los contadores son locales a cada proceso.

## Logging

`buildInfrastructure` crea el logger Winston mediante `createLogger` y lo inyecta mediante el contrato `ILogger` en los middlewares. El contexto de solicitud se establece antes de los parsers y devuelve `X-Request-ID`; se admite un identificador de 1–128 caracteres alfanuméricos, punto, guion o guion bajo, o se genera un UUID.

`LOG_LEVEL` permite `error`, `warn`, `info`, `http`, `verbose`, `debug` o `silly` (por defecto: debug en desarrollo, error en pruebas e info en producción). Consola legible en desarrollo y JSON en otros entornos.

Archivos activos por defecto en producción; `LOG_FILE_ENABLED=true/false` lo sobrescribe. `LOG_FILE_PATH` vale `./logs`, `LOG_FILE_MAX_SIZE` vale `20m` y `LOG_FILE_MAX_FILES` vale `14d` (días; un número sin sufijo indica cantidad de archivos). Aplicación y errores usan esa misma retención. Los metadatos se redactan por clave antes de llegar a los destinos; esto no detecta secretos en texto libre. Las excepciones anidadas omiten mensaje técnico y stack.

`LOG_FILE_MAX_SIZE` requiere unidad `k`, `m` o `g`; no acepta números sin unidad.

## Referencias

- [Arquitectura y guía del refactor](MODULAR_ARCHITECTURE.md): referencia única para el flujo nuevo.
- [Instrucciones para agentes](AGENTS.md): reglas de trabajo y alcance.
- [OpenAPI](OPENAPI_ARCHITECTURE.md): mecanismo de registro y límites.
