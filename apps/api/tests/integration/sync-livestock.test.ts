import { randomUUID } from "node:crypto";
import { mapHttpError } from "../../src/presentation/errors/mapHttpError";
import {
  createSyncAccount,
  createSyncDatabase,
  syncIntegration,
} from "./sync-database";
import example from "../../../../docs/sync/examples/sync-pull.json";

syncIntegration("Species and Animal Push business rules", () => {
  let database: Awaited<ReturnType<typeof createSyncDatabase>>;
  let dni = 87000000;
  beforeAll(async () => {
    database = await createSyncDatabase();
  }, 60000);
  afterAll(async () => database?.close());

  const account = () => createSyncAccount(database.db, dni++);
  const species = (name = "Ovino") => ({
    ...example.changes.species.updated[0],
    id: randomUUID(),
    name,
  });
  const animal = (species_id: string, code: string) => ({
    ...example.changes.animals.updated[0],
    id: randomUUID(),
    species_id,
    code,
    birth_date: null,
  });
  const create = (...created: unknown[]) => ({
    created,
    updated: [],
    deleted: [],
  });
  const edit = (...updated: unknown[]) => ({
    created: [],
    updated,
    deleted: [],
  });
  const remove = (...deleted: string[]) => ({
    created: [],
    updated: [],
    deleted,
  });

  test("a calf before both parents is normalized and a replay after Pull is a no-op", async () => {
    const { push, pull } = await account();
    const s = species("  Vicuña  ");
    const mother = { ...animal(s.id, " m1 "), birth_date: "2020-02-29" };
    const father = { ...animal(s.id, " p1 "), sex: "MALE", status: "SOLD" };
    const kid = {
      ...animal(s.id, " c1 "),
      crotal: " t1 ",
      mother_id: mother.id,
      father_id: father.id,
      birth_date: "2024-05-01",
    };
    const data = { animals: create(kid, mother, father), species: create(s) };
    await push(data);
    const first = await pull();
    expect(first.changes.species.updated).toEqual([{ ...s, name: "Vicuña" }]);
    expect(first.changes.animals.updated).toEqual(
      expect.arrayContaining([
        { ...kid, code: "C1", crotal: "T1" },
        { ...mother, code: "M1" },
        { ...father, code: "P1" },
      ]),
    );
    expect(first.changes.animals.updated.at(-1)?.id).toBe(kid.id);
    await push(data, first.timestamp);
    expect(await pull()).toEqual(first);
    await push(
      { animals: remove(mother.id, father.id, kid.id), species: remove(s.id) },
      first.timestamp,
    );
    const delta = await pull(first.timestamp);
    expect(delta.changes.animals.deleted[0]).toBe(kid.id);
    expect(delta.changes.species.deleted).toEqual([s.id]);
  });

  test("two-way swaps preserve identities and only expose final values", async () => {
    const { push, pull } = await account();
    const a = species("Vicuña"),
      b = species("Ovino");
    const x = { ...animal(a.id, "X"), crotal: "10" },
      y = { ...animal(b.id, "Y"), crotal: "20" };
    await push({ species: create(a, b), animals: create(x, y) });
    const since = (await pull()).timestamp;
    const speciesSwap = [
      { ...a, name: "OVINO" },
      { ...b, name: "vicuña" },
    ];
    const animalSwap = [
      { ...x, code: "Y", crotal: "20" },
      { ...y, code: "X", crotal: "10" },
    ];
    const data = {
      species: edit(...speciesSwap),
      animals: edit(...animalSwap),
    };
    await push(data, since);
    const delta = await pull(since);
    expect(delta.changes.species).toEqual({
      ...edit(),
      updated: expect.arrayContaining(speciesSwap),
    });
    expect(delta.changes.animals).toEqual({
      ...edit(),
      updated: expect.arrayContaining(animalSwap),
    });
    await push(data, delta.timestamp);
    expect((await pull()).timestamp).toBe(delta.timestamp);
  });

  test("duplicate code in a ten-animal batch identifies the submitted record and persists nothing", async () => {
    const { push, pull } = await account();
    const s = species();
    const rows = Array.from({ length: 10 }, (_, i) =>
      animal(s.id, i === 9 ? " a1 " : `A${i}`),
    );
    await expect(
      push({ species: create(s), animals: create(...rows) }).catch(
        mapHttpError,
      ),
    ).resolves.toEqual({
      statusCode: 409,
      body: {
        code: "ANIMAL_DUPLICATE_CODE",
        error: expect.any(String),
        table: "animals",
        id: rows[9].id,
      },
    });
    expect((await pull()).timestamp).toBe(1);
    rows[9].code = "A9";
    await push({ species: create(s), animals: create(...rows) });
    expect((await pull()).changes.animals.updated).toHaveLength(10);
  });

  test("unchanged rows keep Unicode names, codes and ear tags reserved until deletion", async () => {
    const { push, pull } = await account();
    const s = species("Vicuña");
    const sold = { ...animal(s.id, "A1"), crotal: "T1", status: "SOLD" };
    await push({ species: create(s), animals: create(sold) });
    const since = (await pull()).timestamp;
    const replacement = species(" VICUÑA ");
    const next = animal(s.id, "a1");
    await expect(
      push({ species: create(replacement) }, since),
    ).rejects.toMatchObject({
      code: "SPECIE_DUPLICATE",
      target: { id: replacement.id },
    });
    await expect(push({ animals: create(next) }, since)).rejects.toMatchObject({
      code: "ANIMAL_DUPLICATE_CODE",
    });
    await expect(
      push({ animals: create({ ...next, code: "A2", crotal: "t1" }) }, since),
    ).rejects.toMatchObject({ code: "ANIMAL_DUPLICATE_CROTAL" });
    await expect(push({ species: remove(s.id) }, since)).rejects.toMatchObject({
      code: "SPECIE_IN_USE",
    });
    await push(
      {
        species: { ...create(replacement), deleted: [s.id] },
        animals: {
          ...create({ ...next, species_id: replacement.id, crotal: "t1" }),
          deleted: [sold.id],
        },
      },
      since,
    );
    const result = await pull();
    expect(result.changes.species.updated).toMatchObject([
      { id: replacement.id, name: "VICUÑA" },
    ]);
    expect(result.changes.animals.updated).toMatchObject([
      { id: next.id, code: "A1", crotal: "T1" },
    ]);
  });

  test("new cycles and cycles through unchanged ancestors are rejected without a generation cutoff", async () => {
    const { push, pull } = await account();
    const s = species();
    const rows = Array.from({ length: 9 }, (_, i) => animal(s.id, `M${i}`));
    const chain = rows.map((a, i) => ({
      ...a,
      mother_id: rows[i - 1]?.id ?? null,
    }));
    const loop = { ...chain[0], mother_id: chain[8].id };
    await expect(
      push({ species: create(s), animals: create(loop, ...chain.slice(1)) }),
    ).rejects.toMatchObject({ code: "ANIMAL_LINEAGE_CYCLE" });
    await push({ species: create(s), animals: create(...chain.reverse()) });
    const before = await pull();
    await expect(
      push({ animals: edit(loop) }, before.timestamp),
    ).rejects.toMatchObject({
      code: "ANIMAL_LINEAGE_CYCLE",
      target: { id: loop.id },
    });
    expect(await pull()).toEqual(before);
  });

  test("existing children constrain parent corrections but the final family is validated together", async () => {
    const { push, pull } = await account();
    const s = species();
    const m = { ...animal(s.id, "M"), birth_date: "2020-01-01" };
    const kid = {
      ...animal(s.id, "C"),
      birth_date: "2021-01-01",
      mother_id: m.id,
    };
    await push({ species: create(s), animals: create(m, kid) });
    const since = (await pull()).timestamp;
    const correction = { ...m, birth_date: "2022-01-01" };
    await expect(
      push({ animals: edit(correction) }, since),
    ).rejects.toMatchObject({
      code: "ANIMAL_INVALID_DATES",
      target: { id: m.id },
    });
    await expect(
      push({ animals: edit({ ...m, sex: "MALE" }) }, since),
    ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    await expect(push({ animals: remove(m.id) }, since)).rejects.toMatchObject({
      code: "ANIMAL_IN_USE",
    });
    await push(
      { animals: edit(correction, { ...kid, birth_date: "2023-01-01" }) },
      since,
    );
    const latest = (await pull()).timestamp;
    await push(
      { animals: { ...edit({ ...kid, mother_id: null }), deleted: [m.id] } },
      latest,
    );
    expect((await pull()).changes.animals.updated).toMatchObject([
      { id: kid.id, mother_id: null },
    ]);
  });

  test("a parent can change roles in either direction only after all old links are released", async () => {
    const { push, pull } = await account();
    const s = species();
    const father = { ...animal(s.id, "P"), sex: "MALE" };
    const mother = { ...father, sex: "FEMALE" };
    const first = { ...animal(s.id, "C1"), father_id: father.id };
    const second = { ...animal(s.id, "C2"), father_id: father.id };
    const corrected = [first, second].map((kid) => ({
      ...kid,
      father_id: null,
      mother_id: mother.id,
    }));
    await push({ species: create(s), animals: create(father, first, second) });
    const original = await pull();
    await expect(
      push({ animals: edit(mother, corrected[0]) }, original.timestamp),
    ).rejects.toMatchObject({
      code: "ANIMAL_IN_USE",
      target: { table: "animals", id: father.id },
    });
    expect(await pull()).toEqual(original);

    await push({ animals: edit(...corrected, mother) }, original.timestamp);
    const next = await pull();
    expect(next.changes.animals.updated).toEqual(
      expect.arrayContaining([mother, ...corrected]),
    );
    await push({ animals: edit(father, first, second) }, next.timestamp);
    expect((await pull()).changes.animals.updated).toEqual(
      expect.arrayContaining([father, first, second]),
    );
  });

  test("foreign species and parents appear missing; cross-species and wrong-sex parents are rejected", async () => {
    const owner = await account(),
      other = await account();
    const s = species(),
      t = species("Alpaca"),
      remote = species();
    const a = animal(remote.id, "M");
    await other.push({ species: create(remote), animals: create(a) });
    await expect(
      owner.push({ animals: create(animal(remote.id, "C")) }),
    ).rejects.toMatchObject({ code: "ANIMAL_SPECIES_NOT_FOUND" });
    const child = animal(s.id, "C");
    await expect(
      owner.push({
        species: create(s),
        animals: create({ ...child, mother_id: a.id }),
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_PARENT_NOT_FOUND" });
    for (const parent of [
      animal(t.id, "M"),
      { ...animal(s.id, "M"), sex: "MALE" },
    ])
      await expect(
        owner.push({
          species: create(s, t),
          animals: create({ ...child, mother_id: parent.id }, parent),
        }),
      ).rejects.toMatchObject({ code: "ANIMAL_INVALID_PARENT" });
    expect((await owner.pull()).timestamp).toBe(1);
  });

  test("health, breeding and legacy production history restrict corrections and physical deletion", async () => {
    const { userId, push, pull } = await account();
    const s = species();
    const a = animal(s.id, "A"),
      b = animal(s.id, "B"),
      c = animal(s.id, "C");
    await push({ species: create(s), animals: create(a, b, c) });
    const { db } = database;
    const date = new Date("2023-01-01");
    await db.healthRecord.create({
      data: {
        userId,
        animalId: a.id,
        type: "CHECKUP",
        title: "Revisión",
        status: "COMPLETED",
        performedDate: date,
      },
    });
    await db.breeding.create({
      data: {
        userId,
        femaleId: b.id,
        status: "PREGNANT",
        confirmationDate: date,
      },
    });
    await db.productionRecord.create({
      data: {
        userId,
        animalId: c.id,
        type: "WEIGHT",
        date,
        value: 10,
        unit: "kg",
      },
    });
    const before = await pull();
    for (const row of [a, b, c]) {
      await expect(
        push({ animals: remove(row.id) }, before.timestamp),
      ).rejects.toMatchObject({
        code: "ANIMAL_IN_USE",
        target: { id: row.id },
      });
      await expect(
        push({ animals: edit({ ...row, sex: "MALE" }) }, before.timestamp),
      ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    }
    for (const row of [a, b])
      await expect(
        push(
          { animals: edit({ ...row, birth_date: "2024-01-01" }) },
          before.timestamp,
        ),
      ).rejects.toMatchObject({
        code: "ANIMAL_INVALID_DATES",
        target: { id: row.id },
      });
    expect(await pull()).toEqual(before);
  });

  test("a delivery with a contradictory calf rolls back all six collections", async () => {
    const { push, pull } = await account();
    const changes = structuredClone(example.changes);
    changes.animals.updated[1].birth_date = "2024-06-02";
    await expect(push(changes)).rejects.toMatchObject({
      code: "BREEDING_OFFSPRING_CONFLICT",
      target: {
        table: "breeding_offspring",
        id: changes.breeding_offspring.updated[0].id,
      },
    });
    expect((await pull()).timestamp).toBe(1);
  });
});
