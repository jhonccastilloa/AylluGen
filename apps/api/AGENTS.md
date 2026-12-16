# Backend — instrucciones para agentes

## Estado y alcance

El backend del monorepo pnpm usa arquitectura hexagonal. Consultar
[la arquitectura](MODULAR_ARCHITECTURE.md) y [ejecución y estado](README.md).

- Core de Species: `packages/core/src/species` desde la raíz del monorepo.
- Adaptadores de la API: `apps/api/src/modules/specie` (singular).
- HTTP del módulo en `presentation/http`; repositorio Prisma en `infrastructure/persistence`. El contrato común `HttpResult` está en `src/presentation/http`.
- Composición explícita: `src/composition/infrastructure.ts` y `container.ts`.
- El agregador monta Species, Animal, Salud (`/sanity`), Reproducción (`/breedings`), Auth y `/users/me`. User/Auth comparten entidad y puerto de usuarios del core. DNI fijo, sesiones múltiples, cambio de contraseña con invalidación de todos los refresh; no montar edición genérica ni borrado de cuentas.
- Animal usa `packages/core/src/animal` y `modules/animal/{infrastructure/persistence,presentation/http}`. Consultar [sus reglas](docs/ANIMAL_MODULE.md).
- [Salud](docs/HEALTH_MODULE.md) usa `IHealthUnitOfWork` para mutaciones. `withOwnerTransaction` entrega `animals: IAnimalReader` y `health: IHealthRepository`, locales a la misma transacción. Las consultas reciben `healthRepository` y `animalReader`. No introducir coordinación transaccional en el repositorio sanitario. `20261114000000_health_lifecycle` reinicia Salud con `DELETE`, conserva tombstones y añade checks/cronología bidireccional. Las suites de esquema y persistencia requieren `HEALTH_TEST_DATABASE_URL` aislada.
- [Reproducción](docs/BREEDING_MODULE.md) expone 17 operaciones HTTP. `20261214000000_breeding_cycles` reinicia `breedings` conservando tombstones y reemplaza `offspringId` por `BreedingOffspring`. Las suites de esquema y persistencia requieren `BREEDING_TEST_DATABASE_URL` aislada. Usar `repositories.breeding`, `breedingUnitOfWork` y `pedigreeReader` de la composición. `BreedingPrismaUnitOfWork` entrega `breeding` y `animal` en una sola transacción, sin anidar unidades de trabajo. `IPedigreeReader` pertenece a Animal.
- Respetar el [alcance acordado](docs/MVP.md). Retirar declaraciones y archivos que pierdan su último consumidor. No añadir módulos pendientes de decisión ni modificar mobile como efecto secundario.

## Reglas del flujo nuevo

