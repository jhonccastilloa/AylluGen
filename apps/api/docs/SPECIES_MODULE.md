# Species — catálogo por cuenta

Cada cuenta administra su catálogo. El propietario procede del token Bearer. Los identificadores ajenos se tratan como inexistentes. El dominio y los casos de uso están en [core/species](../../../packages/core/src/species) y los adaptadores en [modules/specie](../src/modules/specie).

## Contrato HTTP

| Operación                 | Resultado                                      |
| ------------------------- | ---------------------------------------------- |
| `GET /api/species`        | 200, lista ordenada por nombre, sin paginación |
| `POST /api/species`       | 201, especie creada                            |
| `GET /api/species/:id`    | 200, especie de la cuenta                      |
| `PUT /api/species/:id`    | 200, especie tras la edición parcial           |
| `DELETE /api/species/:id` | 204, sin cuerpo                                |

La respuesta individual contiene `id` (UUID), `name` y `description`. El alta requiere `name`. La edición requiere al menos un campo editable; los omitidos conservan su valor. Ambos descartan campos desconocidos.

- `name`: de 2 a 80 caracteres después de recortar los extremos. Se conserva la escritura original. `Bovino`, `BOVINO` y `bovino` representan el mismo nombre dentro de una cuenta. Se admiten cambios de mayúsculas en la propia ficha. Los acentos, espacios interiores y caracteres como `%` y `_` son significativos.
- `description`: opcional, hasta 200 caracteres tras recortar los extremos. `null` o texto en blanco limpia la descripción.
- Errores: 400 para entradas inválidas, 401 sin autenticación válida, 404 `SPECIE_NOT_FOUND`, 409 `SPECIE_DUPLICATE` por nombre ocupado y 409 `SPECIE_IN_USE` si hay animales asociados, incluidos vendidos y fallecidos.

## Transacciones e integridad

`ListSpecieUseCase` y `GetSpecieUseCase` reciben `ISpecieRepository`. Las mutaciones reciben [ISpecieUnitOfWork](../../../packages/core/src/species/application/ports/SpecieUnitOfWork.ts). [SpeciePrismaUnitOfWork](../src/infrastructure/database/SpeciePrismaUnitOfWork.ts) adquiere el bloqueo del propietario en `sync_clocks` antes de leer y entrega un repositorio local al callback. Animal utiliza el mismo bloqueo al comprobar `speciesId` mediante `ISpecieReader`.

- La edición relee la fila después de adquirir el bloqueo. Dos cambios parciales de campos distintos se conservan. Si ambos modifican el mismo campo, prevalece la última escritura confirmada. El contrato HTTP no comprueba versiones del cliente.
- Si se confirma primero el alta del animal, el borrado de la especie devuelve 409. Si se confirma primero el borrado, el alta devuelve 404 `ANIMAL_SPECIES_NOT_FOUND`. La clave foránea `RESTRICT` protege también las escrituras directas.
- El borrado físico libera el nombre. Una nueva alta recibe otro UUID y el registro técnico de eliminación anterior se conserva.

## Migración del índice de nombres

[20261215000000_species_name_uniqueness](../prisma/migrations/20261215000000_species_name_uniqueness/migration.sql) requiere PostgreSQL con la intercalación ICU `pg_catalog."und-x-icu"`. La función `species_name_key` aplica el recorte equivalente a `String.trim()` y minúsculas Unicode. El repositorio y el índice único `species_owner_name_key` usan esa misma función. La columna `name` conserva su valor. El índice de expresión se administra mediante SQL; se requiere el historial de migraciones.

La migración bloquea escrituras en `species`, comprueba duplicados por propietario y sustituye el índice anterior dentro de una transacción. Si hay conflictos, se detiene sin fusionar, renombrar ni eliminar registros. Para localizar los grupos antes de migrar, ejecutar en la base de destino:

```sql
SELECT "userId", array_agg(id ORDER BY id) AS ids
FROM species
GROUP BY "userId", lower(btrim(name,
  U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
) COLLATE pg_catalog."und-x-icu")
HAVING count(*) > 1;
```

## Verificación

Desde la raíz, `pnpm test:shared`. Desde `apps/api`, con `SPECIES_TEST_DATABASE_URL` apuntando a PostgreSQL aislado:

```sh
pnpm exec jest --runInBand tests/integration/specie-persistence.test.ts tests/unit/presentation/specie-errors.test.ts tests/unit/infrastructure/specie-deletion.test.ts tests/unit/validation/specie-entity.test.ts tests/unit/validation/openapi.test.ts
```

La [suite de integración](../tests/integration/specie-persistence.test.ts) aplica las migraciones en un esquema temporal y lo elimina al terminar. Cubre HTTP autenticado, restricciones SQL, aislamiento entre cuentas, concurrencia, protección del historial y rollback. Si falta la variable se omite; no recurre a `DATABASE_URL`.
