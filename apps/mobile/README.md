# Ayllu — aplicación móvil

**Refactor pendiente.** La aplicación actual usa un protocolo de sincronización anterior y todavía no es compatible con la API del MVP.

El cliente usa React Native y TypeScript, WatermelonDB con SQLite para los datos locales, Zustand para el estado de la interfaz y MMKV para la sesión y las preferencias. Ver [dependencias](package.json).

## Desarrollo

- [Preparar el entorno Android o iOS](README_SETUP.md). Antes de probar escrituras, revisar [la URL de la API](src/core/config/env.ts): debug y release apuntan al mismo servidor.
- [Consultar la arquitectura de Ayllu](../../docs/ARCHITECTURE.md) y el [alcance del trabajo sin conexión](../../docs/MVP.md#alcance-del-trabajo-sin-conexión).
- [Integrar el contrato de Sync v1](../../docs/sync/SYNC.md) y [verificar la reconciliación en SQLite](../../docs/sync/SYNC.md#pruebas-pendientes-del-refactor-móvil).

Si falla la sincronización, conservar la base local de cada cuenta y sus cambios pendientes. No borrar el almacenamiento ni reinstalar la aplicación para resolver el fallo.

[Backend](../api/README.md) · [Fastlane](deploy/fastlane/fastlane_setup.md) · [Instrucciones para agentes](AGENTS.md)
