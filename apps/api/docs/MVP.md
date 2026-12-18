# Ayllu — alcance del backend para la primera versión

La primera versión se dirige a pequeños y medianos ganaderos que crían una o varias especies. Cada animal tiene una ficha e historial propios. Quedan fuera los grupos y lotes.

Para [evaluar el rendimiento de la sincronización](BACKEND_AUDIT.md#a6-medición-con-trabajo-acumulado-del-mvp) se estima un uso habitual de hasta 100 animales por cuenta, sumando todas las especies. Es una referencia de capacidad, sin límite de registro. El historial y los cambios pendientes pueden superar esa cantidad.

Primero se define el contrato de sincronización del backend a partir de las reglas de Ayllu y del protocolo público de WatermelonDB. La aplicación móvil se refactorizará por completo en una etapa posterior para consumir ese contrato. Su implementación actual no impone requisitos de compatibilidad.

Se conservan las operaciones REST de gestión ganadera para la futura aplicación web. El móvil trabajará con su base local y enviará los cambios mediante Sync. Ambas vías comparten reglas de negocio, bloqueo por cuenta y seguimiento de cambios en PostgreSQL. Antes de habilitar la edición web habrá que definir cómo resolver ediciones simultáneas de una misma ficha entre la web y el móvil.

El MVP comienza con una base PostgreSQL nueva. Las cuentas y fichas del entorno anterior son datos de prueba y quedan fuera de la carga inicial. REST y Sync exigen UUID estándar para identificar y relacionar los registros. Esta decisión se aplica al arranque del MVP; el historial de cada cuenta creada a partir de entonces se incluye en su primera descarga.

## Funcionalidades acordadas

- **Cuenta y acceso:** [DNI y contraseña](AUTH_USER_MODULE.md), acceso de 15 minutos y renovación de 30 días desde la última emisión.
- **Gestión del ganado:** administrar el [catálogo de especies](SPECIES_MODULE.md) de la cuenta, identificar cada animal, consultar su ficha y registrar cambios en su ciclo de vida. Ver [Animal](ANIMAL_MODULE.md).
- **Genealogía y consanguinidad:** consultar progenitores y descendientes y evaluar el parentesco antes de un cruce.
- **Salud:** registrar intervenciones por animal, consultar su historial y gestionar la agenda sanitaria. Ver [Salud](HEALTH_MODULE.md).
- **Reproducción:** llevar el historial individual del ciclo reproductivo, desde el empadre hasta el parto o la pérdida gestacional.

## Alcance del trabajo sin conexión

La primera versión contempla un dispositivo de trabajo por cuenta. Queda fuera del MVP combinar cambios realizados sin conexión desde varios dispositivos de la misma cuenta. Este alcance no limita las sesiones de autenticación.

Tras el primer inicio de sesión y la descarga inicial de los datos de la cuenta, el ganadero debe poder realizar todas las operaciones ganaderas sin internet. La aplicación consulta y guarda los datos en el dispositivo y sincroniza los cambios al recuperar la conexión.

- **Sin conexión:** gestionar especies y animales, consultar genealogías, calcular la consanguinidad, registrar intervenciones sanitarias y ciclos reproductivos, vincular crías y consultar las agendas de salud y partos.
- **Con conexión:** registrar la cuenta, iniciar o renovar la sesión del servidor, cambiar la contraseña, realizar la descarga inicial y sincronizar los cambios.

Por ejemplo, si el ganadero registra un parto y sus crías sin cobertura, debe poder cerrar y volver a abrir la aplicación y consultar las fichas y su genealogía antes de sincronizar.

### Descarga inicial y sincronización incremental

La descarga inicial incluye todo el historial ganadero de la cuenta, sin límite de antigüedad: especies, animales activos, vendidos y fallecidos, vínculos genealógicos, intervenciones sanitarias, ciclos reproductivos, empadres y vínculos de crías. El dispositivo calcula la consanguinidad a partir de la genealogía local mediante `packages/core`. Los resultados se calculan bajo demanda y no se sincronizan.

Después de la descarga inicial, el dispositivo descarga los cambios posteriores al último Pull completado y envía los cambios locales pendientes de confirmación.

### Sincronización por registros con WatermelonDB

La primera versión adopta el [protocolo estándar de WatermelonDB](https://watermelondb.dev/docs/Sync/Backend). El [contrato de datos de Ayllu](SYNC_MODULE.md#contrato-de-datos-v1) define las seis colecciones y sus campos. Cada registro conserva su UUID entre el dispositivo y el servidor. El backend identifica la cuenta por el token de acceso. La sincronización tiene dos fases, en este orden:

1. **Pull (`pullChanges`):** el servidor recibe `lastPulledAt`, `schemaVersion` y `migration`. Devuelve `{ changes, timestamp }` con una vista coherente de los cambios de la cuenta y una marca de versión del servidor. Si `lastPulledAt` es `null` o `0`, devuelve todos los registros de la cuenta, incluidos los animales vendidos o fallecidos. WatermelonDB guarda la nueva marca al aplicar la descarga completa.
2. **Push (`pushChanges`):** si hay cambios locales, el dispositivo envía `{ changes, lastPulledAt }` usando la marca del Pull recién completado. El servidor valida y guarda todo el envío en una sola transacción. Solo confirma el éxito después de completar la transacción.

Pull entrega las altas y ediciones juntas en `updated`, con `created` vacío. El cliente activa [`sendCreatedAsUpdated: true`](SYNC_MODULE.md#reconciliación-con-watermelondb) para que la descarga de un alta propia respete una eliminación local pendiente. Push admite tanto `created` como `updated`. En ambas fases, `deleted` contiene los identificadores eliminados. Solo Pull actualiza la marca del dispositivo.

Las acciones intermedias no se transmiten como comandos. Por ejemplo, una vacuna programada y completada antes de sincronizar puede llegar como un único registro `COMPLETED` con las fechas programada y realizada. El backend verifica la propiedad, las reglas de `packages/core`, las relaciones y la compatibilidad con el estado previo. El contrato de sincronización debe contemplar los cambios de estado válidos acumulados sin conexión.

Una programación, reprogramación o apertura de ciclo puede preceder a la venta o al fallecimiento en el mismo periodo sin conexión. Se admite si el animal estaba activo, queda activo o se registró en ese envío, respetando la cronología. Si ya estaba inactivo y sigue inactivo, no se admite esa operación. Esto no impide registrar hechos históricos permitidos. Ver [reglas de Push](SYNC_MODULE.md#reglas-que-dependen-de-varias-filas).

### Interrupciones y reintentos

Si se pierde la conexión o se cierra la aplicación, se conserva el trabajo local sin confirmar. El [cliente estándar](https://watermelondb.dev/docs/Sync/Frontend) recibe todos los cambios del intervalo en una sola respuesta lógica. Una descarga interrumpida se reintenta desde la última marca guardada, sin reanudación por bloques en el MVP. Una descarga completada conserva su marca aunque falle el envío posterior.

- **Descarga inicial:** las funciones ganaderas se habilitan al completar la descarga de la cuenta. Así se evita consultar historiales o calcular parentescos con datos descargados parcialmente.
- **Sincronizaciones posteriores:** el ganadero puede seguir trabajando con sus datos locales durante la transferencia y ante interrupciones. Los cambios nuevos permanecen pendientes hasta que el servidor confirme su recepción.

### Confirmación y errores del Push

- **Respuesta perdida:** si el servidor guardó los cambios pero el dispositivo no recibió la confirmación, el reintento no debe duplicar registros.
- **Conflicto de versión:** si un registro enviado cambió en el servidor después del Pull, el servidor rechaza el envío completo. El siguiente intento empieza con otro Pull.
- **Error de negocio:** si un registro incumple una regla, se revierte todo el Push. El servidor identifica el registro y el motivo para que el ganadero pueda corregirlo. Los cambios locales se conservan y siguen pendientes para el cierre de sesión.

Por ejemplo, si se envían diez animales y uno tiene un código duplicado, el servidor no guarda ninguno de los diez en ese intento. El ganadero corrige únicamente el código indicado y vuelve a sincronizar los cambios pendientes.

### Sincronización automática y manual

La aplicación guarda cada cambio en el dispositivo antes de intentar enviarlo. El ganadero puede seguir trabajando mientras se sincronizan los datos.

- Con conexión, la aplicación sincroniza al abrirse, al recuperar la conectividad y después de guardar altas, modificaciones o eliminaciones.
- La acción **Sincronizar** permite solicitar un intento inmediato. Si no hay conexión, los cambios quedan pendientes.
- Si el envío falla por un problema de conexión o se interrumpe, la aplicación conserva los cambios sin confirmar y reintenta automáticamente al recuperar la conexión o al volver a abrirse. Los errores de negocio requieren corregir el dato antes de reenviarlo.
- Antes de cerrar sesión se aplica la [política de cierre voluntario](#cierre-de-sesión-voluntario). El MVP no requiere sincronización periódica con la aplicación cerrada.

El indicador muestra **Sincronizado** cuando el servidor ha confirmado todos los cambios, **Sincronizando** durante un intento, **Cambios pendientes** cuando quedan cambios por enviar o **Error de sincronización** si falla un intento. La falta de cobertura por sí sola no se considera un error.

### Vencimiento de la sesión sin conexión

En el dispositivo previamente autenticado y con la descarga inicial completa, el ganadero puede seguir consultando y modificando sus datos sin límite de tiempo, aunque venzan ambos tokens. El vencimiento no bloquea el trabajo local ni elimina los cambios pendientes.

Al recuperar la conexión, si la sesión ya no puede renovarse, la aplicación solicita DNI y contraseña. La sincronización se reanuda únicamente al autenticar la misma cuenta (`userId`) que generó los cambios. Si la autenticación falla o corresponde a otra cuenta, los cambios se conservan pendientes y no se envían.

### Cierre de sesión voluntario

- **Con cambios pendientes y conexión:** sincronizar antes de cerrar sesión. Solo continuar cuando el servidor haya confirmado todos los cambios, incluidas las eliminaciones. Si la sincronización falla o queda incompleta, conservar los datos, informar al ganadero y permitirle reintentar.
- **Con cambios pendientes y sin conexión:** impedir el cierre de sesión y explicar que debe conectarse para guardar los cambios en el servidor. El ganadero puede seguir trabajando sin conexión.
- **Sin cambios pendientes:** permitir el cierre incluso sin conexión. Si hay conexión, solicitar el cierre de la sesión al servidor. Al cerrar localmente, eliminar las credenciales y los datos de la cuenta del dispositivo.

El siguiente inicio de sesión requiere conexión para descargar los datos de la cuenta autenticada. Cerrar la aplicación o dejar que venzan los tokens no equivale a cerrar sesión voluntariamente.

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

Se permite eliminar físicamente un ciclo en cualquier estado siempre que no tenga crías vinculadas. Si las tiene, el usuario debe desvincularlas primero. Los empadres se pueden corregir, pero solo se eliminan al borrar su ciclo. Se conservan las fichas de todos los animales relacionados.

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

El [README del backend](../README.md) detalla las rutas activas y cómo verificarlas.
