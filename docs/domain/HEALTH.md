# Salud

## Propósito y alcance

Cada intervención corresponde a un animal de la cuenta. Completar una programación conserva su identidad y fecha prevista. Se puede registrar directamente una intervención realizada. Cada nueva dosis requiere su propia ficha y no se genera automáticamente. Para corregir una asignación de animal equivocada hay que eliminar el registro y crearlo para el animal correcto.

## Campos

| Campo                | Regla                                                           |
| -------------------- | --------------------------------------------------------------- |
| `id`                 | UUID permanente de la intervención                              |
| `animalId`           | Animal obligatorio de la misma cuenta                           |
| `type`               | `VACCINATION`, `DEWORMING`, `CHECKUP`, `TREATMENT` o `SHEARING` |
| `title`              | Texto obligatorio de 1 a 150 caracteres                         |
| `status`             | `SCHEDULED`, `COMPLETED` o `CANCELLED`                          |
| `scheduledDate`      | Fecha programada, obligatoria para programados y cancelados     |
| `performedDate`      | Fecha real, obligatoria exclusivamente para realizados          |
| `notes`              | Texto opcional de hasta 2000 caracteres                         |
| `cancellationReason` | Texto opcional de hasta 500 caracteres, exclusivo de cancelados |

Los textos se recortan en los extremos; los opcionales se limpian con `null`. Un texto vacío tras recortarlo es inválido, también para campos opcionales. Campos omitidos conservan su valor al actualizar.

El módulo cubre salud y cuidados: `SHEARING` registra la intervención de esquila sin cuantificar la fibra obtenida. Se admiten varias intervenciones del mismo tipo y fecha.

## Estados y operaciones

| Estado      | `scheduledDate` | `performedDate` | `cancellationReason` |
| ----------- | --------------- | --------------- | -------------------- |
| `SCHEDULED` | Obligatoria     | `null`          | `null`               |
| `COMPLETED` | Opcional        | Obligatoria     | `null`               |
| `CANCELLED` | Obligatoria     | `null`          | Opcional             |

Operaciones de negocio:

- Crear una intervención programada.
- Registrar directamente una intervención realizada.
- Completar una programada indicando la fecha real.
- Cancelar una programada, con motivo opcional.
- Reprogramar una programada conservando su identidad.
- Corregir los datos de una realizada sin devolverla al estado pendiente.
- Consultar, listar y eliminar registros.

`COMPLETED` y `CANCELLED` son estados finales. Retomar una intervención cancelada requiere una nueva programación. Completar antes o después de lo previsto es válido: las fechas programada y real no tienen que coincidir.

Al crear se elige `SCHEDULED` o `COMPLETED`. Cancelar y completar son acciones exclusivas sobre una tarea pendiente. Si compiten, solo una puede confirmarse. Una cancelación sin motivo es válida.

### Correcciones

| Campo editable       | `SCHEDULED`       | `COMPLETED`       | `CANCELLED`       |
| -------------------- | ----------------- | ----------------- | ----------------- |
| `type`, `title`      | Sí, no nulos      | Sí, no nulos      | Sí, no nulos      |
| `notes`              | Sí, admite `null` | Sí, admite `null` | Sí, admite `null` |
| `scheduledDate`      | Sí, no nula       | Sí, admite `null` | Sí, no nula       |
| `performedDate`      | No                | Sí, no nula       | No                |
| `cancellationReason` | No                | No                | Sí, admite `null` |

Un campo no editable en el estado actual es inválido incluso si se envía como `null`. Se valida el estado completo resultante tras combinar los campos recibidos con los persistidos.

Cambiar la fecha de un registro `SCHEDULED` es reprogramar y exige un animal activo. Corregir textos de una tarea pendiente de un animal inactivo sigue permitido. En estados finales, corregir fechas modifica el dato histórico, sin reabrir ni programar una tarea. La fecha programada, cuando exista, debe respetar el nacimiento conocido en cualquier estado; no se limita por la fecha de salida ni por la fecha real, porque puede representar un plan que se adelantó o se canceló.

## Fechas y Animal

Las fechas se expresan como `YYYY-MM-DD`. Hoy se determina en UTC.

### Intervenciones realizadas

- La fecha real no puede ser futura ni anterior al nacimiento conocido.
- Puede coincidir con el nacimiento o la salida.
- Si existe una fecha de venta o fallecimiento, la fecha real no puede ser posterior a ella.
- Se admite registrar retrospectivamente intervenciones de animales vendidos o fallecidos.
- Una fecha de salida desconocida no establece un límite inventado: se validan los datos conocidos.

### Intervenciones programadas

- Solo se crean o reprograman para animales activos.
- Se admite una fecha pasada para registrar tareas ya pendientes.
- La fecha programada no puede preceder al nacimiento conocido.
- Vencida significa `SCHEDULED` con fecha anterior a hoy; es una condición calculada, no otro estado persistido.

### Salida y correcciones del animal

La venta o el fallecimiento conserva las tareas pendientes, que dejan de aparecer en la agenda operativa. Permanecen consultables en el historial y pueden cancelarse o completarse retrospectivamente si las fechas lo permiten. No se cancelan automáticamente.

Una corrección de nacimiento o salida en [Animal](ANIMAL.md#genealogía-y-correcciones) debe respetar el historial sanitario, incluidas las fechas de planificación que se conservan tras cancelar.

Mientras exista cualquier registro sanitario, se mantienen las restricciones de Animal: no se permite su eliminación ni cambiar su especie o sexo.

En [Push](../sync/SYNC.md#salud-en-push), una intervención puede haberse programado antes de registrar la venta sin conexión. Se comprueba la actividad previa y final del animal y se validan conjuntamente las correcciones y eliminaciones de ambas fichas.

## Eliminación

Se permite el borrado físico de registros sanitarios para corregir errores, siempre que no existan referencias que impidan eliminarlos. Cancelar expresa que una tarea no se realizó; borrar elimina un registro incorrecto.

## Historial y agenda

El historial es paginado y admite filtros combinables por animal, tipo, estado, rango de fecha realizada y rango de fecha programada. Los dos rangos tienen significado explícito e independiente.

Los límites son inclusivos. Un registro sin fecha no cumple un filtro sobre esa fecha. El historial muestra primero las últimas incorporaciones y permite consultar animales inactivos. La agenda se limita a tareas pendientes de animales activos, ordenadas de más antigua a más reciente.

- Si se omiten ambos extremos de fecha, aplica solamente `scheduledTo = hoy UTC + 30 días`, inclusivo. Así incluye todas las vencidas, las de hoy y las de los próximos 30 días.
- Si se envía algún extremo, respeta exactamente el intervalo solicitado; el extremo omitido queda abierto.

## Ejemplo

Una vacuna prevista para el lunes se aplica el miércoles. La misma ficha pasa a `COMPLETED` con las dos fechas. Si el ganadero programa una segunda dosis, crea otra intervención. Los ejemplos de [descarga](../sync/examples/sync-pull.json) y [envío](../sync/examples/sync-push.json) ilustran el mismo cambio de estado con una revisión sanitaria.

[Dominio de Salud](../../packages/core/src/health) · [Índice general](../../README.md)