- Dominio, casos de uso y puertos pertenecen al core. El core no importa apps, Express, Prisma ni Inversify.
- Inyectar dependencias por constructor y construirlas en la composición. No añadir decoradores ni bindings Inversify al flujo nuevo.
- JWT se implementa en `JwtTokenService`; recibe configuración por constructor. `modules/auth/infrastructure/security/tokenService.ts` exporta una instancia configurada compartida por `buildInfrastructure` y `authMiddleware`. Los routers importan el middleware directamente; los casos de uso reciben `ITokenService` por constructor. El helper `shared/utils/jwt.ts` fue retirado.
- El router adapta Express; el controlador valida entradas `unknown` con Zod, llama casos de uso y devuelve `HttpResult` con DTOs explícitos.
- Usar `z.object()` en Auth, creación y edición. Pasar solo el resultado de `parse()` al caso de uso y exigir al menos un campo editable en PUT tras descartar los desconocidos. Usar `z.strictObject()` para filtros, paginación, transiciones de Salud y Reproducción, vincular crías, evaluar cruces y contratos de respuesta en pruebas. Publicar en [OpenAPI](OPENAPI_ARCHITECTURE.md) solo operaciones activas de `/api`, reutilizando los esquemas del controlador. Al cambiar rutas, actualizar `tests/unit/validation/openapi.test.ts`.
- Para listados paginados seguir el [estándar de paginación compartida](MODULAR_ARCHITECTURE.md#paginación-compartida). Reutilizar `IPagination`, `withPaginationDefaults` e `isValidPagination` en el core y `src/presentation/http/paginationSchema.ts` en HTTP y OpenAPI. Añadir filtros con `.extend()`, sin duplicar límites ni coerciones. Verificar la ruta en `tests/unit/validation/pagination.test.ts`.
- Obtener `userId` de la autenticación y pasarlo por operación; no tomarlo del body ni guardar un propietario mutable en el repositorio.
- Importar entradas públicas de los paquetes; usar `import type` para tipos. No importar `dist` directamente. En esquemas HTTP importar `z` de `@presentation/http/zod` para que OpenAPI esté inicializado antes de crear los esquemas.
- Los errores de negocio extienden `DomainError` (`@ayllugen/core/errors/domain`), con `code`, `kind` y mensaje público. No contienen estados HTTP.
- Species usa exclusivamente `SpecieError` y códigos `SPECIE_*`. El mapper HTTP común traduce categorías a estados; los errores inesperados producen un 500 genérico.
- La autenticación HTTP usa `UnauthenticatedError` y validación Bearer/JWT.
- Logging: inyectar `ILogger` desde composición; Winston se construye en `infrastructure/logging/createLogger.ts`. El contexto HTTP se inicializa antes de los parsers.
- Mantener nombres y formato del código circundante. No renombrar rutas o tablas para uniformar estilo.

## Verificación

Desde la raíz:

```sh
pnpm install --frozen-lockfile
pnpm test:shared
```

Desde `apps/api`:

```sh
pnpm dev
pnpm build
pnpm exec tsc --noEmit
pnpm exec jest tests/unit/presentation/specie-errors.test.ts --runInBand
pnpm exec jest --runInBand
pnpm lint
```

Elegir verificaciones según el cambio. Los comandos directos `pnpm exec` requieren compilar antes los paquetes compartidos. Una suite focalizada no sustituye al build y a las pruebas generales.

## Persistencia

- Usar el cliente Prisma de `src/infrastructure/database/prisma/client` e implementar los puertos del core.
- Preservar ownership, migraciones SQL, constraints y triggers existentes. `prisma db push` no sustituye el historial SQL.
- Aplicar el [estándar de identidad y fechas](MODULAR_ARCHITECTURE.md#identidad-y-fechas-de-registros-sincronizables) a todo registro sincronizable de forma independiente: UUID propio, `clientCreatedAt`, `clientUpdatedAt`, `createdAt` y `updatedAt`.
- No copiar clientes transaccionales mutables de repositorios singleton antiguos.
- `SpeciePrismaUnitOfWork`, `AnimalPrismaUnitOfWork`, `HealthPrismaUnitOfWork` y `BreedingPrismaUnitOfWork` comparten `withPrismaOwnerTransaction` en `infrastructure/database/ownerTransaction.ts`. El helper adquiere el bloqueo de `sync_clocks` antes de leer y aborta si falta la fila. Construir adaptadores locales con el mismo cliente transaccional. Salud usa `AnimalPrismaRepository` por `IAnimalReader` y proyecta el animal en los listados sin búsquedas por elemento. Ver el [criterio y referencias](MODULAR_ARCHITECTURE.md#criterio-de-repositorios-y-transacciones).
- [Species](docs/SPECIES_MODULE.md) recibe `ISpecieUnitOfWork` en las mutaciones e `ISpecieRepository` en consultas. Mantener `species_name_key` en la búsqueda y en el índice SQL único por cuenta. Las pruebas PostgreSQL requieren `SPECIES_TEST_DATABASE_URL` aislada.
- Auth expone operaciones atómicas específicas mediante `IAuthRepository`; su adaptador usa escrituras anidadas y transacciones con bloqueo del usuario y verificación del hash. Las pruebas PostgreSQL de Auth requieren `AUTH_TEST_DATABASE_URL` aislada.
- Animal valida y escribe con `IAnimalUnitOfWork.withOwnerTransaction`. `animal/application/ports/AnimalUnitOfWork.ts` define `IAnimalTransaction` con `animals: IAnimalRepository`, `species: ISpecieReader`, `health: IHealthHistoryReader` y `breeding: IBreedingHistoryReader`. `AnimalValidator` usa `species.exists`, `health.hasDateConflict`, `breeding.findBirth` y `breeding.hasDateConflict`; el repositorio conserva `hasReferences` y genealogía. Las pruebas PostgreSQL requieren `ANIMAL_TEST_DATABASE_URL` aislada. El borrado físico está restringido por hijos y referencias entrantes, incluidos los registros históricos; no reintroducir cascadas ni desvinculación automática.
- Las pruebas de integración requieren una base aislada. Una suite con pruebas omitidas no acredita integración.
- El mapper HTTP traduce globalmente P2002/P2003 a 409 y P2025 a 404 con mensajes genéricos.
