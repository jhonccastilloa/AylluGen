# Pruebas y verificación del backend

## Comprobaciones generales

Con las [variables de entorno](../README.md#preparación-y-ejecución) configuradas, ejecutar desde la raíz del monorepo:

```sh
pnpm install --frozen-lockfile
pnpm test:shared
cd apps/api
pnpm prisma:generate
pnpm build
pnpm exec tsc -p tsconfig.test.json
pnpm lint
pnpm test:unit
```

`pnpm test:shared` compila y prueba los [paquetes compartidos](../../../packages/README.md#pruebas), incluidos el dominio y los casos de uso. Los comandos directos `pnpm exec` necesitan los paquetes ya compilados.

Las pruebas de presentación de cuenta y módulos ganaderos usan el [servidor HTTP de pruebas](../tests/unit/presentation/httpApi.ts) con el contenedor y las rutas reales, y sustituyen la persistencia por dobles. Verificar aquí los permisos, la validación de entradas, las respuestas y la traducción de errores. Por ejemplo, Core prueba las transiciones de una intervención sanitaria y HTTP comprueba que repetir su finalización devuelve `409 HEALTH_INVALID_STATE`. Verificar la documentación en el [contrato OpenAPI publicado](../tests/unit/validation/openapi.test.ts).

## Auditoría de dependencias

Desde la raíz, comprobar las dependencias directas e indirectas de la API y Shared. El segundo comando incluye también las herramientas de desarrollo de la API y las que usa la raíz para probar Core:

```sh
pnpm --filter ayllu-gen-backend --filter @ayllugen/shared audit --prod
pnpm --filter ayllugen-workspace --filter ayllu-gen-backend --filter @ayllugen/shared audit
```

Tras actualizar, revisar las versiones resueltas en `pnpm-lock.yaml` y repetir la instalación con `--frozen-lockfile`. El [Dockerfile](../Dockerfile) instala las dependencias de producción por separado. Revisar también los avisos de desarrollo porque el destino `migrate` incluye la CLI de Prisma y las herramientas de compilación.

Al actualizar `bcryptjs`, conservar el hash de prueba generado con la versión 2.4.3 en [las pruebas de cuenta](../tests/unit/presentation/auth-account.test.ts). Permite comprobar el inicio de sesión y el cambio de contraseña de una cuenta anterior, incluido el rechazo de entradas que coinciden solo en los primeros 72 bytes UTF-8.

Al actualizar Helmet, comprobar con `NODE_ENV=production` que `/api-docs/` carga las operaciones de Swagger UI en el navegador sin infracciones de `Content-Security-Policy`. Verificar también que las respuestas de error de la API conservan las cabeceras de seguridad. En desarrollo y pruebas la política de contenido está desactivada.

## Integración con PostgreSQL

Para la verificación completa, ejecutar `pnpm test:shared` en la raíz y `pnpm test` en `apps/api`. Los comandos de `apps/api` cubren únicamente el backend:

| Comando                 | Pruebas                    | Requiere `TEST_DATABASE_URL` |
| ----------------------- | -------------------------- | ---------------------------- |
| `pnpm test:unit`        | Unitarias                  | No                           |
| `pnpm test:integration` | Integración con PostgreSQL | Sí                           |
| `pnpm test`             | Unitarias e integración    | Sí                           |

Definir `TEST_DATABASE_URL` en la terminal o en el entorno de CI. Usar una **base exclusiva de pruebas** con ICU y permisos para crear y eliminar esquemas. Por ejemplo, en PowerShell, sustituyendo los datos de conexión:

```powershell
$env:TEST_DATABASE_URL = 'postgresql://usuario:clave@localhost:5432/ayllu_test'
pnpm test
```

Cada suite crea un esquema temporal, aplica las migraciones SQL y lo elimina al terminar. No incluir `options` en la URL: cada suite fija su propio `search_path`. Si falta la variable o la conexión es inválida, las pruebas de integración fallan, incluso al ejecutarlas directamente con Jest. No se usa `DATABASE_URL` como alternativa.

En [Especies](../tests/integration/specie-persistence.test.ts), [Animales](../tests/integration/animal-persistence.test.ts) y [Salud](../tests/integration/health-persistence.test.ts), comprobar los resultados de las consultas y el estado guardado en PostgreSQL. Probar también las escrituras directas de otra cuenta: un rechazo HTTP previo podría ocultar un fallo de aislamiento en el repositorio. Reservar los dobles para garantías como el orden de los bloqueos y el uso del mismo cliente dentro de una transacción.

## Pruebas focalizadas

```sh
pnpm exec jest --runInBand openapi pagination domain-enums
pnpm exec jest --runInBand auth-account auth-config jwt-token-service auth-persistence
pnpm exec jest --runInBand specie-errors specie-persistence
pnpm exec jest --runInBand animal health
pnpm exec jest --runInBand breeding
```

Las [pruebas de genealogía](../../../packages/core/tests/application/breeding-pedigree.test.ts) cuentan cinco generaciones desde cada animal evaluado. Un ancestro en la quinta generación de ambos progenitores queda en la sexta de la cría. [Reproducción en PostgreSQL](../tests/integration/breeding-persistence.test.ts) comprueba que evaluar un cruce no cambia el historial y que el riesgo alto permite registrar un empadre ocurrido.

## Sincronización

La [resolución de cambios de Push](../../../packages/core/tests/application/sync-push.test.ts) se puede probar con `pnpm test:core sync-push` desde la raíz. Para los contratos y adaptadores, desde `apps/api`:

```sh
pnpm exec jest --runInBand tests/unit/validation/sync-contract.test.ts tests/unit/presentation/sync-pull.test.ts tests/unit/validation/openapi.test.ts
pnpm exec jest --runInBand tests/unit/presentation/sync-push.test.ts
pnpm exec jest --runInBand tests/integration/sync-tracking.test.ts tests/integration/sync-pull.test.ts tests/integration/sync-push.test.ts tests/integration/sync-livestock.test.ts tests/integration/sync-health.test.ts tests/integration/sync-breeding.test.ts tests/integration/sync-http.test.ts
```

Las pruebas unitarias verifican los ejemplos, el contrato v1, la autenticación y los errores HTTP. [Seguimiento](../tests/integration/sync-tracking.test.ts) comprueba la migración con datos previos, las bajas, las inserciones ignoradas y el rollback. [Pull](../tests/integration/sync-pull.test.ts) verifica las seis colecciones, el aislamiento entre cuentas y una escritura confirmada entre la lectura del reloj y la de los registros. [Push](../tests/integration/sync-push.test.ts) ejercita el bloqueo, los conflictos, los reintentos y el rollback con filas de prueba ya ordenadas. [Species y Animal](../tests/integration/sync-livestock.test.ts) ejecuta el caso de uso con fichas desordenadas, intercambios de claves, conflictos y ciclos genealógicos, y comprueba el resultado mediante Pull.

[Salud](../tests/integration/sync-health.test.ts) verifica transiciones, actividad previa y final, correcciones conjuntas, referencias de otras cuentas, borrados y reintentos. Si una visita cambió tras el último Pull, el conflicto también impide guardar la venta enviada junto con ella. La prueba reenvía ambos cambios conciliados después de otro Pull.

[Reproducción](../tests/integration/sync-breeding.test.ts) verifica las seis colecciones juntas, partos múltiples, correcciones de progenitores, apertura y baja en el mismo envío, unicidad de ciclos y vínculos, borrados y reintentos. También comprueba el aislamiento de empadres y vínculos entre cuentas y que cambiar la cría vinculada requiere eliminar el vínculo anterior y crear otro con un UUID nuevo.

[Sync por HTTP](../tests/integration/sync-http.test.ts) prueba Pull → Push → Pull en la aplicación Express con PostgreSQL, incluidos cambios REST concurrentes, reintentos, aislamiento entre cuentas y envíos mayores de 100 KiB. [La suite de transporte](../tests/unit/presentation/sync-push.test.ts) comprueba la autenticación previa al análisis, el límite exacto de bytes y los errores sin confirmación.

Los ejemplos de [Pull](../../../docs/sync/examples/sync-pull.json) y [Push](../../../docs/sync/examples/sync-push.json) son entradas de las pruebas. Si cambia el contrato, actualizar los ejemplos y las pruebas en el mismo cambio. La comprobación en dispositivo requiere los [seis escenarios con SQLite](../../../docs/sync/SYNC.md#pruebas-pendientes-del-refactor-móvil).

## Despliegue con Compose

**Pendiente: construir las imágenes y comprobar el arranque y la comunicación entre contenedores.** Compose v2.40.3 validó la configuración con variables de prueba. Las pruebas de integración se ejecutaron con PostgreSQL 16.16 nativo.

Usar una copia aislada del proyecto, sin `apps/api/postgres` previo, y configurar [el entorno de Compose](../README.md#conexión-con-postgresql-de-compose). Con Docker Engine activo, desde `apps/api`:

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
docker compose logs migrate
docker compose logs backend
docker compose exec backend id
```

Comprobar que `postgres` esté saludable, que `migrate` termine con código 0 y que `backend` se ejecute como `node`. Verificar que `/api-docs/` responda. Registrar una cuenta de prueba y consultar `GET /api/users/me` con su token para verificar la comunicación entre contenedores. Al terminar, ejecutar `docker compose down` en la copia aislada. El directorio montado conserva los datos.

[Ejecución](../README.md) · [Base de datos](DATABASE.md)
