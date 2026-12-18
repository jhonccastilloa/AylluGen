# Arquitectura de la API

La API de [Ayllu](../../../docs/ARCHITECTURE.md) es un monolito modular con arquitectura hexagonal. Los siete módulos comparten el servidor Express y PostgreSQL. El core define las reglas y los puertos que necesita; la API implementa esos puertos y adapta las solicitudes HTTP.

## Responsabilidades y dependencias

| Ubicación                                         | Responsabilidad                                                  |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `packages/core/src/<módulo>/domain`               | Entidades, reglas, errores y puertos de dominio.                 |
| `packages/core/src/<módulo>/application`          | Casos de uso, resultados y coordinación de operaciones atómicas. |
| `apps/api/src/modules/<módulo>/presentation/http` | Router, controlador, esquemas Zod y conversión a DTOs públicos.  |
| `apps/api/src/modules/<módulo>/infrastructure`    | Adaptadores de persistencia y seguridad.                         |
| `apps/api/src/infrastructure`                     | Unidades de trabajo, cliente Prisma, logging y OpenAPI.          |
| `apps/api/src/composition`                        | Construcción e inyección de dependencias.                        |

El core no importa aplicaciones, Express ni Prisma. La API consume las [entradas públicas de los paquetes](../../../packages/README.md#entradas-públicas). Dentro del core se usan rutas relativas a archivos concretos.

## Arranque y composición

[El punto de entrada](../src/index.ts) ensambla las dependencias una vez, en este orden:

1. [buildInfrastructure](../src/composition/infrastructure.ts) construye repositorios, lectores, unidades de trabajo y servicios técnicos.
2. [buildContainer](../src/composition/container.ts) inyecta los puertos por constructor en los casos de uso y agrupa las operaciones de cada controlador en `I<Modulo>UseCases`.
3. [App](../src/server.ts) configura Express, monta los [routers](../src/presentation/routes/index.ts) y registra el manejo global de errores.

## Flujo de una solicitud

```text
Router → controlador → caso de uso → puerto → adaptador
```

En rutas protegidas, el middleware verifica el token de acceso y el router obtiene `userId` de la identidad autenticada. Cada operación limita sus consultas y escrituras a esa cuenta. El cuerpo de la solicitud nunca decide el propietario.

El controlador valida entradas `unknown`, ejecuta el caso de uso y devuelve un `HttpResult`. El router adapta el resultado a Express. Los handlers deben esperar o devolver sus promesas para que Express 5 propague los fallos al middleware de errores.

### Contratos y mapeo de respuestas HTTP

- En Auth y las altas y ediciones REST, usar `z.object()` y pasar solo el resultado de `parse()`. En una edición parcial debe quedar al menos un campo editable tras descartar los desconocidos.
- Usar `z.strictObject()` para filtros, paginación y acciones como completar una intervención o vincular una cría. Sync aplica su [contrato de datos](../../../docs/sync/SYNC.md#contrato-de-datos-v1).
- El core devuelve entidades o resultados de aplicación. El mapper selecciona los campos públicos del DTO de forma explícita para evitar exponer datos privados.

### Paginación compartida

Los listados paginados aceptan `limit` de 1 a 100 (por defecto 50) y `offset` de 0 a `Number.MAX_SAFE_INTEGER` (por defecto 0). Cada parámetro admite una sola cadena de dígitos decimales.

- **HTTP:** reutilizar [paginationSchema](../src/presentation/http/paginationSchema.ts) y añadir los filtros del módulo con `.extend()`.
- **Core:** aplicar [withPaginationDefaults e isValidPagination](../../../packages/core/src/shared/pagination/Pagination.ts) antes de consultar el repositorio, incluso cuando se invoca sin HTTP.
- **Persistencia:** usar la misma cuenta y filtros para la página y el conteo. Ordenar con un desempate único. `total` cuenta todas las coincidencias antes de paginar, incluso si la página está vacía.

### OpenAPI y Swagger

El [registro central](../src/infrastructure/openapi/index.ts) genera la especificación con `@asteasolutions/zod-to-openapi`. [Swagger UI](http://localhost:3000/api-docs) la publica en `/api-docs`. Los routers de Express determinan qué operaciones están disponibles y cuáles requieren autenticación.

Al actualizar Zod o el generador, comparar `openApiSpec` antes y después con la misma configuración. Comparar los documentos JSON ignorando el orden de las claves de los objetos. Revisar cualquier diferencia en campos obligatorios, valores nulos, seguridad y respuestas, incluidas las seis colecciones de Sync.

Al añadir, modificar o retirar una ruta:

1. Importar `z` de [@presentation/http/zod](../src/presentation/http/zod.ts) para inicializar la extensión antes de crear los esquemas. Reutilizar los esquemas del controlador, incluido `request.query` para filtros y paginación.
2. Actualizar el [registro del módulo](../src/infrastructure/openapi/features) junto con el router. Comprobar método, ruta completa, seguridad Bearer, cuerpo y respuestas. Si cambia el conjunto de módulos, actualizar también el registro central.
3. Actualizar el [inventario de operaciones](../tests/unit/validation/openapi.test.ts) y, cuando corresponda, las [pruebas de paginación](../tests/unit/validation/pagination.test.ts). Validar las respuestas HTTP con esquemas estrictos.

## Criterio de repositorios y transacciones

Para una consulta, inyectar el repositorio o lector que necesita el caso de uso. Los listados pueden proyectar datos relacionados en una sola lectura. Por ejemplo, el historial sanitario incluye un resumen del animal sin hacer una búsqueda por intervención.

Cuando una escritura depende de varias lecturas o afecta a varios módulos, coordinarlas mediante una unidad de trabajo:

1. El core define los puertos y las operaciones que deben confirmarse juntas.
2. La infraestructura abre la transacción y adquiere el [bloqueo de la cuenta](DATABASE.md#escrituras-por-cuenta) antes de leer los datos ganaderos.
3. La unidad de trabajo construye adaptadores locales con el mismo cliente transaccional. Los repositorios compartidos conservan su cliente original.
4. El caso de uso valida y escribe mediante esos puertos. Si falla una operación o una restricción diferida, se revierte el conjunto.

Por ejemplo, al registrar una cría desde un parto, Reproducción reutiliza el contexto de Animal para validar la ficha y guardar el vínculo en la misma transacción. Auth encapsula sus [operaciones atómicas de cuenta y sesión](DATABASE.md#cuentas-y-sesiones) en `IAuthRepository`.

REST y Sync comparten las reglas del core. REST recibe acciones individuales; Push recibe registros finales. Los [planificadores de Push](../../../packages/core/src/sync/application/services) reconstruyen el estado conjunto y ordenan las escrituras antes de confirmar [todo el envío](DATABASE.md#una-transacción-por-envío).

## Errores

Los errores de negocio extienden `DomainError` con un código del módulo, una categoría y un mensaje público. El [mapper HTTP](../src/presentation/errors/mapHttpError.ts) traduce `validation` a 400, `unauthenticated` a 401, `not_found` a 404 y `conflict` a 409.

El mismo mapper gestiona los errores conocidos de Zod, JWT, el parser y Prisma. Los fallos inesperados devuelven un 500 genérico. Nunca exponer consultas, mensajes internos ni metadatos de la base de datos.

## Cómo extender la API

1. Acordar el alcance, la propiedad de los datos y las [reglas de negocio](../../../README.md#reglas-de-negocio). Identificar qué cambios pueden acumularse sin conexión.
2. Definir la operación en el core. Usar `create()` para validar entidades nuevas y reservar `restore()` para reconstruir datos persistidos. Compartir constantes y reglas entre los flujos que las usan.
3. Declarar entradas y retornos explícitos. Usar el prefijo `I` para interfaces e `import type` para tipos. Reservar `application/results` para resultados compartidos.
4. Implementar los adaptadores, conectarlos en composición y registrar la ruta junto con su [contrato OpenAPI](#openapi-y-swagger). Si cambia la persistencia, revisar el [estándar de identidad y fechas](DATABASE.md#identidad-y-fechas-de-registros-sincronizables).
5. Añadir [pruebas de comportamiento](TESTING.md), incluido PostgreSQL real cuando intervengan restricciones, aislamiento o concurrencia.

[Ejecución](../README.md) · [Base de datos](DATABASE.md) · [Pruebas](TESTING.md)
