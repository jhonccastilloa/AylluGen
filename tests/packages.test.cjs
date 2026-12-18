const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const sources = (dir) =>
  fs
    .readdirSync(dir, { recursive: true })
    .filter((file) => file.endsWith(".ts"));

test("core imports stay inside core, including type imports and re-exports", () => {
  const manifest = require("../packages/core/package.json");
  for (const field of [
    "dependencies",
    "peerDependencies",
    "optionalDependencies",
  ])
    assert.deepEqual(manifest[field] ?? {}, {}, `core: ${field}`);

  const dir = path.join(root, "packages/core/src");
  for (const relative of sources(dir)) {
    const file = path.join(dir, relative);
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
    );

    function check(specifier) {
      assert.ok(
        specifier && ts.isStringLiteralLike(specifier),
        `${relative}: expected a static import path`,
      );
      const target = path.resolve(path.dirname(file), specifier.text);
      assert.ok(
        /^\.{1,2}\//.test(specifier.text) && target.startsWith(dir + path.sep),
        `${relative}: dependency outside core: ${specifier.text}`,
      );
    }

    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier) check(node.moduleSpecifier);
      } else if (ts.isExternalModuleReference(node)) {
        check(node.expression);
      } else if (ts.isImportTypeNode(node)) {
        check(node.argument.literal);
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      ) {
        check(node.arguments[0]);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
});

// Expand public patterns from source, not from potentially stale build outputs.
function* publicEntries(name) {
  const dir = path.join(root, "packages", name);
  const manifest = require(path.join(dir, "package.json"));
  for (const [entry, target] of Object.entries(manifest.exports)) {
    const subpath = entry.slice(2);
    const matches = subpath.endsWith("/*")
      ? sources(path.join(dir, "src", subpath.slice(0, -2))).map((file) =>
          file.slice(0, -3).split(path.sep).join("/"),
        )
      : [""];
    assert.ok(matches.length, `No sources for ${entry}`);
    for (const match of matches) {
      yield {
        specifier: `${manifest.name}/${subpath.replace("*", match)}`,
        types: path.join(dir, target.types.replace("*", match)),
      };
    }
  }
}

for (const app of ["api", "mobile"]) {
  const consumer = path.join(root, "apps", app, "src", "consumer.ts");
  const load = createRequire(consumer);

  test(`${app} loads public package APIs and rejects private paths`, () => {
    for (const [module, operation] of Object.entries({
      species: "CreateSpecieUseCase",
      animal: "CreateAnimalUseCase",
      health: "CreateHealthUseCase",
      breeding: "CreateBreedingUseCase",
      auth: "RegisterUseCase",
      user: "GetMyAccountUseCase",
      sync: "PullSyncUseCase",
    })) {
      const entry = load(
        `@ayllugen/core/${module}/application/use-cases/index`,
      );
      assert.equal(typeof entry[operation], "function", operation);
    }
    assert.equal(
      typeof load("@ayllugen/core/errors/domain").DomainError,
      "function",
    );
    assert.equal(
      typeof load("@ayllugen/shared/contracts/species").speciesFieldsSchema
        .parse,
      "function",
    );
    assert.equal(
      typeof load("@ayllugen/shared/ids/uuid").UuidIdGenerator,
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
        () => load.resolve(specifier),
        { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" },
        specifier,
      );
    }
  });

  test(`${app} resolves public declarations through both TypeScript resolvers`, () => {
    for (const name of ["core", "shared"]) {
      for (const { specifier, types } of publicEntries(name)) {
        const expected = fs.realpathSync(types);
        for (const moduleResolution of [
          ts.ModuleResolutionKind.Node10,
          ts.ModuleResolutionKind.Bundler,
        ]) {
          const { resolvedModule } = ts.resolveModuleName(
            specifier,
            consumer,
            { moduleResolution },
            ts.sys,
          );
          const context = `${specifier} (${ts.ModuleResolutionKind[moduleResolution]})`;
          assert.ok(resolvedModule, context);
          assert.equal(
            fs.realpathSync(resolvedModule.resolvedFileName),
            expected,
            context,
          );
        }
      }
    }
  });
}
