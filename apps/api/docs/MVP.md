# Ayllu — alcance del backend para la primera versión

La primera versión se dirige a pequeños y medianos ganaderos que crían una o varias especies. Cada animal tiene una ficha e historial propios. Quedan fuera los grupos y lotes. Producción se posterga.

La prioridad es completar la migración del backend. El refactor de la aplicación móvil corresponde a una etapa posterior.

## Funcionalidades acordadas

- **Gestión del ganado:** identificar cada animal, consultar su ficha y registrar cambios en su ciclo de vida. Ver [Animal](ANIMAL_MODULE.md).
- **Genealogía y consanguinidad:** consultar progenitores y descendientes y evaluar el parentesco antes de un cruce.
- **Salud:** registrar intervenciones por animal, consultar su historial y gestionar la agenda sanitaria. Ver [Salud](HEALTH_MODULE.md).
- **Reproducción:** llevar el historial individual del ciclo reproductivo, desde el empadre hasta el parto o la pérdida gestacional.

## Ciclo reproductivo acordado

- Cada ciclo reproductivo corresponde a una hembra de la cuenta y a un solo macho. Puede haber varios empadres con ese mismo macho durante el ciclo. La hembra puede tener otro reproductor en un ciclo posterior.
- Registrar al macho sigue siendo opcional. Si se desconoce o no está registrado, se puede continuar el seguimiento reproductivo y registrar las crías solo con la madre. Sin un macho identificado en la cuenta, la consanguinidad proyectada del cruce no se puede calcular; esto no equivale a un valor de cero.
- El método del empadre es opcional: monta natural (`NATURAL`) o inseminación artificial (`ARTIFICIAL_INSEMINATION`). Si se desconoce, queda sin especificar, sin valor predeterminado. Las observaciones también son opcionales.

### Estados del ciclo

Solo una hembra activa puede iniciar un ciclo abierto (`MATED` o `PREGNANT`), con un máximo de uno a la vez. La venta o el fallecimiento posterior conserva el ciclo y permite corregirlo y registrar resultados históricos dentro de las fechas conocidas. Se puede registrar directamente un parto histórico (`DELIVERED`) de una hembra inactiva. Un macho puede participar simultáneamente en ciclos de distintas hembras.

Las observaciones de empadre, confirmación y resultado son opcionales. Si se informan, admiten de 1 a 2000 caracteres tras recortar los extremos. Usar `null` para eliminarlas.

| Estado           | Significado                                       | Ciclo   |
| ---------------- | ------------------------------------------------- | ------- |
| `MATED`          | Uno o más empadres, con resultado aún desconocido | Abierto |
| `PREGNANT`       | Gestación confirmada                              | Abierto |
| `NOT_PREGNANT`   | Se confirmó que no hubo gestación                 | Cerrado |
| `PREGNANCY_LOSS` | Pérdida de la gestación                           | Cerrado |
| `DELIVERED`      | Parto registrado                                  | Cerrado |

El primer registro del ciclo puede ser un empadre (`MATED`), una gestación confirmada (`PREGNANT`) o un parto (`DELIVERED`). No es necesario reconstruir etapas anteriores.

### Transiciones del ciclo

El estado cambia mediante acciones explícitas. La edición general del ciclo no permite modificarlo.

| Acción                          | Estado de origen permitido | Estado resultante |
| ------------------------------- | -------------------------- | ----------------- |
| Confirmar gestación             | `MATED`                    | `PREGNANT`        |
| Confirmar ausencia de gestación | `MATED`                    | `NOT_PREGNANT`    |
| Registrar pérdida gestacional   | `MATED` o `PREGNANT`       | `PREGNANCY_LOSS`  |
| Registrar parto                 | `MATED` o `PREGNANT`       | `DELIVERED`       |

Se puede registrar una pérdida o un parto directamente desde `MATED` aunque no se haya registrado la confirmación de gestación. Los estados cerrados no admiten más transiciones.

### Fecha del empadre

Cada empadre requiere una fecha de calendario válida (`YYYY-MM-DD`), como máximo el día actual en UTC. Se admiten registros históricos y varios empadres de la misma hembra en un día. No se exige una edad reproductiva mínima. Si se desconoce la fecha, se puede registrar directamente la gestación o el parto.

Los límites se aplican solo si se conocen las fechas correspondientes y permiten la igualdad:

- **Hembra:** el empadre no puede ser anterior a su nacimiento ni posterior a su venta o fallecimiento.
- **Macho registrado:** el empadre no puede ser anterior a su nacimiento. Solo en monta natural se impide una fecha posterior a su venta o fallecimiento. En inseminación artificial o con método sin especificar, la salida del macho no limita la fecha.

### Confirmación de gestación

Se puede confirmar la gestación de un ciclo en `MATED` o iniciar el ciclo directamente en `PREGNANT` sin empadres registrados. Una vez confirmada la gestación, el ciclo no admite nuevos empadres.

