# Preparación del entorno móvil

## Instalación

Usar Node.js 22 y pnpm. Desde la raíz del monorepo, instalar las dependencias y compilar los [paquetes compartidos](../../packages/README.md):

```sh
pnpm install --frozen-lockfile
pnpm build:shared
cd apps/mobile
pnpm start
```

Dejar Metro activo. Ejecutar los siguientes comandos en otra terminal desde `apps/mobile`. Antes de probar escrituras, configurar una API de pruebas aislada en [env.ts](src/core/config/env.ts): debug y release usan la misma URL.

## Android

Instalar JDK 17, Android SDK 36, Build Tools 36.0.0 y el NDK indicado en [build.gradle](android/build.gradle). Iniciar un emulador o conectar un dispositivo con depuración USB.

Para instalar y ejecutar la variante de desarrollo **debug**:

```sh
pnpm exec react-native run-android --mode=developmentDebug --appId=com.ayllugen.dev
```

Para generar el APK sin instalarlo, desde PowerShell:

```powershell
.\android\gradlew.bat -p android :app:assembleDevelopmentDebug --console=plain
```

El APK se genera en `android/app/build/outputs/apk/development/debug/app-development-debug.apk`.

**Release:** `pnpm run android` ejecuta `developmentRelease` y requiere la [firma configurada en Gradle](android/app/build.gradle). Para actualizar instalaciones existentes, usar la clave autorizada y mantenerla fuera de Git.

## iOS

En macOS, instalar Xcode, Ruby y Bundler. Usar el [Gemfile](Gemfile) del móvil para instalar CocoaPods y las dependencias del [Podfile](ios/Podfile):

```sh
bundle install
cd ios
bundle exec pod install
cd ..
pnpm run ios
```

## Verificación

```sh
pnpm test --runInBand
pnpm exec tsc --noEmit
pnpm lint
```

Las pruebas de Sync usan Loki en memoria y HTTP simulado. Para el [refactor móvil](README.md), verificar los [escenarios con SQLite](../../docs/sync/SYNC.md#pruebas-pendientes-del-refactor-móvil) en un dispositivo. Probar también el modo avión, el reinicio con cambios pendientes y el cambio de cuenta durante una renovación de sesión.

Reservar [Fastlane](deploy/fastlane/fastlane_setup.md) para distribución autorizada: sus tareas pueden publicar compilaciones y hacer commit y push.
