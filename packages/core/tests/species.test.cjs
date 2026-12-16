const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  CreateSpecieUseCase,
  UpdateSpecieUseCase,
  DeleteSpecieUseCase,
  ListSpecieUseCase,
  GetSpecieUseCase,
} = require("@ayllugen/core/species/application/use-cases/index");

function catalog() {
  const rows = new Map();
  const used = new Set();
  let id = 0;
  const list = (userId) =>
    [...rows.values()].filter((row) => row.userId === userId);
  const save = async (row) => {
    rows.set(row.id, row);
    return row;
  };
  const repository = {
    list: async (owner) => list(owner),
    findById: async (owner, id) =>
      list(owner).find((row) => row.id === id) ?? null,
    findByName: async (owner, name) =>
      list(owner).find(
        (row) => row.name.toLowerCase() === name.toLowerCase(),
      ) ?? null,
    hasAnimals: async (owner, id) =>
      used.has(id) && rows.get(id)?.userId === owner,
    create: save,
    update: save,
    delete: async (owner, id) => {
      if (rows.get(id)?.userId === owner) rows.delete(id);
    },
  };
  const unit = {
    withOwnerTransaction: (_, operation) => operation({ species: repository }),
  };
  return {
    used,
    create: new CreateSpecieUseCase(unit, {
      generate: () => String(++id),
    }),
    edit: new UpdateSpecieUseCase(unit),
    remove: new DeleteSpecieUseCase(unit),
    get: new GetSpecieUseCase(repository),
    list: new ListSpecieUseCase(repository),
  };
}

test("normalizes names, distinguishes absent descriptions from clearing, and preserves identity", async () => {
  const { create, edit, get } = catalog();
  const userId = "owner";
  const original = await create.execute({
    userId,
    name: " Alpaca ",
    description: " Andina ",
  });
  assert.equal(original.name, "Alpaca");
  const id = original.id;
  const updated = await edit.execute({ userId, id, name: "ALPACA" });
  assert.equal(updated.description, "Andina");
  await edit.execute({ userId, id, description: null });
  assert.equal((await get.execute(userId, id)).description, null);
  assert.equal(original.description, "Andina");
});

test("checks name conflicts on creation and update within the account", async () => {
  const { create, edit, list } = catalog();
  const userId = "a";
  const duplicate = { code: "SPECIE_DUPLICATE" };
  await create.execute({ userId, name: "Alpaca" });
  await create.execute({ userId: "b", name: "Alpaca" });
  await assert.rejects(create.execute({ userId, name: " alpaca " }), duplicate);
  const { id } = await create.execute({ userId, name: "Llama" });
  await assert.rejects(edit.execute({ userId, id, name: "ALPACA" }), duplicate);
  assert.deepEqual(
    (await list.execute(userId)).map((row) => row.name),
    ["Alpaca", "Llama"],
  );
});

test("foreign species are invisible to reads, writes and deletion", async () => {
  const { create, edit, get, remove } = catalog();
  const row = await create.execute({ userId: "a", name: "Alpaca" });
  const missing = { code: "SPECIE_NOT_FOUND" };
  await assert.rejects(get.execute("b", row.id), missing);
  await assert.rejects(
    edit.execute({ userId: "b", id: row.id, name: "Ovino" }),
    missing,
  );
  await assert.rejects(remove.execute("b", row.id), missing);
  assert.equal(await get.execute("a", row.id), row);
});

test("referenced species are protected; reusing a released name gives a new id", async () => {
  const { create, remove, used, get } = catalog();
  const input = { userId: "a", name: "Alpaca" };
  const { id } = await create.execute(input);
  used.add(id);
  await assert.rejects(remove.execute("a", id), { code: "SPECIE_IN_USE" });
  used.delete(id);
  await remove.execute("a", id);
  await assert.rejects(get.execute("a", id), { code: "SPECIE_NOT_FOUND" });
  assert.notEqual((await create.execute(input)).id, id);
});