- `confirmationDate` (obligatoria): fecha de confirmación, como máximo el día actual en UTC. Si hay empadres registrados, debe ser igual o posterior al último. No puede preceder al nacimiento conocido de ninguno de los dos reproductores, incluso si no se registraron empadres, ni ser posterior a la venta o fallecimiento de la hembra si se conoce esa fecha.
- `expectedDeliveryDate` (opcional): fecha estimada de parto ingresada manualmente. Debe ser posterior a `confirmationDate`. En el MVP no se calcula a partir de la especie.
- `notes` (opcional): observaciones sobre la confirmación.

### Ausencia de gestación y pérdida gestacional

Ambas acciones requieren la fecha del resultado y admiten observaciones opcionales. Si se conoce la causa de una pérdida, se puede anotar en las observaciones sin elegir una categoría.

La fecha del resultado no puede ser futura (día actual en UTC) ni anterior al último empadre o a la confirmación de gestación, si se registraron. Debe respetar las fechas conocidas de la hembra: se admite desde el día de su nacimiento hasta el de su venta o fallecimiento, inclusive.

El resultado cierra el ciclo en `NOT_PREGNANT` o `PREGNANCY_LOSS` y conserva todo el historial previo. Si la hembra sigue activa, puede iniciar otro ciclo.

### Registro del parto

El parto cierra el ciclo en `DELIVERED` sin exigir fichas individuales de las crías. Se admiten partos múltiples.

- `deliveryDate` (obligatoria): fecha del parto, como máximo el día actual en UTC. Debe ser posterior al último empadre y no anterior a la confirmación de gestación, si se registraron. Debe respetar las fechas conocidas de nacimiento y salida de la madre.
- `liveBirths` (obligatorio): número de crías nacidas vivas.
- `stillbirths`: número de crías nacidas muertas. Si se omite, se usa `0`.
- `notes` (opcional): observaciones sobre el parto.

Ambas cantidades son enteros no negativos. El total se calcula como `liveBirths + stillbirths` y debe ser al menos uno. Un parto en el que todas las crías nacieron muertas también se registra como `DELIVERED`.

### Vinculación de crías con Animal

Después del parto se pueden crear fichas individuales de las crías nacidas vivas o vincular fichas existentes compatibles. El ciclo permanece cerrado. Cada cría puede pertenecer a un solo parto y la cantidad de fichas vinculadas no puede superar `liveBirths`. Las crías nacidas muertas se contabilizan sin exigir una ficha individual.

