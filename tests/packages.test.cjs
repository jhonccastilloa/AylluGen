const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { execFileSync } = require("node:child_process");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const readJson = (file) =>
  JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const walk = (directory) =>
  fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? walk(path.join(directory, entry.name))
        : [path.join(directory, entry.name)],
    );

test("shared packages have one root toolchain and no module-level configuration", () => {
  assert.ok(readJson("package.json").devDependencies.typescript);
  for (const name of ["core", "shared"]) {
    const manifest = readJson(`packages/${name}/package.json`);
    assert.equal(manifest.name, `@ayllugen/${name}`);
    assert.equal(manifest.devDependencies, undefined);
    assert.equal(manifest.scripts, undefined);
    const config = readJson(`packages/${name}/tsconfig.json`);
    assert.equal(config.extends, "../../tsconfig.packages.base.json");
    assert.equal(config.compilerOptions.rootDir, "src");
    assert.equal(config.compilerOptions.outDir, "dist");
    assert.equal(
      fs.existsSync(path.join(root, `packages/${name}/.gitignore`)),
      false,
    );
  }
  for (const file of walk(path.join(root, "packages/core/src"))) {
    assert.doesNotMatch(
      path.basename(file),
      /^(?:package\.json|tsconfig.*\.json|\.gitignore)$/,
    );
  }
  assert.deepEqual(readJson("tsconfig.packages.json").references, [
    { path: "./packages/core" },
    { path: "./packages/shared" },
  ]);
  assert.deepEqual(readJson("packages/shared/tsconfig.json").references, []);
});

test("all core source imports stay within core, without runtime libraries", () => {
  const manifest = readJson("packages/core/package.json");
  for (const field of [
    "dependencies",
    "peerDependencies",
    "optionalDependencies",
  ])
    assert.deepEqual(manifest[field] ?? {}, {});
  const sourceRoot = path.join(root, "packages/core/src");
  const checkImport = (specifier, file) => {
    assert.ok(
      specifier.startsWith("."),
      `${file}: external dependency ${specifier}`,
    );
    const resolved = path.resolve(path.dirname(file), specifier);
    assert.ok(
      resolved.startsWith(sourceRoot + path.sep),
      `${file}: escapes the core boundary`,
    );
  };
  for (const file of walk(sourceRoot).filter((file) => file.endsWith(".ts"))) {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const visit = (node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier
      )
        checkImport(node.moduleSpecifier.text, file);
      if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference)
      )
        checkImport(node.moduleReference.expression.text, file);
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      ) {
        assert.equal(
          node.arguments.length,
          1,
          `${file}: indirect imports are not allowed`,
        );
        assert.ok(
          ts.isStringLiteral(node.arguments[0]),
          `${file}: dynamic imports must be static`,
        );
        checkImport(node.arguments[0].text, file);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
});

