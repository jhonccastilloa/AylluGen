# Especies

## Propósito y alcance

Cada cuenta mantiene su propio catálogo, compartido por todos sus animales. Dos ganaderos pueden registrar la misma especie sin compartir sus fichas.

## Campos y reglas

- `id`: UUID permanente. Recrear una especie eliminada genera otra identidad.
- `name`: obligatorio, de 2 a 80 caracteres tras recortar los extremos. Se conserva la escritura original. La comparación ignora mayúsculas y minúsculas, pero distingue acentos, espacios interiores y caracteres como `%` y `_`.
- `description`: opcional, hasta 200 caracteres tras recortar los extremos. `null` o texto en blanco limpia el valor.

## Operaciones y restricciones

El catálogo se consulta por nombre en orden ascendente, sin paginación. Se puede crear, consultar, corregir o eliminar una especie. Una edición parcial conserva los datos omitidos y debe indicar al menos un campo editable. Cambiar solo las mayúsculas del nombre propio es válido.

Un nombre ocupado en la cuenta produce `SPECIE_DUPLICATE`. Mientras exista un [animal](ANIMAL.md) de esa especie, incluso vendido o fallecido, la eliminación se rechaza con `SPECIE_IN_USE`. El borrado físico libera el nombre y conserva la marca de eliminación para [Sync](../sync/SYNC.md#species-y-animal-en-push).

## Ejemplo

Si ya existe «Bovino», el ganadero puede corregirlo a «BOVINO». Crear otra ficha llamada « bovino » daría lugar a un duplicado en esa cuenta.

[Dominio de especies](../../packages/core/src/species) · [Índice de nombres en PostgreSQL](../../apps/api/docs/DATABASE.md#migración-del-índice-de-nombres) · [Índice general](../../README.md)
