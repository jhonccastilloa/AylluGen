# Cuenta y sesiones

## Propósito y alcance

Cada ganadero consulta y modifica únicamente los datos de su cuenta. El DNI de ocho dígitos es único, inmutable y se trata como texto para conservar ceros iniciales. El `userId` identifica al propietario incluso después de renovar la sesión. La consulta de cuenta está limitada al usuario autenticado.

## Credenciales

El registro comprueba formato y disponibilidad del DNI. Las contraseñas nuevas requieren al menos ocho caracteres, mayúscula, minúscula, número y carácter especial. El límite de **72 bytes UTF-8** se aplica al crear y al verificar contraseñas. Una credencial demasiado larga se rechaza sin truncarla ni normalizarla.

## Operaciones y restricciones

| Operación             | Efecto                                                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Registro              | Crea la cuenta y su primera sesión.                                                                                                                                                                                      |
| Inicio de sesión      | Abre una sesión independiente. El [MVP](../MVP.md) contempla un dispositivo de trabajo por cuenta, aunque haya varias sesiones autenticadas.                                                                             |
| Renovación            | El acceso dura 15 minutos y la renovación 30 días por defecto. Cada renovación consume el token anterior y reinicia el plazo. Si dos solicitudes usan el mismo token, como máximo una tiene éxito. Guardar el nuevo par. |
| Cambio de contraseña  | Requiere la contraseña actual e invalida todas las renovaciones de la cuenta. Se debe iniciar sesión de nuevo.                                                                                                           |
| Cierre en el servidor | Invalida solo la renovación enviada. Repetir la solicitud es seguro.                                                                                                                                                     |

Los tokens de acceso ya emitidos siguen vigentes hasta su vencimiento. El cierre en el servidor y el borrado de datos locales son acciones distintas.

## Vencimiento de la sesión sin conexión

Después de autenticarse y completar la descarga inicial, el ganadero puede trabajar localmente por tiempo indefinido, aunque venzan ambos tokens. Si la sesión no se puede renovar al recuperar la conexión, la aplicación solicita DNI y contraseña. Solo se reanuda la sincronización con el mismo `userId`. Un fallo de autenticación o una cuenta distinta conservan el trabajo pendiente sin enviarlo.

## Cierre de sesión voluntario

| Situación del dispositivo       | Acción requerida                                                                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cambios pendientes y conexión   | Sincronizar, incluidas las eliminaciones. Si falla o queda trabajo sin confirmar, conservar los datos, informar y permitir reintentar.                                                                     |
| Cambios pendientes sin conexión | Impedir el cierre y explicar que se necesita conexión para guardar los cambios en el servidor. Se puede seguir trabajando.                                                                                 |
| Sin pendientes                  | Permitir el cierre. Con conexión, solicitar la revocación al servidor. Sin conexión, el servidor no recibe esa solicitud. Al cerrar localmente, retirar credenciales y datos de la cuenta del dispositivo. |

Cerrar la aplicación o dejar que venzan los tokens no equivale a cerrar sesión. Tras un cierre voluntario se necesita conexión para volver a entrar y descargar la cuenta.

## Ejemplo

Si una vacuna se registró sin cobertura y venció la sesión, la aplicación conserva la intervención. El ganadero vuelve a autenticarse con la misma cuenta, sincroniza y puede cerrar sesión cuando el servidor confirma todos los cambios.

[Sincronización](../sync/SYNC.md) · [Seguridad y persistencia](../../apps/api/docs/DATABASE.md#cuentas-y-sesiones) · [Índice general](../../README.md)
