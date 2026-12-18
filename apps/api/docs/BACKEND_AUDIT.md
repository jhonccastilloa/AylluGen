# Auditoría del backend del MVP — 15 de diciembre de 2026

**Referencia inicial:** `2140994` en `main`. **Seguimiento:** A1, A2, A4, A5 y [A7](#a7-límite-de-contraseña-al-verificar-credenciales) corregidos en el backend. A3 queda fuera del alcance por la decisión de iniciar el MVP con una base nueva. A6 se pospone. Queda verificar A1 con SQLite en el futuro cliente móvil.

El análisis cubre [el MVP](MVP.md), los casos de uso de `packages/core`, los adaptadores de `apps/api`, las migraciones y el [contrato de Sync](SYNC_MODULE.md). Se utilizaron la API compilada, cuentas sintéticas y PostgreSQL 17.10 aislado. No se inspeccionó la base de desarrollo. Para probar el protocolo se ejecutó `synchronize()` de WatermelonDB 0.28.0 con LokiJS en memoria desde Node, sin depender de la aplicación móvil. Queda pendiente repetir la prueba con SQLite en el dispositivo.

| Prioridad            | Hallazgo                                                          | Consecuencia                                                                      |
| -------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Bloqueante           | A1. El eco de un alta puede anular una baja local                 | El registro reaparece sin cambios pendientes.                                     |
| Alta                 | A2. Una corrección genealógica válida por REST falla en Push      | Un solo cambio impide confirmar los demás.                                        |
| Alta antes de migrar | A3. Datos históricos incompatibles con el contrato                | La cuenta afectada no puede completar el primer Pull.                             |
| Media                | A4. REST y Sync admiten identidades distintas                     | Especies visibles en el listado no se pueden consultar por ID ni usar desde REST. |
| Media                | A5. Error atribuido al empadre equivocado                         | El usuario puede corregir una fila válida y seguir bloqueado.                     |
| Media, según volumen | A6. Algunas ediciones masivas exceden el tiempo de transacción    | Un envío inferior a 5 MiB puede fallar repetidamente.                             |
| Antes del despliegue | A7. La verificación de contraseña no aplica el máximo de 72 bytes | El verificador puede aceptar una entrada distinta de la registrada.               |

## A1. El eco de un alta puede anular una baja local

**Reproducción, una cuenta y un solo dispositivo:**

1. Sincronizar la cuenta vacía. El cliente guarda `lastPulledAt = 1`.
2. Crear localmente una especie con UUID propio y sincronizar. Pull devuelve 1; Push confirma con 204. La especie queda en la versión 2 del servidor. El cliente conserva la marca 1, correctamente, porque solo Pull la actualiza.
3. Antes del siguiente Pull, llamar a `markAsDeleted()` en la especie. `hasUnsyncedChanges()` devuelve `true`.
4. Volver a sincronizar. En la versión auditada, Pull devolvía la especie en `created` porque `createdVersion > 1`.

**Resultado observado:** el [cliente 0.28.0](https://github.com/Nozbe/WatermelonDB/blob/v0.28.0/src/sync/impl/applyRemote.js) elimina la marca de baja local y recrea la ficha al recibirla como alta. No llega un Push de eliminación. Queda una especie en el dispositivo y otra copia en el servidor; `hasUnsyncedChanges()` devuelve `false`. No fue necesario perder el 204 ni editar desde otra sesión.

**Contraprueba:** se repitió el flujo activando `sendCreatedAsUpdated: true` y, en el adaptador de prueba de `pullChanges`, trasladando `created` a `updated` y vaciando `created` en cada colección. WatermelonDB conservó la baja, envió el ID con `lastPulledAt = 2` y ambas copias quedaron vacías. La opción por sí sola no reclasifica la respuesta del servidor.

**Corrección:** [Pull](../../../packages/core/src/sync/application/use-cases/PullSyncUseCase.ts) devuelve directamente las altas y ediciones en `updated`. El cliente [activa `sendCreatedAsUpdated: true`](SYNC_MODULE.md#reconciliación-con-watermelondb) y entrega la respuesta sin reclasificarla. Push admite las dos listas y no adelanta el cursor: hacerlo podría saltar cambios independientes.

**Cobertura actual:** la [prueba de contrato](../tests/unit/validation/sync-contract.test.ts) exige `created` vacío en Pull para las seis colecciones. Tras retirar WatermelonDB de las pruebas del backend, quedan [seis escenarios de reconciliación](SYNC_MODULE.md#pruebas-pendientes-del-refactor-móvil) para ejecutar con SQLite y la API real durante el refactor móvil.

**Verificación histórica de A1:** antes de retirar la suite temporal pasaron las 606 pruebas de la API en 51 suites con PostgreSQL aislado, incluidas las seis de reconciliación, y las 15 pruebas de paquetes compartidos. El reintento tras perder el 204 conservó una única ficha y la misma versión del servidor.

## A2. Cambiar el rol de un progenitor en el mismo periodo offline

**Reproducción:** un animal `P` es padre de `C` y no tiene más referencias. Se quita el padre de `C`, se corrige el sexo de `P` a hembra y se asigna `P` como madre de `C`. Las tres peticiones REST devuelven 200. Desde el mismo estado inicial, enviar los dos registros finales juntos devuelve `409 ANIMAL_IN_USE`.

**Corrección:** [validateReferences](../../../packages/core/src/sync/application/services/planLivestock.ts#L225) compara cría, rol e ID. Al cambiar de rol se libera el vínculo anterior y se valida el nuevo con las reglas de genealogía. La [prueba de regresión](../tests/integration/sync-livestock.test.ts) comprueba ambos sentidos y el rechazo del envío completo si otra cría conserva el vínculo anterior.

## A3. Una migración correcta no garantiza una descarga válida

Se insertó en un esquema temporal, antes de las tres últimas migraciones, una especie con una descripción de 201 caracteres. Las 19 migraciones finalizaron y se conservó el texto. El [contrato de Species](../../../packages/shared/src/contracts/species.ts) admite 200; [SyncDtoMapper](../src/modules/sync/presentation/http/SyncDtoMapper.ts#L180) rechazó la respuesta completa. En otra cuenta de prueba se verificó el HTTP 500. Es un caso sintético: se desconoce si hay datos así en el destino real.

**Decisión para A3:** los datos anteriores son de prueba. El [primer despliegue](../README.md#preparación-y-ejecución) parte de una base vacía. La [prueba HTTP](../tests/integration/sync-http.test.ts) comprueba que REST y Push rechacen descripciones de 201 caracteres y que se pueda descargar una de 200. Pull sigue rechazando respuestas parciales. Si se incorpora una importación futura, habrá que validar previamente cada fila: la [migración de seguimiento](../prisma/migrations/20261215020000_sync_tracking/migration.sql#L14) comprueba la correspondencia de cada copia con su fila, no su compatibilidad con el contrato v1.

## A4. Identificadores históricos y acceso REST

El [catálogo original](../prisma/migrations/20260210162000_species_catalog/migration.sql#L30) convirtió valores MD5 al formato de un GUID sin imponer los bits de versión y variante de UUID. En la versión auditada, Sync aceptaba `z.guid()` para todas las colecciones mientras REST exigía `z.uuid()`.

Con un ID de prueba de esa forma, Push devolvió 204, Pull conservó la identidad y `GET /api/species` devolvió 200. El detalle de esa especie, el alta de un animal que la referencia y el filtro `speciesId` de ciclos devolvieron 400.

**Corrección de A4:** [Sync](../src/modules/sync/presentation/http/syncSchema.ts#L28) usa la misma validación UUID que REST para altas, ediciones, referencias y bajas. Las [pruebas de contrato](../tests/unit/validation/sync-contract.test.ts) cubren ambas direcciones. La [prueba HTTP](../tests/integration/sync-http.test.ts) verifica que una especie registrada por Push se pueda consultar por su UUID en REST y recuperar por Pull.

## A5. Identificar la fila que incumple la cronología

Se enviaron dos correcciones de empadres del mismo ciclo, sin editar el ciclo. El primero solo cambiaba sus notas. El segundo pasó al 15 de marzo de 2024, posterior a la confirmación del 29 de febrero. La API devolvió `400 BREEDING_INVALID_DATES` con el ID del **primer** empadre. Al enviar también el ciclo, señaló la fila de `breedings`.

**Corrección:** [las reglas reproductivas](../../../packages/core/src/breeding/domain/services/BreedingRules.ts) identifican el empadre que contradice la cronología. [Push](../../../packages/core/src/sync/application/services/planBreeding.ts#L32) señala ese empadre si forma parte de los cambios y señala el ciclo cuando solo se corrigió el ciclo. La [prueba de regresión](../tests/integration/sync-breeding.test.ts) invierte el orden, incluye cambios simultáneos del ciclo y comprueba las fechas de ambos reproductores y la reversión del envío.

## A6. Capacidad: altas frente a cambios de fechas

Medición local, no una estimación de capacidad en producción. Se crearon fichas independientes sin fecha de nacimiento y luego se completó esa fecha en todas ellas. Se usaron HTTP y el límite de 5 MiB vigente.

| Operación                             | Bytes de JSON |  Tiempo | Resultado           |
| ------------------------------------- | ------------: | ------: | ------------------- |
| Alta de 2.500 animales y una especie  |       706.654 |  1,25 s | 204                 |
| Corrección de 2.500 nacimientos       |       726.473 | 10,72 s | 204                 |
| Alta de 10.000 animales y una especie |     2.829.154 |  6,57 s | 204                 |
| Corrección de 10.000 nacimientos      |     2.908.974 | 30,14 s | 500, Prisma `P2028` |

El último Pull conservó la versión 10002 y devolvió cero actualizaciones: se verificó el rollback. El caso de 10.000 fichas es una prueba de carga, no el tamaño típico supuesto del MVP. [AnimalValidator.validateHistory](../../../packages/core/src/animal/application/services/AnimalValidator.ts#L37) puede ejecutar tres consultas por animal y [SyncPrismaTransaction](../src/modules/sync/infrastructure/persistence/SyncPrismaTransaction.ts#L158) actualiza individualmente. Priorizar lecturas por conjunto para fechas y vínculos, medir de nuevo y luego evaluar actualizaciones masivas. Mantener una transacción y una sola confirmación. Subir el límite de bytes no resuelve este caso.

### A6. Medición con trabajo acumulado del MVP

API compilada y PostgreSQL 17.10 en el mismo equipo, con las 20 migraciones y cuentas sintéticas. Cada escenario se ejecutó tres veces, tras un calentamiento. Se midió el tiempo desde el envío HTTP de Push hasta el 204. Un Pull posterior, fuera de la medición, comprobó por UUID y contenido todas las fichas enviadas. Las llamadas corresponden a `pg.Client.query` durante Push; no cuentan por separado el trabajo interno de los triggers. No se midieron el dispositivo ni la red móvil.

| Operación en un Push                           | Cuenta con 100 animales |  Con 500 | Con 1.000 |
| ---------------------------------------------- | ----------------------: | -------: | --------: |
| 50 cambios mixtos                              |                   80 ms |    95 ms |    111 ms |
| Alta de una vacuna por animal                  |                   69 ms |   310 ms |    628 ms |
| Completar las tareas restantes (80, 480 o 980) |                  138 ms |   955 ms |  2.206 ms |
| Cambiar un crotal por animal                   |                  157 ms |   842 ms |  1.737 ms |
| Corregir una fecha de nacimiento por animal    |                  417 ms | 2.431 ms |  5.920 ms |

Las columnas indican el tamaño inicial de la cuenta y los tiempos son medianas. Cada animal empezó con dos intervenciones realizadas y una programada. Los 50 cambios fueron cuatro altas de animales, cinco cambios de crotal, una corrección de nacimiento, veinte vacunas nuevas y veinte tareas completadas. Las siguientes mediciones de cada cuenta afectaron a los animales originales. En cuentas independientes se registraron partos directos de madres existentes, cada uno con una cría, un vínculo y una revisión programada. Las medianas fueron 307 ms para 50 partos, 588 ms para 100 y 2.875 ms para 500 (2.000 filas).

**Causa y prioridad:** 1.000 vacunas nuevas (306.090 bytes) requirieron 9 llamadas a PostgreSQL. Corregir 1.000 fechas de nacimiento (293.863 bytes) requirió 4.007: por animal se consulta el parto vinculado, se comprueban los historiales sanitario y reproductivo y se ejecuta la actualización. Los 500 partos requirieron 3.012 llamadas. La latencia entre API y PostgreSQL puede cambiar sustancialmente estos tiempos.

### A6. Decisión para el MVP

**Se pospone la optimización.** Los [100 animales por cuenta](MVP.md) son una referencia de tamaño, no un límite. Registrar 100 vacunas nuevas no requiere revisar el historial de 100 animales como sí ocurre al corregir sus fechas de nacimiento. Las mediciones muestran el coste de cada operación; aún no hay datos de uso para estimar la frecuencia de las correcciones masivas.

Se repitió la prueba de corrección de nacimientos con la API compilada y PostgreSQL 16.16 local, tras un calentamiento con 10 animales. Cada intervención era una tarea programada. Se verificaron las fichas por Pull después de cada envío.

| Animales corregidos | Tareas existentes | Llamadas a PostgreSQL | Tiempo HTTP | Resultado |
| ------------------: | ----------------: | --------------------: | ----------: | --------- |
|                 100 |               300 |                   407 |      527 ms | 204       |
|               1.000 |             3.000 |                 4.007 |      4,09 s | 204       |
|              10.000 |                 0 | 35.072 hasta el fallo |     30,09 s | 500       |

El tiempo de 100 animales es la mediana de tres envíos; los otros dos escenarios se ejecutaron una vez cada uno. El fallo con 10.000 correcciones sigue abierto. El Pull posterior conservó el cursor 10002 y no devolvió cambios.

**Cuándo retomarla:** antes de desplegar, repetir la prueba con 100 animales, varios años de historial, cambios acumulados sin conexión y la latencia real entre la API y PostgreSQL. Si los envíos representativos se acercan a los 30 segundos o fallan por tiempo, agrupar primero las lecturas de historial y volver a medir antes de cambiar las escrituras.

## Revisión transversal de la versión inicial

- **Arquitectura:** el core conserva la separación de Express y Prisma. La composición es explícita; REST y Sync usan el mismo bloqueo por cuenta. Se reutilizan validadores de dominio. Conviene concentrar las pruebas de equivalencia entre acciones REST y cambios acumulados en `planLivestock`, `planHealth` y `planBreeding`, donde no se dispone de la secuencia intermedia.
- **Sesiones:** se revisaron la validación de propósito, firma y caducidad del JWT, la separación de secretos en producción, los hashes de renovación y el bloqueo por usuario. La comprobación del límite de 72 bytes UTF-8 se completó en A7. Es revisión de código, no certificación de seguridad.
- **Seguimiento de Sync:** la auditoría no encontró consumidores de `sync_receipts`. Se aprobó retirar la tabla y `sync_records.createdVersion` conservando las copias JSONB. La [migración](SYNC_MODULE.md#retirada-de-metadatos-obsoletos) exige que los recibos estén vacíos y las versiones sean válidas. Queda comprobar el destino antes de desplegar.
- **Verificación:** compilación correcta; 19 migraciones aplicadas en la instancia aislada, `prisma migrate status` al día y `prisma migrate diff` sin diferencias con el modelo. El diff no acredita los triggers ni los índices de expresión. Las 599 pruebas de API y 15 de paquetes corresponden a la verificación anterior del mismo árbol. Las reproducciones de esta auditoría se ejecutaron aparte. [La suite HTTP](../tests/integration/sync-http.test.ts) usa solicitudes directas y no ejercita el algoritmo de reconciliación del cliente.
- **Límites:** Docker no estaba disponible. Falta verificar el arranque de la imagen y PostgreSQL 16 de Compose, y revisar una copia del destino real antes de aplicar las migraciones. La auditoría no modificó el comportamiento del backend ni el cliente móvil.

## Revisión de cierre del backend

**Decisión:** se conservan las 44 operaciones HTTP. La [futura web](MVP.md) utilizará las 36 operaciones ganaderas REST. El móvil sincronizará la base local mediante Pull y Push. La edición concurrente web/móvil requiere definir una política antes de habilitar la web.

### A7. Límite de contraseña al verificar credenciales

**Reproducción aislada:** antes de la corrección, con una contraseña sintética de 72 bytes UTF-8, bcrypt aceptaba tanto la contraseña original como la misma cadena con un byte adicional. El [login](../../../packages/core/src/auth/application/use-cases/LoginUseCase.ts) y la comprobación de [contraseña actual](../../../packages/core/src/auth/application/use-cases/ChangePasswordUseCase.ts) utilizaban ese verificador.

**Corrección:** [BcryptPasswordHasher.verify](../src/modules/auth/infrastructure/security/BcryptPasswordHasher.ts#L9) comprueba el mismo límite en bytes que [PlainPassword](../../../packages/core/src/auth/domain/value-objects/PlainPassword.ts) antes de comparar. Las [pruebas HTTP con bcrypt real](../tests/unit/presentation/auth-account.test.ts) cubren 72 y 73 bytes con texto ASCII y multibyte en ambos flujos. El exceso devuelve `401 INVALID_CREDENTIALS` y conserva las sesiones y la contraseña original.

### Verificación y pendientes

- **Instalación limpia:** copia temporal de los archivos del proyecto sin `.env`, `node_modules`, `dist` ni cliente generado. Instalación filtrada con lockfile congelado y caché local, Node 22.22.3 y pnpm 12.23.0 en Windows. Generación de Prisma 7.10.0, compilación, comprobación de tipos de pruebas y ESLint correctos.
- **PostgreSQL 16.16 aislado:** 20 migraciones aplicadas desde cero. Segundo despliegue sin migraciones pendientes, `migrate status` al día y `migrate diff` sin diferencias. Tras corregir A7 y retirar `tsx`, pasaron 608 pruebas de API en 50 suites y las 15 pruebas de paquetes compartidos.
- **Prueba HTTP de la aplicación compilada con `NODE_ENV=production`:** Swagger respondió 200 y publicó 44 operaciones. Se probaron registro, consulta de cuenta, Pull inicial, alta REST de especie visible en Pull, alta de animal por Push visible en REST, reenvío sin avance del reloj, renovación y cierre de sesión.
- **Arquitectura y dependencias:** el recorrido estático desde la entrada de la API alcanzó los 87 archivos TypeScript propios de la API, los 119 del Core y los dos de Shared, contando también importaciones de tipos. No se detectaron importaciones de capas externas desde el dominio. Esto no descarta exportaciones individuales sin uso. Se retiró `tsx` de las dependencias de desarrollo de la API; `nodemon` utiliza `ts-node`.
- **Docker (verificación parcial):** `docker-compose config` de Compose v2.40.3 validó una copia de la configuración con variables de prueba. Resolvió `postgres:16`, la dependencia `service_healthy`, `postgres:5432`, el puerto 3000 y `NODE_ENV=production`. Avisó que `version: "3.9"` es obsoleto. Sin un motor Docker disponible en Windows o WSL, queda [construir y arrancar los servicios](../README.md#conexión-con-postgresql-de-compose) con una base aislada, comprobar las migraciones y probar una petición HTTP que consulte PostgreSQL desde el contenedor de la API.
