# Paquetes compartidos

`@ayllugen/core` reúne el dominio, los puertos y los casos de uso de Animal, Auth, Breeding, Health, Species, Sync y User. No depende de las aplicaciones, de Prisma ni de bibliotecas externas. `@ayllugen/shared` contiene el contrato de campos de especies para sincronización y el generador UUID multiplataforma. Los esquemas de alta y edición REST pertenecen al [adaptador HTTP de especies](../apps/api/src/modules/specie/presentation/http/specieSchema.ts).

## Compilación y verificación

Desde la raíz del monorepo:

```sh
pnpm install --frozen-lockfile
pnpm build:shared
pnpm test:shared
pnpm watch:shared
```

Los dos paquetes generan CommonJS y declaraciones TypeScript en `dist`. La compilación utiliza `tsconfig.packages.json` y `tsconfig.packages.base.json`. Las aplicaciones conservan su propia configuración.

Al eliminar o renombrar archivos fuente, detener `watch:shared`, limpiar `packages/core/dist` y `packages/shared/dist` y ejecutar `pnpm build:shared`. La compilación incremental puede conservar archivos `.js` y `.d.ts` antiguos que siguen siendo importables por las subrutas públicas.

## Entradas públicas

```ts
import { CreateSpecieUseCase } from "@ayllugen/core/species/application/use-cases/index";
import { SpecieEntity } from "@ayllugen/core/species/domain/entities/SpecieEntity";
import type { ISpecieRepository } from "@ayllugen/core/species/domain/ports/SpecieRepository";
import { DomainError } from "@ayllugen/core/errors/domain";
import { UuidIdGenerator } from "@ayllugen/shared/ids/uuid";
```

Usar las subrutas de `exports`, sin importar la raíz del paquete ni `dist`. Mantener `typesVersions` alineado para la resolución de tipos. Los índices de `application/use-cases` agrupan las operaciones de cada módulo para composición. Dentro del core, importar los archivos concretos mediante rutas relativas y usar `import type` para los contratos.

## Pruebas

Desde la raíz, `pnpm test:shared` compila los paquetes y ejecuta todas estas pruebas sin PostgreSQL:

- [Core](core/tests): Jest y TypeScript para las entidades, reglas de negocio y casos de uso. `pnpm test:core` ejecuta solo estas pruebas; `pnpm test:core breeding-pedigree` filtra por archivo. Para revisar los tipos, ejecutar `pnpm exec tsc -p packages/core/tsconfig.test.json` tras compilar.
- [Shared](shared/tests): `node:test` para los contratos compartidos, como los campos de especies durante la sincronización.
- [Paquetes](../tests/packages.test.cjs): `node:test` para la independencia del dominio y la resolución de entradas públicas y tipos desde las aplicaciones.

Los [repositorios en memoria](../tests/helpers) se comparten con las [pruebas HTTP](../apps/api/docs/TESTING.md). Por ejemplo, Core verifica que al corregir la fecha de nacimiento no se pueda situar el nacimiento después de una vacunación ya registrada. La API verifica cómo se comunica ese error por HTTP.