Al crear una ficha desde el parto, el usuario indica `code`, `sex` y, opcionalmente, `crotal`. La ficha toma `speciesId` de la madre, `motherId` de la hembra del ciclo, `fatherId` del macho registrado en el ciclo (o `null` si no se registró) y `birthDate` de `deliveryDate`. Se aplican las [reglas de genealogía de Animal](ANIMAL_MODULE.md#genealogía-y-correcciones).

#### Fichas existentes

La cría debe pertenecer a la misma cuenta y ser de la misma especie que la madre. Se puede vincular una cría vendida o fallecida después de nacer, siempre que cumpla las reglas de genealogía y cronología de Animal.

- Si faltan la madre o la fecha de nacimiento, se completan con la hembra del ciclo y la fecha del parto. Si falta el padre y el ciclo identifica al macho, se completa también ese dato.
- Si la cría ya tiene padre y el ciclo no identifica al macho, se rechaza la vinculación. El usuario debe registrar primero a ese macho en el ciclo, validando su compatibilidad con las crías ya vinculadas. Después puede volver a vincular la cría. La vinculación nunca asigna automáticamente el macho del ciclo a partir de una ficha.
- Si la madre, la fecha de nacimiento o el padre conocido contradicen los datos del ciclo, se rechaza la vinculación sin modificar la ficha. También se rechaza si la cría ya pertenece a otro parto.

#### Desvinculación

Desvincular una cría elimina únicamente la asociación con el parto. La ficha conserva sus progenitores y fecha de nacimiento, incluso si se completaron al vincularla. Se libera un lugar para otra cría sin modificar `liveBirths` ni `stillbirths`.

### Corrección de ciclos

Se pueden corregir ciclos abiertos y cerrados sin cambiar la hembra ni modificar el estado mediante la edición general. Las correcciones deben conservar la cronología del ciclo y la compatibilidad con las fichas vinculadas.

- Se puede corregir el macho si es compatible con todas las crías vinculadas. Al cambiar el método de un empadre se vuelven a validar las fechas del macho según el método elegido.
- Se pueden corregir las fechas de empadre y de confirmación. La fecha estimada de parto solo se puede editar en `PREGNANT`.
- La fecha del parto solo se puede corregir sin crías vinculadas. `liveBirths` no puede quedar por debajo de la cantidad de crías vinculadas y la suma de nacidos vivos y muertos debe seguir siendo al menos uno.
- Las observaciones se pueden editar en cualquier estado.
- Desde Animal se rechazan cambios de progenitores o fecha de nacimiento que contradigan el parto al que está vinculada la cría.

### Eliminación de ciclos

Se permite eliminar físicamente un ciclo en cualquier estado siempre que no tenga crías vinculadas. Si las tiene, el usuario debe desvincularlas primero. El borrado incluye los empadres y demás registros internos del ciclo. Se conservan las fichas de todos los animales relacionados.

## Evaluación de parentesco y consanguinidad

El ganadero puede evaluar un posible cruce sin crear un ciclo ni registrar un empadre. La consulta es opcional e informativa. Las advertencias de consanguinidad no bloquean el registro de un empadre, incluso si ya ocurrió.

### Alcance y límites de la evaluación

La consulta y el cálculo usan el mismo límite: hasta cinco generaciones de antepasados por animal, contando a los progenitores como primera generación. Se analiza la genealogía disponible aunque esté incompleta. El resultado indica el alcance del análisis y advierte si faltan antecedentes.

- **Parentesco detectado:** se estima el coeficiente de consanguinidad (COI) proyectado para la cría a partir de los vínculos conocidos, aun si faltan padres o abuelos. En genealogías incompletas la estimación puede subestimar la consanguinidad.
- **Sin parentesco detectado:** si no se encuentran vínculos, ambos animales deben tener registrados a sus dos progenitores y a los cuatro abuelos para informar este resultado. El mínimo de dos generaciones completas es un criterio del MVP. No descarta parentesco fuera de la genealogía analizada.
- **Información insuficiente:** si no se detectan vínculos y falta al menos un progenitor o abuelo de cualquiera de los dos animales, el COI proyectado es `null`, no `0 %`.

La respuesta incluye el COI proyectado, el nivel de riesgo, el parentesco identificado, los ancestros comunes, las generaciones analizadas y una advertencia cuando la genealogía está incompleta. El parentesco se identifica a partir de los vínculos registrados, no se deduce del porcentaje de consanguinidad.

### Nivel de riesgo del cruce

| Nivel      | COI proyectado                               |
| ---------- | -------------------------------------------- |
| `LOW`      | Menor que 6,25 %                             |
| `MODERATE` | Desde 6,25 % inclusive hasta menos de 12,5 % |
| `HIGH`     | 12,5 % o más                                 |
| `UNKNOWN`  | `null` por información insuficiente          |

Estos umbrales son orientativos para el MVP y no constituyen límites universales por especie. Ningún nivel garantiza que el cruce sea seguro. La advertencia de genealogía incompleta es independiente del nivel de riesgo. La API devuelve el nivel y la aplicación móvil decide el color.

## Consultas de Reproducción

### Historial y detalle de ciclos

El listado general permite combinar los siguientes filtros dentro de la cuenta autenticada:

| Filtro                 | Criterio                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `animalId`             | Historial del animal como macho o hembra del ciclo. Ser una cría vinculada no cuenta como participación reproductiva. |
| `femaleId`, `maleId`   | Participación del animal en el rol indicado.                                                                          |
| `speciesId`            | Especie de la hembra del ciclo.                                                                                       |
| `status`               | Estado del ciclo.                                                                                                     |
| `startFrom`, `startTo` | Rango de fechas de inicio del ciclo.                                                                                  |

La fecha de inicio es la del primer empadre registrado. Si no hay empadres, se usa la fecha de confirmación de gestación o, en su ausencia, la fecha del parto.

El detalle de un ciclo incluye sus empadres, la información de gestación, el resultado y las crías vinculadas, según lo registrado.

### Próximos partos

La agenda incluye únicamente ciclos en `PREGNANT` de hembras activas con fecha estimada de parto. Incluye fechas vencidas y se ordena por fecha estimada ascendente. Permite filtrar por especie y por rango de fechas estimadas. Las gestaciones sin fecha estimada siguen disponibles en el historial general.

El historial y la agenda utilizan la [paginación compartida](../MODULAR_ARCHITECTURE.md#paginación-compartida) con `limit` y `offset`.

### Consanguinidad

- **Evaluación de un cruce:** consulta el parentesco entre dos animales y el COI proyectado para su posible cría según las [reglas de evaluación](#evaluación-de-parentesco-y-consanguinidad).
- **Consulta individual:** estima el COI de un animal a partir de su propia genealogía registrada.

## Persistencia de Reproducción

El diseño acordado usa tres tablas: `Breeding` para el ciclo, la gestación y su resultado; `Mating` para cada empadre; y `BreedingOffspring` para vincular las crías con el parto. El COI y el nivel de riesgo se calculan bajo demanda con la genealogía disponible en el momento de la consulta. El MVP no conserva evaluaciones genéticas históricas.

Ver los [campos y restricciones acordados](BREEDING_MODULE.md) para la migración del backend.

El [README del backend](../README.md) detalla las rutas activas y la verificación pendiente. El alcance del MVP incluye funcionalidades aún por implementar.
