import type { ISpecieUnitOfWork } from "@ayllugen/core/species/application/ports/SpecieUnitOfWork";
import type { SpecieEntity } from "@ayllugen/core/species/domain/entities/SpecieEntity";
import type { ISpecieRepository } from "@ayllugen/core/species/domain/ports/SpecieRepository";
import {
  CreateSpecieUseCase,
  UpdateSpecieUseCase,
  DeleteSpecieUseCase,
  ListSpecieUseCase,
  GetSpecieUseCase,
} from "@ayllugen/core/species/application/use-cases/index";

function catalog() {
  const rows = new Map<string, SpecieEntity>();
  const used = new Set<string>();
  let id = 0;
  const list = (userId: string) =>
    [...rows.values()].filter((row) => row.userId === userId);
  const save = async (row: SpecieEntity) => {
    rows.set(row.id, row);
    return row;
  };
  const repository: ISpecieRepository = {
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
  const unit: ISpecieUnitOfWork = {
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
  expect(original.name).toBe("Alpaca");
  const id = original.id;
  const updated = await edit.execute({ userId, id, name: "ALPACA" });
  expect(updated.description).toBe("Andina");
  await edit.execute({ userId, id, description: null });
  expect((await get.execute(userId, id)).description).toBeNull();
  expect(original.description).toBe("Andina");
});

test("checks name conflicts on creation and update within the account", async () => {
  const { create, edit, list } = catalog();
  const userId = "a";
  const duplicate = { code: "SPECIE_DUPLICATE" };
  await create.execute({ userId, name: "Alpaca" });
  await create.execute({ userId: "b", name: "Alpaca" });
  await expect(
    create.execute({ userId, name: " alpaca " }),
  ).rejects.toMatchObject(duplicate);
  const { id } = await create.execute({ userId, name: "Llama" });
  await expect(
    edit.execute({ userId, id, name: "ALPACA" }),
  ).rejects.toMatchObject(duplicate);
  expect((await list.execute(userId)).map((row) => row.name)).toEqual([
    "Alpaca",
    "Llama",
  ]);
});

test("foreign species are invisible to reads, writes and deletion", async () => {
  const { create, edit, get, remove } = catalog();
  const row = await create.execute({ userId: "a", name: "Alpaca" });
  const missing = { code: "SPECIE_NOT_FOUND" };
  await expect(get.execute("b", row.id)).rejects.toMatchObject(missing);
  await expect(
    edit.execute({ userId: "b", id: row.id, name: "Ovino" }),
  ).rejects.toMatchObject(missing);
  await expect(remove.execute("b", row.id)).rejects.toMatchObject(missing);
  expect(await get.execute("a", row.id)).toBe(row);
});

test("referenced species are protected; reusing a released name gives a new id", async () => {
  const { create, remove, used, get } = catalog();
  const input = { userId: "a", name: "Alpaca" };
  const { id } = await create.execute(input);
  used.add(id);
  await expect(remove.execute("a", id)).rejects.toMatchObject({
    code: "SPECIE_IN_USE",
  });
  used.delete(id);
  await remove.execute("a", id);
  await expect(get.execute("a", id)).rejects.toMatchObject({
    code: "SPECIE_NOT_FOUND",
  });
  expect((await create.execute(input)).id).not.toBe(id);
});
