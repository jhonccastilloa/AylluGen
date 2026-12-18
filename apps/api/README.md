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

Usar Node.js 22 y la versión de pnpm fijada en `packageManager` del [monorepo](../../package.json). Para desarrollo local, crear `apps/api/.env` a partir de [`.env.example`](.env.example) y configurar una base PostgreSQL 16 vacía. Antes de aplicar migraciones a una base existente, [revisar los cambios destructivos y requisitos de ICU](docs/DATABASE.md#preparación-y-migraciones).

Al arrancar, [config.ts](src/shared/constants/config.ts) carga `.env` desde el directorio de ejecución (`apps/api`) con `process.loadEnvFile()`, valida las variables y aplica los valores predeterminados. Los módulos consumen `config`. Las variables del proceso tienen prioridad y el archivo es opcional. La [CLI de Prisma](prisma.config.ts) carga `.env` por separado porque solo necesita `DATABASE_URL`.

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

El [Dockerfile](Dockerfile) usa el contexto de la raíz del monorepo. El destino `production` ejecuta `node dist` como usuario `node` con las dependencias de producción. El destino `migrate` contiene la CLI de Prisma y ejecuta `prisma migrate deploy`. Fuera de Compose, ejecutar `migrate` con la `DATABASE_URL` de destino y comprobar que termina correctamente antes de iniciar `production`.

### Conexión con PostgreSQL de Compose

En `apps/api/.env`, definir `POSTGRES_USER`, `POSTGRES_PASSWORD` y `POSTGRES_DB` para inicializar PostgreSQL en un volumen nuevo. Configurar también `JWT_SECRET` y `REFRESH_TOKEN_SECRET` con valores privados y distintos. Usar las mismas credenciales y base en `DATABASE_URL` con el host y puerto correspondientes al proceso que se conecta:

| Dónde se ejecuta la API o Prisma                          | Host y puerto del PostgreSQL de Compose |
| --------------------------------------------------------- | --------------------------------------- |
| En el equipo, por ejemplo con `pnpm dev`                  | `127.0.0.1:5438`                        |
| En `migrate` y `backend` de [Compose](docker-compose.yml) | `postgres:5432`                         |

Antes de ejecutar `docker compose up --build -d` desde `apps/api`, confirmar la base de destino. Compose espera a que PostgreSQL esté saludable, ejecuta `migrate` y solo inicia `backend` si la migración termina con código 0. El directorio `./postgres` conserva los datos entre arranques. Para el primer despliegue del MVP comprobar que esté vacío.

Compose fija `NODE_ENV=production`, `PORT=3000` y `LOG_FILE_ENABLED=false` para la API. Solo pasa `JWT_EXPIRES_IN`, `REFRESH_TOKEN_EXPIRES_IN`, `SYNC_PUSH_LIMIT_MIB` y `LOG_LEVEL` si están definidas. Para usar los valores predeterminados de `config.ts`, omitir esas variables en lugar de dejarlas vacías.

El contenedor usa un sistema de archivos de solo lectura y escribe los registros en consola (`docker compose logs backend`). El puerto de PostgreSQL solo se publica en la interfaz local del equipo. Ver [comprobaciones del despliegue](docs/TESTING.md#despliegue-con-compose).

## Limitación de solicitudes

La limitación de solicitudes se activa únicamente con `NODE_ENV=production`: límite general de 100 solicitudes por IP cada 15 minutos y límite de autenticación de 5 compartido entre registro, login y cambio de contraseña. En desarrollo y pruebas se omite. Los contadores son locales a cada proceso.

## Logging

`buildInfrastructure` crea el logger Winston mediante `createLogger` y lo inyecta mediante el contrato `ILogger` en los middlewares. El contexto de solicitud se establece antes de los parsers y devuelve `X-Request-ID`; se admite un identificador de 1–128 caracteres alfanuméricos, punto, guion o guion bajo, o se genera un UUID.

`LOG_LEVEL` permite `error`, `warn`, `info`, `http`, `verbose`, `debug` o `silly` (por defecto: debug en desarrollo, error en pruebas e info en producción). Consola legible en desarrollo y JSON en otros entornos.

Archivos activos por defecto en producción; `LOG_FILE_ENABLED=true/false` lo sobrescribe. `LOG_FILE_PATH` vale `./logs`, `LOG_FILE_MAX_SIZE` vale `20m` y `LOG_FILE_MAX_FILES` vale `14d` (días; un número sin sufijo indica cantidad de archivos). Aplicación y errores usan esa misma retención. Los metadatos se redactan por clave antes de llegar a los destinos; esto no detecta secretos en texto libre. Las excepciones anidadas omiten mensaje técnico y stack.

`LOG_FILE_MAX_SIZE` requiere unidad `k`, `m` o `g`; no acepta números sin unidad.

[Verificación completa](docs/TESTING.md) · [Instrucciones para agentes](AGENTS.md) · [Índice general](../../README.md)
