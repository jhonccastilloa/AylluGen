# Fastlane — distribución móvil

**La configuración está pendiente de validación.** Las dos tareas `beta` del [Fastfile](Fastfile) distribuyen compilaciones, modifican versiones y ejecutan **commit y push**. Requieren autorización de distribución. Para probar la aplicación en desarrollo, seguir la [guía del entorno móvil](../../README_SETUP.md).

## Tareas y credenciales

- `android beta`: compila en modo release y distribuye a testers mediante Firebase App Distribution. Requiere la clave de firma autorizada, `FIREBASE_APP_ID` y `FIREBASE_TOKEN`.
- `ios beta`: sube la compilación a TestFlight y notifica a Teams mediante `TEAMS_WEBHOOK_URL`. Requiere macOS, firma y acceso a App Store Connect.

Mantener las claves y los tokens fuera de Git. Para instalar las dependencias de Fastlane, ejecutar `bundle install` desde `apps/mobile/deploy` con su [Gemfile](../Gemfile).

## Antes de distribuir

- Revisar las rutas relativas a `Dir.pwd` y confirmar el entorno de destino en [env.ts](../../src/core/config/env.ts). El Fastfile aún apunta a `app/core/Constants.ts`.
- En Android, comprobar que Gradle genere el artefacto `productionRelease` esperado: la tarea `assemble` no especifica la variante de producto.
- En iOS, corregir las referencias a `DigitalBank` y `Desarrollo` y verificar el proyecto, el workspace y el esquema de Xcode.
