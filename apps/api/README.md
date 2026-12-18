# Ayllu — API

Servidor Node.js y TypeScript con Express, Prisma y PostgreSQL. Ver [alcance del MVP](../../docs/MVP.md), [arquitectura de Ayllu](../../docs/ARCHITECTURE.md) y [reglas de negocio](../../README.md#reglas-de-negocio).

| Guía                                              | Contenido                                                 |
| ------------------------------------------------- | --------------------------------------------------------- |
| [Arquitectura de la API](docs/ARCHITECTURE.md)    | Composición, módulos, convenciones, paginación y errores. |
| [Base de datos](docs/DATABASE.md)                 | Migraciones, integridad, transacciones y seguimiento.     |
| [OpenAPI](docs/ARCHITECTURE.md#openapi-y-swagger) | Registro y cobertura de las rutas publicadas.             |
| [Pruebas](docs/TESTING.md)                        | Compilación, Jest, integración y verificación de Docker.  |
| [Sync](../../docs/sync/SYNC.md)                   | Contrato v1, reintentos y ejemplos de intercambio.        |

## Preparación y ejecución

Usar Node.js 22 y pnpm. Para desarrollo local, crear `apps/api/.env` a partir de [`.env.example`](.env.example) y configurar una base PostgreSQL 16 vacía. Antes de aplicar migraciones a una base existente, [revisar los cambios destructivos y requisitos de ICU](docs/DATABASE.md#preparación-y-migraciones).

La API y la CLI de Prisma usan `process.loadEnvFile()` de Node.js para cargar `.env` desde el directorio de ejecución (`apps/api`). Las variables ya definidas en el proceso tienen prioridad. El archivo es opcional si el entorno proporciona las variables necesarias.

Desde la raíz del monorepo:

```sh
pnpm install --frozen-lockfile
pnpm build:shared
cd apps/api
pnpm prisma:generate
pnpm prisma:deploy
pnpm dev
```

`pnpm dev` compila Core y Shared al arrancar. Node.js reinicia la API con `--watch` cuando cambia un módulo cargado. Si editas los [paquetes compartidos](../../packages/README.md), ejecuta también `pnpm watch:shared` desde la raíz en otra terminal para recompilarlos al guardar.

Configurar en el entorno o en `.env` privado:

- `DATABASE_URL`: conexión PostgreSQL.
- `JWT_SECRET`: al menos 32 caracteres.
- `PORT`: opcional, por defecto `3000`.
- `NODE_ENV`: `development`, `production` o `test`.
- `REFRESH_TOKEN_SECRET`: mínimo 32 caracteres. En producción es obligatorio y debe ser distinto de `JWT_SECRET`. En desarrollo y pruebas, si se omite se utiliza `JWT_SECRET`.
- `JWT_EXPIRES_IN` y `REFRESH_TOKEN_EXPIRES_IN`: por defecto `15m` y `30d`. Usar enteros positivos con unidad `s`, `m`, `h`, `d` o `w`. Los valores explícitos del entorno prevalecen sobre los predeterminados.
- `SYNC_PUSH_LIMIT_MIB`: límite del cuerpo JSON de Push en MiB, entero de 1 a 64. Por defecto 5. La API autentica antes de leer el cuerpo. Pull y las rutas REST mantienen 100 KiB.

Con el servidor iniciado, abrir [Swagger UI](http://localhost:3000/api-docs) para consultar los métodos y esquemas bajo `/api`. La ruta `/` devuelve el mensaje del servidor.

Para compilar y ejecutar el resultado: `pnpm build` y `pnpm start`. La compilación limpia `dist` para no distribuir archivos retirados.

El cliente usa un pool PostgreSQL de hasta 10 conexiones por proceso y un tiempo máximo de 5 segundos para obtener una conexión. `DATABASE_URL` debe usar el protocolo `postgres:` o `postgresql:`. Al recibir `SIGINT` o `SIGTERM`, la API cierra HTTP, espera las solicitudes activas y desconecta Prisma; el cierre tiene un límite total de 30 segundos. Docker Compose espera a que PostgreSQL esté saludable antes de iniciar el backend.

Docker utiliza el contexto del monorepo: `docker build -f apps/api/Dockerfile .` desde la raíz.

### Conexión con PostgreSQL de Compose

En `apps/api/.env`, definir `POSTGRES_USER`, `POSTGRES_PASSWORD` y `POSTGRES_DB` para inicializar PostgreSQL en un volumen nuevo. Usar esas mismas credenciales y base en `DATABASE_URL` con el host y puerto correspondientes al proceso que se conecta:

| Dónde se ejecuta la API o Prisma                           | Host y puerto del PostgreSQL de Compose |
| ---------------------------------------------------------- | --------------------------------------- |
| En el equipo, por ejemplo con `pnpm dev`                   | `localhost:5438`                        |
| En el servicio `backend` del [Compose](docker-compose.yml) | `postgres:5432`                         |

El servicio `backend` carga `.env`, por lo que `NODE_ENV=development` del ejemplo sustituye el valor `production` de la imagen. Para verificar el comportamiento de producción, configurar `NODE_ENV=production`, secretos JWT distintos de al menos 32 caracteres y `PORT=3000`. El [Dockerfile](Dockerfile) aplica las migraciones antes de iniciar la API. `./postgres` conserva la base entre arranques; para el primer despliegue del MVP comprobar que el destino esté vacío.

## Limitación de solicitudes

La limitación de solicitudes se activa únicamente con `NODE_ENV=production`: límite general de 100 solicitudes por IP cada 15 minutos y límite de autenticación de 5 compartido entre registro, login y cambio de contraseña. En desarrollo y pruebas se omite. Los contadores son locales a cada proceso.

## Logging

`buildInfrastructure` crea el logger Winston mediante `createLogger` y lo inyecta mediante el contrato `ILogger` en los middlewares. El contexto de solicitud se establece antes de los parsers y devuelve `X-Request-ID`; se admite un identificador de 1–128 caracteres alfanuméricos, punto, guion o guion bajo, o se genera un UUID.

`LOG_LEVEL` permite `error`, `warn`, `info`, `http`, `verbose`, `debug` o `silly` (por defecto: debug en desarrollo, error en pruebas e info en producción). Consola legible en desarrollo y JSON en otros entornos.

Archivos activos por defecto en producción; `LOG_FILE_ENABLED=true/false` lo sobrescribe. `LOG_FILE_PATH` vale `./logs`, `LOG_FILE_MAX_SIZE` vale `20m` y `LOG_FILE_MAX_FILES` vale `14d` (días; un número sin sufijo indica cantidad de archivos). Aplicación y errores usan esa misma retención. Los metadatos se redactan por clave antes de llegar a los destinos; esto no detecta secretos en texto libre. Las excepciones anidadas omiten mensaje técnico y stack.

`LOG_FILE_MAX_SIZE` requiere unidad `k`, `m` o `g`; no acepta números sin unidad.

[Verificación completa](docs/TESTING.md) · [Instrucciones para agentes](AGENTS.md) · [Índice general](../../README.md)
