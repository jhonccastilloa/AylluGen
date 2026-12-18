# Ayllu

Ayllu permite a pequeños y medianos ganaderos llevar la ficha, la genealogía, el historial sanitario y el ciclo reproductivo de cada animal, incluso cuando trabajan sin cobertura.

## Por dónde empezar

| Quiero…                                                    | Referencia                                                                                                                                                     |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entender qué incluye la primera versión                    | [Alcance del MVP](docs/MVP.md)                                                                                                                                 |
| Ubicar la API, el cliente móvil y los paquetes compartidos | [Arquitectura de Ayllu](docs/ARCHITECTURE.md)                                                                                                                  |
| Ejecutar el backend                                        | [Preparación y ejecución](apps/api/README.md#preparación-y-ejecución)                                                                                          |
| Integrar la sincronización                                 | [Contrato v1](docs/sync/SYNC.md) · [Pull](docs/sync/examples/sync-pull.json) · [Push](docs/sync/examples/sync-push.json)                                       |
| Modificar el servidor                                      | [Arquitectura de la API](apps/api/docs/ARCHITECTURE.md) · [PostgreSQL](apps/api/docs/DATABASE.md) · [OpenAPI](apps/api/docs/ARCHITECTURE.md#openapi-y-swagger) |
| Verificar un cambio                                        | [Paquetes compartidos](packages/README.md) · [Pruebas del backend](apps/api/docs/TESTING.md)                                                                   |

## Reglas de negocio

- [Cuenta y sesiones](docs/domain/AUTH_USER.md): acceso, renovación y cierre con trabajo pendiente.
- [Especies](docs/domain/SPECIES.md): catálogo propio y nombres únicos por cuenta.
- [Animales](docs/domain/ANIMAL.md): identificación, progenitores, venta, fallecimiento y eliminación.
- [Salud](docs/domain/HEALTH.md): intervenciones, tareas pendientes e historial sanitario.
- [Reproducción](docs/domain/BREEDING.md): empadres, gestaciones, partos, crías y consanguinidad.

Por ejemplo, para saber si se puede cambiar la fecha de nacimiento de una cría, consulta [genealogía y correcciones](docs/domain/ANIMAL.md#genealogía-y-correcciones). Si también se corrigió el parto sin conexión, consulta [cómo se valida el envío completo](docs/sync/SYNC.md#reproducción-en-push).
