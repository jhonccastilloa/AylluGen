# Arquitectura de Ayllu

La API es un **monolito modular**. Los siete módulos se ejecutan en un proceso Express y comparten PostgreSQL. Así, registrar un parto, crear una cría y vincularla a su madre puede confirmarse en una sola transacción. La [arquitectura interna de la API](../apps/api/docs/ARCHITECTURE.md) detalla cómo se conectan los módulos.

## Componentes y estado

```text
Móvil previsto (WatermelonDB + SQLite) ── Auth, cuenta y Sync ──┐
                                                               ├─ API ─ PostgreSQL
Web futura ───────────────────────────── Auth, cuenta y REST ──┘
```

| Componente                       | Responsabilidad                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [API](../apps/api/README.md)     | Autentica, limita el acceso a la cuenta, valida los cambios y los confirma en PostgreSQL. Expone REST y Sync.                                    |
| [Core](../packages/core/src)     | Entidades, reglas, casos de uso y puertos. No importa bibliotecas de persistencia ni de presentación.                                            |
| [Shared](../packages/shared/src) | Contrato de campos de especies para Sync y generación de UUID. Ver [entradas públicas](../packages/README.md#entradas-públicas).                 |
| [Móvil](../apps/mobile)          | El refactor está pendiente. El diseño del MVP prevé consultar y guardar en SQLite, ejecutar reglas del core y sincronizar al recuperar conexión. |
| Web                              | Cliente futuro de las operaciones REST. Falta acordar la política de edición simultánea con el móvil.                                            |

## Dos formas de registrar un mismo hecho

Una vacuna programada y aplicada sin conexión puede llegar por Push como una sola fila `COMPLETED` con ambas fechas. Por REST se puede crear la tarea y después completarla. En los dos casos se aplican las [reglas sanitarias](domain/HEALTH.md). El planificador de Push valida el resultado acumulado porque desconoce el orden de las acciones locales.

Las escrituras ganaderas se coordinan por cuenta. Un cambio confirmado por REST aparece en el Pull que cubra su versión y un Push confirmado se puede consultar por REST. Para el intercambio importa la versión del servidor; la hora del dispositivo describe la edición local. Ver [contrato de Sync](sync/SYNC.md) y [persistencia](../apps/api/docs/DATABASE.md).

## Dónde documentar un cambio

- **Producto:** el [MVP](MVP.md) define el alcance. Las reglas sobre una ficha se mantienen en [dominio](domain/), con ejemplos que sirvan tanto al servidor como al cliente.
- **Intercambio de datos:** el [contrato de Sync](sync/SYNC.md) describe las colecciones, la reconciliación y los errores. Los ejemplos JSON se utilizan en las pruebas. Swagger, en `/api-docs`, publica las rutas y los esquemas HTTP de la API en ejecución.
- **Implementación:** cada aplicación mantiene sus instrucciones y decisiones técnicas. Los [paquetes](../packages/README.md) documentan sus entradas públicas y su compilación.

[Volver al índice](../README.md)
