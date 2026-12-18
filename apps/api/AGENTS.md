# Backend — instrucciones para agentes

## Alcance

- Consultar el [MVP](../../docs/MVP.md) y las [reglas del módulo](../../README.md#reglas-de-negocio). Acordar los cambios de negocio o arquitectura antes de implementarlos.
- Limitar los cambios al backend y los paquetes compartidos. Mantener los nombres y el estilo existentes. Retirar archivos y declaraciones que pierdan su último consumidor.

## Arquitectura y convenciones

- Seguir la [arquitectura hexagonal](docs/ARCHITECTURE.md). El dominio, los casos de uso y los puertos pertenecen a `packages/core`, sin dependencias de aplicaciones, Express ni Prisma.
- Implementar adaptadores en `src/modules`. Inyectar dependencias por constructor y ensamblarlas en `src/composition`, sin decoradores ni Inversify.
- Usar [entradas públicas](../../packages/README.md#entradas-públicas), `import type` para tipos y el prefijo `I` para interfaces. No importar `dist` directamente.
- Compartir las reglas entre REST y [Sync](../../docs/sync/SYNC.md). Comprobar también los cambios acumulados sin conexión cuando se modifique una regla.

## HTTP y seguridad

- El router adapta Express. El controlador valida entradas `unknown` con Zod y devuelve `HttpResult` con DTOs explícitos. Seguir los [criterios de validación](docs/ARCHITECTURE.md#contratos-y-mapeo-de-respuestas-http).
- Importar `z` de `@presentation/http/zod`. Reutilizar la [paginación compartida](docs/ARCHITECTURE.md#paginación-compartida) y actualizar [OpenAPI y sus pruebas](docs/ARCHITECTURE.md#openapi-y-swagger) al modificar rutas.
- Obtener `userId` de `authMiddleware`, nunca del cuerpo. Aplicar el propietario en cada operación. Usar `ITokenService` en los casos de uso y la instancia compartida de `JwtTokenService` para validar el acceso.
- Extender `DomainError` con código, categoría y mensaje público. Delegar la traducción HTTP al mapper común. Inyectar `ILogger` y evitar registrar credenciales o datos privados.

## Persistencia

- Usar `src/infrastructure/database/prisma/client`. En escrituras ganaderas, adquirir el [bloqueo de la cuenta](docs/DATABASE.md#escrituras-por-cuenta) antes de leer. Construir adaptadores locales con el mismo cliente transaccional, sin anidar transacciones ni mutar repositorios compartidos.
- Preservar el [estándar de identidad y fechas](docs/DATABASE.md#identidad-y-fechas-de-registros-sincronizables), las restricciones de borrado, los triggers y las migraciones SQL. `prisma db push` no sustituye el historial.
- Confirmar el destino y obtener autorización antes de modificar o eliminar datos de desarrollo.

## Verificación

- Seguir la [preparación del entorno](README.md#preparación-y-ejecución). Desde la raíz, `pnpm test:shared` compila y prueba los paquetes antes de usar `pnpm exec` en la API.
- Desde `apps/api`, según el cambio: `pnpm build`, `pnpm exec tsc -p tsconfig.test.json`, `pnpm lint` y `pnpm exec jest --runInBand`. Aplicar Prettier a los archivos modificados.
- Para [integración con PostgreSQL](docs/TESTING.md#integración-con-postgresql), usar una base aislada. Informar de las suites omitidas. Una prueba focalizada no sustituye la verificación completa.
