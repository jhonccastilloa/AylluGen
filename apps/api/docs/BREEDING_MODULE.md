# Reproducción — core y persistencia

El [core](../../../packages/core/src/breeding), el [esquema Prisma](../prisma/schema.prisma), la [migración de ciclos](../prisma/migrations/20261214000000_breeding_cycles/migration.sql), la persistencia y las 17 operaciones HTTP siguen las reglas del [MVP](MVP.md#ciclo-reproductivo-acordado).

## Contratos del core

`BreedingEntity` reúne los empadres (`MatingEntity`) y los vínculos (`BreedingOffspringEntity`) de un ciclo. Las tres entidades usan propiedades privadas de solo lectura y getters con copias defensivas de fechas y colecciones inmutables. `create()` valida el estado completo, mientras que `restore()` confía en las filas reconstruidas por persistencia. `startDate`, `isOpen` y `totalBirths` se derivan. Las transiciones son acciones explícitas en [los casos de uso](../../../packages/core/src/breeding/application/use-cases/index.ts).

`rebuildCycle` reconstruye el ciclo desde sus getters y los campos modificados. `changeBreeding` coordina las acciones comunes. `UpdateBreedingUseCase` se encarga de la corrección del padre de las crías vinculadas dentro de la misma transacción.

En [Push](SYNC_MODULE.md#reproducción-en-push) el ciclo, los empadres y los vínculos se sincronizan como registros independientes. El core valida el ciclo resultante completo y su compatibilidad con las fichas de Animal, incluso si se acumularon varias acciones sin conexión.

| Operación             | Casos de uso                                                                      |
| --------------------- | --------------------------------------------------------------------------------- |
| Ciclo                 | `CreateBreeding`, `UpdateBreeding`, `DeleteBreeding`                              |
| Empadres              | `AddMating`, `UpdateMating`                                                       |
| Confirmación y cierre | `ConfirmPregnancy`, `ConfirmNotPregnant`, `RecordPregnancyLoss`, `RecordDelivery` |
| Crías                 | `CreateOffspring`, `LinkOffspring`, `UnlinkOffspring`                             |
| Consultas             | `GetBreeding`, `ListBreeding`, `ListUpcomingDeliveries`                           |
| Genealogía            | `EvaluateCross`, `GetAnimalInbreeding`                                            |

Las clases llevan el sufijo `UseCase`. La creación parte de `MATED`, `PREGNANT` o `DELIVERED` y recibe solo los datos del evento inicial. El historial combina filtros por propietario y devuelve `{ cycles, total }` en orden de inicio descendente. La agenda pide únicamente gestaciones de hembras activas con fecha estimada, ascendente y sin excluir vencidas por defecto. El repositorio desempata por ID ascendente y cuenta antes de paginar.

`IBreedingUnitOfWork.withOwnerTransaction` entrega `breeding: IBreedingRepository` y `animal: IAnimalTransaction` con un mismo bloqueo y cliente transaccional. El repositorio carga el ciclo completo y recibe `update(previous, next)` para conservar las identidades de empadres y vínculos sin cambios. Al crear o completar una cría se reutiliza `AnimalValidator` sin abrir otra transacción. Si se identifica al padre antes desconocido de un parto ya vinculado, la corrección se escribe primero para que el lector de Animal vea el nuevo dato; cualquier contradicción revierte la operación completa. Desvincular usa el UUID del vínculo y conserva la ficha.

### Parentesco y consanguinidad

[`PedigreePrismaReader`](../src/modules/animal/infrastructure/persistence/PedigreePrismaReader.ts) implementa `IPedigreeReader` de Animal. Una consulta recursiva obtiene las raíces y sus antepasados, filtra por propietario en cada nivel y devuelve los animales sin duplicar sus fichas. `Pedigree` reconstruye los caminos y limita cada rama a cinco generaciones desde las raíces consultadas. En la consulta individual los padres son la primera generación y el parentesco descrito corresponde a esos padres. La evaluación de cruce comienza en ambos reproductores.

El cálculo de Wright suma caminos independientes hacia ancestros comunes e incluye su consanguinidad conocida dentro del límite. `coi` es una fracción entre 0 y 1 o `null` si faltan datos. Por ejemplo, `0.125` corresponde a 12,5 %. El parentesco se determina por vínculos, no por la cifra. Si solo consta un progenitor compartido y se desconoce el otro, el resultado es `SHARED_PARENT`. `incomplete` advierte de ramas incompletas incluso si se encontró parentesco. Ver [umbrales y antecedentes mínimos](MVP.md#evaluación-de-parentesco-y-consanguinidad).

## Contrato HTTP

Prefijo `/api/breedings`. Todas las rutas requieren `Authorization: Bearer <token>`. El propietario procede del token. El [controlador](../src/modules/breeding/presentation/http/BreedingController.ts) y [OpenAPI](../src/infrastructure/openapi/features/breedings.openapi.ts) comparten [esquemas Zod](../src/modules/breeding/presentation/http/breedingSchema.ts). Los identificadores son UUID y las fechas de negocio son `YYYY-MM-DD`.

| Método y ruta relativa                  | Datos principales                                                        | Éxito                   |
| --------------------------------------- | ------------------------------------------------------------------------ | ----------------------- |
| `POST /`                                | Hembra, macho opcional y evento inicial                                  | 201 ciclo               |
| `GET /`                                 | Historial paginado; `animalId` filtra por participación como reproductor | 200 `{ cycles, total }` |
| `GET /upcoming`                         | Agenda de partos                                                         | 200 `{ cycles, total }` |
| `GET /:breedingId`                      | Ciclo con empadres y vínculos                                            | 200 ciclo               |
| `PUT /:breedingId`                      | Corrección parcial sin cambiar hembra ni estado                          | 200 ciclo               |
| `DELETE /:breedingId`                   | Requiere que no queden crías vinculadas                                  | 204 sin cuerpo          |
| `POST /:breedingId/matings`             | `matingDate`, opcionales `method`, `notes`                               | 201 ciclo               |
| `PUT /:breedingId/matings/:matingId`    | Corrección parcial del empadre                                           | 200 ciclo               |
| `POST /:breedingId/confirm-pregnancy`   | `confirmationDate`, opcionales `expectedDeliveryDate`, `notes`           | 200 ciclo               |
| `POST /:breedingId/not-pregnant`        | `outcomeDate`, `notes` opcional                                          | 200 ciclo               |
| `POST /:breedingId/pregnancy-loss`      | `outcomeDate`, `notes` opcional                                          | 200 ciclo               |
| `POST /:breedingId/delivery`            | `deliveryDate`, `liveBirths`, opcionales `stillbirths` y `notes`         | 200 ciclo               |
| `POST /:breedingId/offspring`           | Crear ficha con `code`, `sex`, `crotal` opcional                         | 201 `{ cycle, animal }` |
| `POST /:breedingId/offspring/link`      | Vincular ficha existente con `animalId`                                  | 201 `{ cycle, animal }` |
| `DELETE /:breedingId/offspring/:linkId` | Usar `offspring[].id`, no `animalId`                                     | 200 ciclo               |
| `POST /calculate-coi`                   | `maleId`, `femaleId`; no crea un ciclo                                   | 200 evaluación          |
| `GET /inbreeding/:animalId`             | Evaluar la genealogía individual                                         | 200 evaluación          |

Para iniciar un ciclo, enviar `femaleId`, `maleId` opcional y `status` con los campos del evento: `MATED` usa los de empadre, `PREGNANT` los de confirmación y `DELIVERED` los de parto. `stillbirths` omitido vale cero. Ejemplo de parto directo:

```json
{
  "femaleId": "d5fa7434-b86e-4b6b-8b64-c6fb698bdbab",
  "status": "DELIVERED",
  "deliveryDate": "2024-02-29",
  "liveBirths": 2
}
```

La respuesta del ciclo y su corrección usan `outcomeDate` para los tres resultados, incluido el parto. `PUT` permite `maleId`, `confirmationDate`, `confirmationNotes`, `expectedDeliveryDate`, `outcomeDate`, `outcomeNotes`, `liveBirths` y `stillbirths` según la etapa. Omitir conserva el valor; `null` limpia solo campos opcionales. Las altas y ediciones descartan campos desconocidos; cada `PUT` debe conservar al menos un campo editable. Las transiciones, la vinculación, la evaluación de cruce y los filtros rechazan propiedades adicionales.

El historial admite `animalId`, `femaleId`, `maleId`, `speciesId`, `status` (por defecto `ALL`), `startFrom` y `startTo`. La agenda admite `speciesId`, `expectedFrom` y `expectedTo`. Ambos usan rangos inclusivos y `limit`/`offset`. Se devuelven `400` para entradas inválidas, `401` sin autenticación, `404` para referencias desconocidas o ajenas y `409` para conflictos del ciclo, historial y vínculos.

La evaluación HTTP devuelve `coi`, `riskLevel`, `relationship`, `commonAncestorIds`, `generationsAnalyzed` e `incomplete`. Los clientes deben contemplar `coi: null` y los niveles `LOW`, `MODERATE`, `HIGH` y `UNKNOWN`.

### Validación de entradas y respuestas

- Una hembra inactiva no puede abrir un ciclo `MATED` o `PREGNANT` (`409 BREEDING_FEMALE_INACTIVE`). Su baja posterior no invalida ciclos previos ni impide registrar un parto histórico que respete su cronología.
- La confirmación debe ser igual o posterior al nacimiento conocido del macho, incluso sin empadres. Se valida en la creación, al cambiar el macho o la confirmación y al corregir el nacimiento desde Animal (`BREEDING_INVALID_DATES` o `ANIMAL_INVALID_DATES`, HTTP 400).
- `BREEDING_NOTES_MAX_LENGTH` limita a 2000 caracteres las observaciones de empadres, confirmaciones y resultados. Se recortan los extremos; el texto vacío es inválido y `null` limpia el campo. La API publica el límite en OpenAPI.
- [Los DTOs](../src/modules/breeding/presentation/http/breedingDto.ts) son interfaces explícitas. El mapper selecciona los campos públicos y las pruebas comprueban las respuestas con esquemas estrictos.

## Esquema

`Breeding`, `Mating` y `BreedingOffspring` siguen el [estándar de identidad y fechas de registros sincronizables](../MODULAR_ARCHITECTURE.md#identidad-y-fechas-de-registros-sincronizables). Cada registro conserva su propio UUID y las cuatro marcas de tiempo. Por ejemplo, si se vincula una cría sin conexión, `clientCreatedAt` del vínculo registra cuándo se hizo la asociación, aunque el parto y la creación de la ficha hayan ocurrido antes.

## Breeding: un ciclo por registro

| Campos                                  | Regla acordada                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `userId`                          | UUID del ciclo y propietario obtenido de la autenticación.                                                                                           |
| `femaleId`, `maleId`                    | Hembra obligatoria y macho opcional. Ambos pertenecen a la cuenta y son de la misma especie.                                                         |
| `status`                                | Uno de los cinco [estados del ciclo](MVP.md#estados-del-ciclo).                                                                                      |
| `confirmationDate`, `confirmationNotes` | Fecha y observaciones de la confirmación positiva. Conservarlas si después se registra una pérdida o un parto.                                       |
| `expectedDeliveryDate`                  | Estimación manual opcional, posterior a la confirmación.                                                                                             |
| `outcomeDate`, `outcomeNotes`           | Fecha obligatoria al cerrar el ciclo y observaciones opcionales del resultado. En `DELIVERED`, `outcomeDate` corresponde a `deliveryDate` en la API. |
| `liveBirths`, `stillbirths`             | Solo en `DELIVERED`: enteros no negativos cuya suma es al menos uno. En otros estados ambos son `null`.                                              |
| `clientCreatedAt`, `clientUpdatedAt`    | Creación y última edición del ciclo en el dispositivo.                                                                                               |
| `createdAt`, `updatedAt`                | Marcas de tiempo del servidor.                                                                                                                       |

Las fechas de negocio se guardan como PostgreSQL `DATE`. La fecha de inicio se obtiene del primer empadre, en su ausencia de la confirmación y, para un parto directo, de la fecha del resultado. El ciclo no almacena copias de la especie, el COI ni el nivel de riesgo.

Un índice único parcial por hembra para `MATED` y `PREGNANT` impide dos ciclos abiertos simultáneos. Los estados abiertos no tienen resultado. Los ciclos iniciados directamente en `PREGNANT` o `DELIVERED` no requieren empadres ficticios.

## Mating: un registro por empadre

- `id`, `breedingId`, `matingDate`, `method`, `notes`, `clientCreatedAt`, `clientUpdatedAt`, `createdAt`, `updatedAt`.
- El ciclo y la fecha son obligatorios. El método y las observaciones son opcionales. Los reproductores se obtienen del ciclo.
- Indexar por ciclo y fecha sin imponer unicidad: se admiten varios empadres el mismo día. Eliminar un ciclo elimina sus empadres.

## BreedingOffspring: vínculo entre parto y cría

- `id`, `breedingId`, `animalId`, `clientCreatedAt`, `clientUpdatedAt`, `createdAt`, `updatedAt`.
- Usar `id` como clave primaria del vínculo, `animalId` único para permitir un solo parto por cría e índice en `breedingId` para listar las crías de un parto. Si se desvincula y vuelve a vincular la misma cría, el vínculo nuevo recibe otro UUID y conserva el mismo `animalId`.
- Restringir el borrado del ciclo y del animal mientras exista el vínculo. Desvincular elimina únicamente esta fila.
- Vincular solo a ciclos en `DELIVERED`. Comprobar la cuenta, la genealogía, la fecha de nacimiento y el límite de `liveBirths` al vincular o corregir datos relacionados.

## Persistencia e integridad entre módulos

`buildInfrastructure` expone `repositories.breeding`, `breedingUnitOfWork` y `pedigreeReader`. [BreedingPrismaUnitOfWork](../src/infrastructure/database/BreedingPrismaUnitOfWork.ts) adquiere el bloqueo del propietario con `withPrismaOwnerTransaction` antes de leer. Construye el repositorio del ciclo y, mediante `buildAnimalTransaction`, los adaptadores de Animal con el mismo cliente. Las referencias desde el ciclo a los reproductores restringen el borrado de esos animales. PostgreSQL comprueba las fechas y cantidades al confirmar la transacción.

[BreedingPrismaRepository](../src/modules/breeding/infrastructure/persistence/BreedingPrismaRepository.ts) compara empadres y vínculos por UUID. Aplica cambios anidados al ciclo de la cuenta sin recrear filas intactas. El historial calcula el inicio a partir de la fecha mínima de empadre, con confirmación o resultado como alternativas. El conteo y los identificadores paginados usan los mismos filtros. Los detalles y las colecciones se recuperan en bloque. Las lecturas independientes de detalle y listado usan `RepeatableRead` para que cada respuesta refleje una única instantánea. Dentro de una escritura se reutiliza la transacción del propietario.

## Migración `20261214000000_breeding_cycles`

- **Reinicio aprobado:** la migración elimina todas las filas antiguas de `breedings` con `DELETE` dentro de la transacción. Los datos anteriores no permitían reconstruir ciclos ni cantidades del parto. Se conservan animales, genealogía, demás historiales y marcas de eliminación en `sync_records`. El trigger `sync_track` registra las bajas y avanza el reloj del propietario.
- **Referencias a crías:** `AnimalPrismaRepository.hasReferences` consulta `birthLink` en lugar de contar referencias al antiguo `offspringId`. Las comprobaciones diferidas validan el estado final de las escrituras desde Animal, el ciclo, los empadres y las vinculaciones. El bloqueo de la cuenta serializa las altas concurrentes de crías.
- **Propiedad:** los empadres y vínculos conservan sus propias marcas de tiempo y obtienen el propietario a través del ciclo. [El seguimiento de cambios](SYNC_MODULE.md) registra cada hijo por separado, incluidas las bajas por desvinculación y los empadres eliminados en cascada.

## Migración `20261214010000_breeding_guards`

[La migración de validaciones](../prisma/migrations/20261214010000_breeding_guards/migration.sql) comprueba la actividad de la hembra al insertar un ciclo abierto. Amplía `breeding_assert_cycle` para comprobar la fecha de confirmación frente al nacimiento del macho desde ambos módulos. Limita las tres columnas de observaciones a `VARCHAR(2000)` y rechaza textos vacíos o sin recortar. Los datos históricos incompatibles detienen la migración para su revisión, sin recortar ni eliminar registros.

## Verificación

Tras `pnpm build:shared` desde la raíz, ejecutar en `apps/api`:

```sh
pnpm exec jest --runInBand --runTestsByPath tests/unit/validation/breeding-entity.test.ts tests/unit/application/breeding.test.ts tests/unit/application/breeding-pedigree.test.ts tests/unit/infrastructure/domain-enums.test.ts
pnpm exec jest --runInBand --runTestsByPath tests/unit/presentation/breeding.test.ts tests/unit/validation/openapi.test.ts tests/unit/validation/pagination.test.ts
```

Las pruebas del core usan dobles para las escrituras del ciclo. `tests/integration/animal-persistence.test.ts` comprueba en PostgreSQL las correcciones de Animal ante partos y empadres usando `BreedingHistoryPrismaReader` con `ANIMAL_TEST_DATABASE_URL` aislada.

Desde `apps/api`, con `BREEDING_TEST_DATABASE_URL` apuntando a PostgreSQL aislado:

```sh
pnpm exec jest --runInBand --runTestsByPath tests/integration/breeding-schema.test.ts tests/integration/breeding-persistence.test.ts
```

Cada suite crea un esquema temporal, aplica el historial SQL y elimina el esquema al terminar. Sin esa variable se omiten, sin recurrir a `DATABASE_URL`. La suite de esquema verifica el reinicio de los datos anteriores y las restricciones. Los once casos de persistencia pasaron en PostgreSQL 17.10 con los adaptadores reales. Cubren transiciones, correcciones de fechas desde Animal, paginación, aislamiento por cuenta, parentesco, agenda durante un cierre concurrente, carreras por el último nacimiento disponible y rollback de fichas, ciclos, snapshots y relojes.

Se aplicaron las 16 migraciones mediante `prisma migrate deploy` en PostgreSQL 17.10 temporal. `prisma migrate diff` no detectó diferencias con el esquema Prisma. La aplicación a la base de destino sigue pendiente.
