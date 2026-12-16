# Auth y User — cuentas y sesiones

El DNI de ocho dígitos es el único identificador de inicio de sesión. Se recibe como texto para conservar ceros iniciales, es único e inmutable. El registro comprueba formato y disponibilidad. El ID interno identifica al propietario de los datos.

## Contrato HTTP

| Ruta                             | Entrada                                  | Resultado                                         |
| -------------------------------- | ---------------------------------------- | ------------------------------------------------- |
| `POST /api/auth/register`        | `dni`, `password`                        | 201, cuenta y sesión                              |
| `POST /api/auth/login`           | `dni`, `password`                        | 200, cuenta y sesión independiente                |
| `POST /api/auth/refresh`         | `refreshToken`                           | 200, cuenta y nuevo par de tokens                 |
| `POST /api/auth/logout`          | `refreshToken`                           | 204, cierre idempotente de esa sesión             |
| `POST /api/auth/change-password` | Bearer, `currentPassword`, `newPassword` | 204, invalida todas las renovaciones de la cuenta |
| `GET /api/users/me`              | Bearer                                   | 200, cuenta autenticada                           |

La sesión devuelve `{ accessToken, refreshToken, user }`. La cuenta contiene `id`, `dni`, `createdAt` y `updatedAt`. Los JWT nuevos solo incluyen `userId`, `tokenUse`, `iat`, `exp` y, para el de renovación, un `jti` aleatorio. La verificación exige HS256, propósito correcto y vencimiento válido. Los tokens emitidos anteriormente con DNI siguen siendo válidos hasta vencer si conservan firma y propósito válidos; el adaptador ignora ese campo.

## Renovación y conectividad

El acceso dura 15 minutos y la renovación 30 días por defecto. Cada renovación exitosa consume el token anterior y reinicia el plazo. El cliente debe guardar el nuevo par. Dos solicitudes simultáneas con el mismo token tienen como máximo una ganadora.

Estos plazos regulan el acceso al servidor. El [trabajo sin conexión](MVP.md#vencimiento-de-la-sesión-sin-conexión) puede continuar indefinidamente en el dispositivo previamente autenticado. Si el token de renovación venció, al recuperar la conexión se debe iniciar sesión con la misma cuenta antes de sincronizar los cambios pendientes.

El cierre de sesión y el cambio de contraseña invalidan las renovaciones correspondientes. Los tokens de acceso ya emitidos siguen vigentes hasta su vencimiento.

El cliente comprueba los cambios pendientes antes del [cierre de sesión voluntario](MVP.md#cierre-de-sesión-voluntario). `POST /api/auth/logout` invalida la renovación recibida. Si el dispositivo cierra sesión sin conexión, elimina sus credenciales locales, pero el servidor no recibe la solicitud de revocación.

## Persistencia

`AuthPrismaRepository` registra cuenta y sesión en una sola operación. Login, renovación y cambio de contraseña bloquean la cuenta y vuelven a comprobar el hash de la contraseña para evitar que una operación concurrente abra una sesión con credenciales anteriores. Un login correcto elimina las sesiones vencidas de esa cuenta dentro de la misma transacción.

Las contraseñas se protegen con bcrypt. La tabla `refresh_tokens` guarda únicamente la huella SHA-256 del token de renovación, en hexadecimal. La [migración de sesiones](../prisma/migrations/20261215010000_refresh_token_hashes/migration.sql) transforma los valores existentes y conserva sus identificadores, propietarios y fechas. El primer refresh posterior reinicia el plazo con la configuración nueva. Coordinar la migración y la actualización del servidor: la versión anterior usaba otra columna.

## Configuración y pruebas

`JWT_SECRET` y `REFRESH_TOKEN_SECRET` requieren un mínimo de 32 caracteres y deben ser distintos en producción. `JWT_EXPIRES_IN` y `REFRESH_TOKEN_EXPIRES_IN` admiten enteros positivos de hasta siete dígitos con unidad (`s`, `m`, `h`, `d`, `w`). Zod valida el formato al arrancar y `jsonwebtoken` interpreta la duración. Ver [ejecución](../README.md#preparación-y-ejecución).

Después de `pnpm build:shared` en la raíz, desde `apps/api`:

```sh
pnpm exec jest --runInBand tests/unit/presentation/auth-account.test.ts tests/unit/infrastructure/auth-config.test.ts tests/unit/infrastructure/jwt-token-service.test.ts tests/unit/infrastructure/auth-persistence.test.ts tests/integration/auth-persistence.test.ts
```

La integración requiere `AUTH_TEST_DATABASE_URL` aislada y utiliza un esquema temporal. Comprueba migración de sesiones, limpieza por cuenta, rotación concurrente, cambios de contraseña y rollback.
