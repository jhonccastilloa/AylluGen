# Ayllu — alcance de la primera versión

La primera versión se dirige a pequeños y medianos ganaderos que crían una o varias especies. Cada animal tiene una ficha e historial propios. Quedan fuera los grupos y lotes.

Para [evaluar el rendimiento de la sincronización](sync/SYNC.md#capacidad-de-push) se estima un uso habitual de hasta 100 animales por cuenta, sumando todas las especies. Es una referencia de capacidad, sin límite de registro. El historial y los cambios pendientes pueden superar esa cantidad.

## Funcionalidades

- [Cuenta y acceso](domain/AUTH_USER.md) con DNI y contraseña.
- [Especies](domain/SPECIES.md) y [animales](domain/ANIMAL.md): catálogo por cuenta, identificación individual, genealogía y cambios de estado.
- [Salud](domain/HEALTH.md): historial y agenda de intervenciones.
- [Reproducción](domain/BREEDING.md): empadres, gestación, partos, crías, evaluación de cruces y consanguinidad.

## Límites del MVP

La gestión de producción queda fuera del alcance. El MVP se inicia con una base PostgreSQL vacía y UUID estándar. Los registros de prueba anteriores no se importan. El diseño del cliente móvil se regirá por el [contrato de Sync](sync/SYNC.md); su refactor está pendiente.

Se mantienen las operaciones REST para la futura aplicación web. Antes de habilitar la edición web se debe definir cómo resolver cambios simultáneos de una misma ficha entre la web y el móvil. Ver [arquitectura de Ayllu](ARCHITECTURE.md).

## Alcance del trabajo sin conexión

La primera versión contempla un dispositivo de trabajo por cuenta. Queda fuera del MVP combinar cambios realizados sin conexión desde varios dispositivos de la misma cuenta. Este alcance no limita las sesiones de autenticación.

Tras el primer inicio de sesión y la descarga inicial de los datos de la cuenta, el ganadero debe poder realizar todas las operaciones ganaderas sin internet. La aplicación consulta y guarda los datos en el dispositivo y sincroniza los cambios al recuperar la conexión.

- **Sin conexión:** gestionar especies y animales, consultar genealogías, calcular la consanguinidad, registrar intervenciones sanitarias y ciclos reproductivos, vincular crías y consultar las agendas de salud y partos.
- **Con conexión:** registrar la cuenta, iniciar o renovar la sesión del servidor, cambiar la contraseña, realizar la descarga inicial y sincronizar los cambios.

Por ejemplo, si el ganadero registra un parto y sus crías sin cobertura, debe poder cerrar y volver a abrir la aplicación y consultar las fichas y su genealogía antes de sincronizar.

### Descarga inicial y sincronización incremental

La descarga inicial incluye todo el historial ganadero de la cuenta, sin límite de antigüedad: especies, animales activos, vendidos y fallecidos, vínculos genealógicos, intervenciones sanitarias, ciclos reproductivos, empadres y vínculos de crías. El dispositivo calcula la consanguinidad a partir de la genealogía local mediante `packages/core`. Los resultados se calculan bajo demanda y no se sincronizan.

Después de la descarga inicial, el dispositivo descarga los cambios posteriores al último Pull completado y envía los cambios locales pendientes de confirmación.

### Interrupciones y reintentos

La descarga inicial debe completarse antes de habilitar la gestión ganadera. Las sincronizaciones posteriores permiten seguir trabajando. Ante una interrupción se conserva el trabajo sin confirmar y se reintenta desde la última descarga aplicada. El MVP no contempla reanudación por bloques.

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
- Antes de cerrar sesión se aplica la [política de cierre voluntario](domain/AUTH_USER.md#cierre-de-sesión-voluntario). El MVP no requiere sincronización periódica con la aplicación cerrada.

El indicador muestra **Sincronizado** cuando el servidor ha confirmado todos los cambios, **Sincronizando** durante un intento, **Cambios pendientes** cuando quedan cambios por enviar o **Error de sincronización** si falla un intento. La falta de cobertura por sí sola no se considera un error.

El [vencimiento de la sesión](domain/AUTH_USER.md#vencimiento-de-la-sesión-sin-conexión) no interrumpe el trabajo local. Si la sesión no se puede renovar, el ganadero debe volver a autenticarse con la misma cuenta antes de enviar los cambios.

[Índice general](../README.md)
