# Animales

## Propósito y alcance

Cada cuenta mantiene una ficha por animal. Los progenitores deben estar registrados en la misma cuenta. El MVP admite genealogías parciales, sin catálogo de antecesores externos ni fincas compartidas.

## Campos

| Campo                    | Regla                                                                       |
| ------------------------ | --------------------------------------------------------------------------- |
| `id`                     | UUID permanente, asignado al crear la ficha en el servidor o el dispositivo |
| `code`                   | Código visible manual obligatorio; editable                                 |
| `crotal`                 | Identificador físico opcional; editable, `null` si se desconoce             |
| `speciesId`              | Especie existente de la cuenta                                              |
| `sex`                    | `MALE` o `FEMALE`                                                           |
| `birthDate`              | Fecha opcional `YYYY-MM-DD`                                                 |
| `fatherId`, `motherId`   | Progenitores opcionales, admiten genealogía parcial                         |
| `status`                 | `ACTIVE` por defecto, `SOLD` o `DECEASED`                                   |
| `exitDate`               | Fecha opcional `YYYY-MM-DD` de venta o fallecimiento                        |
| `isFounder`              | Solo respuesta: ambos progenitores sin registrar                            |
| `createdAt`, `updatedAt` | Timestamps ISO del servidor, solo respuesta                                 |

Código y crotal se normalizan quitando espacios exteriores y pasando a mayúsculas. Cada uno debe tener de 1 a 50 caracteres tras normalizarse y ser único por usuario de manera independiente. Crotal vacío no es un dato válido: se envía `null`. Los identificadores de vendidos/fallecidos permanecen reservados; el borrado físico libera ambos, pero un nuevo animal recibe otro UUID.

Las fechas de calendario deben existir, desde el año 0001 hasta el día actual en UTC. No se almacena una edad calculada. La ficha no incluye nombre, raza, notas, procedencia ni peso.

## Genealogía y correcciones

- Padre macho, madre hembra, misma especie y propietario que la cría.
- Padres distintos entre sí y del animal; prohibidos ciclos de cualquier longitud.
- Si se conocen las fechas, todo progenitor nace estrictamente antes que su cría.
- Cambiar nacimiento también valida los hijos existentes, de cualquier estado.
- Corregir nacimiento o salida revalida el historial sanitario: ninguna fecha programada/realizada puede preceder al nacimiento conocido y ninguna realizada puede superar la salida conocida. Se permite igualdad; una fecha programada puede ser posterior a la salida. Las comprobaciones incluyen registros sanitarios cancelados.
- Se permite añadir, corregir y quitar padres. Una relación omitida conserva su valor; `null` la quita. Si la cría está vinculada a un parto, se rechazan cambios de padres o nacimiento que contradigan el [ciclo reproductivo](BREEDING.md) con `ANIMAL_IN_USE`. Las fechas incompatibles con el historial como reproductor producen `ANIMAL_INVALID_DATES`.
- Fundador significa que no hay padres registrados; no prueba ausencia real de parentesco ni implica coeficiente genético cero.
- Vendidos y fallecidos siguen siendo consultables y pueden ser padres de crías históricas.
- Especie y sexo solo pueden cambiar si no se conservan hijos en su rol anterior ni otras referencias entrantes; además se revalidan los padres propios.

## Estado y eliminación

Venta y fallecimiento cambian `status`, conservando el registro y su historial. `exitDate` puede desconocerse; si se informa no será futura ni anterior al nacimiento conocido.

Un animal activo siempre tiene `exitDate: null`. Al corregir su estado a `ACTIVE`, omitir `exitDate` limpia la fecha anterior; enviar expresamente una fecha no nula es inválido. En los demás cambios, un campo omitido conserva su valor: al corregir entre `SOLD` y `DECEASED` hay que enviar también la nueva fecha o `null` si la anterior no corresponde. Solo se conserva la situación actual, no un historial de transiciones.

La eliminación física exige que no queden hijos ni referencias de Salud, Reproducción (como macho, hembra o cría) o Producción histórica. Tener padres no impide eliminar una ficha. No hay restauración. Si se corrigen varias fichas a la vez, se comprueban los [vínculos que sobreviven al Push](../sync/SYNC.md#species-y-animal-en-push).

## Consultas

El listado muestra activos por defecto. Se puede filtrar por especie, sexo y estado, o buscar un fragmento literal del código o crotal sin distinguir mayúsculas. Se ordena por código y UUID. El detalle incluye los padres conocidos. La consulta de hijos directos contempla todos los estados.

## Ejemplo

Vender la vaca A-001 conserva sus crías y su historial. Si después se corrige la fecha de venta, una vacuna aplicada al día siguiente impediría esa corrección. Una vacuna solo programada para entonces puede conservarse en el [historial sanitario](HEALTH.md#salida-y-correcciones-del-animal).

[Dominio de Animal](../../packages/core/src/animal) · [Índice general](../../README.md)
