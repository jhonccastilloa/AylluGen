# OpenAPI: implementación y cobertura actual

Swagger publica las operaciones de negocio montadas bajo `/api`. La referencia ejecutable es [createRoutes](src/presentation/routes/index.ts); el [README](README.md) resume los métodos y rutas.

## Generación

[El registro central](src/infrastructure/openapi/index.ts) utiliza OpenAPIRegistry y OpenApiGeneratorV3 de `@asteasolutions/zod-to-openapi`. Las definiciones de negocio son Zod; los paths se registran explícitamente.

El índice importa los registros de `src/infrastructure/openapi/features`: `auth.openapi.ts`, `users.openapi.ts`, `animals.openapi.ts`, `breedings.openapi.ts`, `health.openapi.ts`, `species.openapi.ts` y `sync.openapi.ts`.

Los esquemas HTTP importan `z` de [@presentation/http/zod](src/presentation/http/zod.ts). Este módulo instala la extensión antes de crear esquemas, incluso si los controladores se cargan antes que Swagger. Jest usa la misma inicialización que el servidor.

El servidor importa directamente la especificación de `src/infrastructure/openapi/index.ts` y monta Swagger UI en **/api-docs**; no monta las rutas alternativas de JSON/swagger descritas en las guías anteriores.

## Cobertura y límites

La especificación incluye 44 operaciones: Auth (5), cuenta (1), Species (5), Animal (6), Salud (8), Reproducción (17) y Sync (2). [La prueba del contrato publicado](tests/unit/validation/openapi.test.ts) comprueba el inventario de métodos y rutas, la política de campos adicionales y la seguridad y respuestas de Species, Reproducción y Sync.

[Sync](docs/SYNC_MODULE.md) publica `POST /api/sync/pull` y `POST /api/sync/push` con Bearer y cuerpo JSON estricto. En Pull v1, `migration` es obligatorio y solo admite `null`. `SyncPullResponse` incluye las seis colecciones y la versión `timestamp`. `SyncPushRequest` requiere `lastPulledAt` positivo y `changes`, donde se pueden omitir colecciones completas. Push devuelve 204 sin cuerpo o `SyncPushError` con el código, mensaje y, cuando corresponde, tabla e ID o detalles de validación.

Marcar los cuerpos obligatorios y reutilizar el esquema del controlador. Auth, creación y edición usan `z.object()` para descartar propiedades desconocidas; en PUT debe quedar al menos una propiedad editable. Las transiciones de Salud y Reproducción, la vinculación de crías y la evaluación del cruce usan `z.strictObject()` y publican `additionalProperties: false`. Los esquemas de respuesta también son estrictos.

[Reproducción](docs/BREEDING_MODULE.md#contrato-http) registra `BreedingCycle`, `BreedingPage`, `BreedingOffspringResult` y `PedigreeAssessment` en `components.schemas`. El historial y la agenda de partos reutilizan los filtros y paginación del controlador.

Species requiere Bearer en todas sus operaciones. `GET /api/species` devuelve un array de `{ id, name, description }`; POST devuelve 201, detalle y PUT devuelven 200 y DELETE devuelve 204 sin cuerpo. La actualización parcial admite `description: null`. El borrado devuelve 409 si hay animales asociados.

Salud registra sus ocho operaciones activas en `/api/sanity`, incluidas agenda, completar y cancelar. Reutiliza `modules/health/presentation/http/healthSchema.ts` para entradas y respuestas; `tests/unit/presentation/health.test.ts` verifica la generación, seguridad Bearer, paginación y fechas de calendario junto al flujo HTTP compuesto.

## Añadir o modificar una API

1. Definir o reutilizar el esquema Zod del módulo; distinguir entradas de respuestas y fechas de calendario de marcas de tiempo ISO.
2. Confirmar método, prefijo montado, ownership JWT y códigos HTTP del controller.
3. Registrar path y esquemas de respuesta en el archivo OpenAPI del feature, incluyendo seguridad Bearer cuando corresponda.
   En listados paginados, pasar a `request.query` el mismo `paginationSchema` o su extensión que usa el controlador. Verificar `type: integer`, mínimos, máximos y valores predeterminados en `tests/unit/validation/pagination.test.ts`. Ver [paginación compartida](MODULAR_ARCHITECTURE.md#paginación-compartida).
4. Activar o retirar el registro del índice central junto con el router en `createRoutes`. Registrar un path no crea el endpoint ni aplica autorización.
5. Actualizar el inventario esperado en `tests/unit/validation/openapi.test.ts` y comprobar las respuestas con pruebas HTTP. Ejecutar build y lint.
6. Actualizar Markdown de integración cuando cambie el contrato.

No copiar ejemplos de productos hipotéticos como si fueran módulos existentes ni derivar tablas SQL desde los nombres enviados por clientes.

[Arquitectura y guía del refactor](MODULAR_ARCHITECTURE.md).