test("apps resolve core entries and shared public files", () => {
  const api = createRequire(path.join(root, "apps/api/package.json"));
  const mobile = createRequire(path.join(root, "apps/mobile/package.json"));
  for (const [entry, name] of Object.entries({
    "species/domain/entities/SpecieEntity": "SpecieEntity",
    "species/application/use-cases/index": "CreateSpecieUseCase",
    "animal/application/use-cases/index": "CreateAnimalUseCase",
    "health/application/use-cases/index": "CreateHealthUseCase",
    "breeding/application/use-cases/index": "CreateBreedingUseCase",
    "auth/application/use-cases/index": "RegisterUseCase",
    "user/application/use-cases/index": "GetMyAccountUseCase",
    "errors/domain": "DomainError",
  })) {
    const specifier = `@ayllugen/core/${entry}`;
    assert.equal(typeof api(specifier)[name], "function", name);
    assert.equal(api(specifier)[name], mobile(specifier)[name]);
  }
  for (const consumer of [api, mobile]) {
    assert.equal(
      typeof consumer("@ayllugen/shared/contracts/species").speciesFieldsSchema
        .parse,
      "function",
    );
    assert.equal(
      typeof consumer("@ayllugen/shared/ids/uuid").UuidIdGenerator,
      "function",
    );
    for (const specifier of [
      "@ayllugen/core",
      "@ayllugen/shared",
      "@ayllugen/core/species",
      "@ayllugen/core/dist/species/domain/entities/SpecieEntity",
      "@ayllugen/shared/dist/contracts/species",
    ]) {
      assert.throws(
        () => consumer(specifier),
        { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" },
        specifier,
      );
    }
  }
  assert.deepEqual(readJson("packages/shared/package.json").dependencies, {
    uuid: "^11.1.0",
    zod: "^4.3.6",
  });
});

test("subpath exports and TypeScript declarations agree for both app resolvers", () => {
  for (const name of ["core", "shared"]) {
    const manifest = readJson(`packages/${name}/package.json`);
    const entries = Object.keys(manifest.exports);
    assert.deepEqual(
      Object.keys(manifest.typesVersions["*"]).sort(),
      entries.map((entry) => entry.slice(2)).sort(),
    );
    assert.equal(manifest.main, undefined);
    assert.equal(manifest.types, undefined);
    for (const entry of ["src/index.ts", "dist/index.js", "dist/index.d.ts"])
      assert.equal(
        fs.existsSync(path.join(root, `packages/${name}`, entry)),
        false,
      );
    for (const entry of entries) {
      const source = path.join(
        root,
        `packages/${name}/src`,
        entry.slice(2, -1),
      );
      const matches = entry.endsWith("/*")
        ? walk(source)
            .filter((file) => file.endsWith(".ts"))
            .map((file) =>
              path
                .relative(source, file)
                .split(path.sep)
                .join("/")
                .slice(0, -3),
            )
        : [""];
      assert.ok(matches.length, entry);
      for (const match of matches) {
        const subpath = entry.slice(2).replace("*", match);
        const expected = path.join(
          root,
          `packages/${name}`,
          manifest.exports[entry].types.replace("*", match),
        );
        for (const options of [
          {
            moduleResolution: ts.ModuleResolutionKind.Node10,
            module: ts.ModuleKind.CommonJS,
          },
          {
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            module: ts.ModuleKind.ESNext,
          },
        ]) {
          for (const app of ["api", "mobile"]) {
            const resolved = ts.resolveModuleName(
              `@ayllugen/${name}/${subpath}`,
              path.join(root, `apps/${app}/src/__resolution_check__.ts`),
              options,
              ts.sys,
            ).resolvedModule;
            assert.ok(resolved, `${name}/${subpath} in ${app}`);
            assert.equal(
              fs.realpathSync(resolved.resolvedFileName),
              fs.realpathSync(expected),
            );
          }
        }
      }
    }
  }
});

test("only application use cases have public indexes; internal imports stay concrete", () => {
  for (const name of ["core", "shared"]) {
    for (const file of walk(path.join(root, `packages/${name}/src`)).filter(
      (file) => file.endsWith(".ts"),
    )) {
      const index = path.basename(file) === "index.ts";
      if (index)
        assert.ok(
          file.endsWith(path.join("application", "use-cases", "index.ts")),
          file,
        );
      const code = ts.createSourceFile(
        file,
        fs.readFileSync(file, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      for (const node of code.statements) {
        if (ts.isExportDeclaration(node) && !node.isTypeOnly)
          assert.ok(index, file);
        if (
          ts.isImportDeclaration(node) &&
          node.moduleSpecifier &&
          node.moduleSpecifier.text.startsWith(".")
        ) {
          const target = path.resolve(
            path.dirname(file),
            node.moduleSpecifier.text,
          );
          assert.ok(
            fs.existsSync(target + ".ts"),
            `${file}: import concrete source files`,
          );
          assert.notEqual(
            path.basename(target),
            "index",
            `${file}: do not import a barrel`,
          );
        }
      }
    }
  }
});

const loadedCoreModules = (specifier) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        "-e",
        `
  const path = require('node:path');
  const { createRequire } = require('node:module');
  const consumer = createRequire(path.resolve('apps/api/package.json'));
  consumer(process.argv[1]);
  process.stdout.write(JSON.stringify(Object.keys(require.cache)
    .map(file => path.relative(process.cwd(), file).split(path.sep).join('/'))
    .filter(file => file.startsWith('packages/core/dist/'))));
`,
        specifier,
      ],
      { cwd: root, encoding: "utf8" },
    ),
  );

test("domain entities and shared contracts load no application use cases", () => {
  for (const specifier of [
    "@ayllugen/core/species/domain/entities/SpecieEntity",
    "@ayllugen/shared/contracts/species",
  ]) {
    const loaded = loadedCoreModules(specifier);
    assert.ok(
      loaded.every((file) => !file.includes("/application/")),
      loaded.join("\n"),
    );
    if (specifier === "@ayllugen/shared/contracts/species")
      assert.deepEqual(
        loaded,
        [],
        "Zod contracts must not load core at runtime",
      );
  }
});

test("loading CreateSpecieUseCase loads only its dependencies, not other use cases or type stubs", () => {
  const loaded = loadedCoreModules(
    "@ayllugen/core/species/application/use-cases/CreateSpecieUseCase",
  );
  for (const file of loaded)
    assert.doesNotMatch(
      file,
      /\/ports\/|\/domain\/types\/|\/inputs\.js$|\/index\.js$/,
    );
  assert.deepEqual(
    loaded.filter((file) => file.includes("/application/use-cases/")).sort(),
    ["packages/core/dist/species/application/use-cases/CreateSpecieUseCase.js"],
  );
});

test("type-only consumers emit no runtime imports", () => {
  const source = `
    import type { ICreateSpecieProps } from '@ayllugen/core/species/domain/entities/SpecieEntity';
    import type { SpecieErrorCode } from '@ayllugen/core/species/domain/errors/SpecieError';
    import type { ISpecieRepository } from '@ayllugen/core/species/domain/ports/SpecieRepository';
    import type { ICreateSpecieInput } from '@ayllugen/core/species/application/use-cases/CreateSpecieUseCase';
    export type Contract = [ICreateSpecieProps, SpecieErrorCode, ISpecieRepository, ICreateSpecieInput];
  `;
  const result = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  assert.doesNotMatch(result.outputText, /require\(|@ayllugen/);
});

test("mobile and backend keep their own TypeScript configurations", () => {
  assert.equal(
    readJson("apps/mobile/tsconfig.json").extends,
    "@react-native/typescript-config",
  );
  assert.equal(readJson("apps/api/tsconfig.json").extends, undefined);
});
