import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/infrastructure/database/prisma/generated/client";
import { AnimalPrismaUnitOfWork } from "../../src/infrastructure/database/AnimalPrismaUnitOfWork";
import { BreedingPrismaUnitOfWork } from "../../src/infrastructure/database/BreedingPrismaUnitOfWork";
import { AnimalPrismaRepository } from "../../src/modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { PedigreePrismaReader } from "../../src/modules/animal/infrastructure/persistence/PedigreePrismaReader";
import { BreedingPrismaRepository } from "../../src/modules/breeding/infrastructure/persistence/BreedingPrismaRepository";
import {
  CreateAnimalUseCase,
  UpdateAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import type { ICreateAnimalInput } from "@ayllugen/core/animal/application/use-cases/CreateAnimalUseCase";
import {
  AddMatingUseCase,
  ConfirmNotPregnantUseCase,
  ConfirmPregnancyUseCase,
  CreateBreedingUseCase,
  CreateOffspringUseCase,
  DeleteBreedingUseCase,
  EvaluateCrossUseCase,
  GetAnimalInbreedingUseCase,
  GetBreedingUseCase,
  LinkOffspringUseCase,
  ListBreedingUseCase,
  ListUpcomingDeliveriesUseCase,
  RecordDeliveryUseCase,
  RecordPregnancyLossUseCase,
  UnlinkOffspringUseCase,
  UpdateBreedingUseCase,
  UpdateMatingUseCase,
} from "@ayllugen/core/breeding/application/use-cases/index";
import { testDatabaseOptions } from "./connection";

describe("Breeding Prisma workflows", () => {
  const schema = `breeding_persistence_${randomUUID().replaceAll("-", "")}`;
  let db: PrismaClient;
  let pool: Pool;
  let repo: BreedingPrismaRepository;
  let unit: BreedingPrismaUnitOfWork;
  let pedigree: PedigreePrismaReader;
  let create: CreateBreedingUseCase;
  let createAnimal: CreateAnimalUseCase;
  let editAnimal: UpdateAnimalUseCase;
  let history: ListBreedingUseCase;
  const ids = { generate: randomUUID };
  const deliveryDate = "2024-05-01";
  let dni = 71000000;

  beforeAll(async () => {
    const options = testDatabaseOptions(schema);
    pool = new Pool(options);
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const client = await pool.connect();
    try {
      const root = path.resolve(__dirname, "../../prisma/migrations");
      const dirs = (await readdir(root, { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
      for (const dir of dirs)
        await client.query(
          await readFile(path.join(root, dir, "migration.sql"), "utf8"),
        );
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    db = new PrismaClient({ adapter: new PrismaPg(options, { schema }) });
    repo = new BreedingPrismaRepository(db);
    pedigree = new PedigreePrismaReader(db);
    unit = new BreedingPrismaUnitOfWork(db);
    const animalUnit = new AnimalPrismaUnitOfWork(db);
    createAnimal = new CreateAnimalUseCase(animalUnit, ids);
    editAnimal = new UpdateAnimalUseCase(animalUnit);
    create = new CreateBreedingUseCase(unit, ids);
    history = new ListBreedingUseCase(repo, new AnimalPrismaRepository(db));
  }, 60000);

  afterAll(async () => {
    await db?.$disconnect();
    try {
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await pool.end();
    }
  });

  const animal = (
    owner: { userId: string; speciesId: string },
    changes: Partial<ICreateAnimalInput> = {},
  ) =>
    createAnimal.execute({
      userId: owner.userId,
      speciesId: owner.speciesId,
      code: randomUUID(),
      sex: "FEMALE",
      ...changes,
    });
  async function family() {
    const user = await db.user.create({
      data: { dni: String(dni++), password: "hash" },
    });
    const species = await db.species.create({
      data: { name: "Ovino", userId: user.id },
    });
    const owner = { userId: user.id, speciesId: species.id };
    const female = await animal(owner, { birthDate: "2019-01-01" });
    const male = await animal(owner, { sex: "MALE", birthDate: "2018-01-01" });
    return { ...owner, femaleId: female.id, maleId: male.id };
  }
  const snapshots = (userId: string) =>
    Promise.all([
      db.syncClock.findUniqueOrThrow({ where: { userId } }),
      db.syncRecord.findMany({
        where: { userId },
        orderBy: { recordId: "asc" },
      }),
    ]);

  test("prevents contradictory sire birth edits through Animal and preserves confirmation after exit", async () => {
    const f = await family();
    const { userId, maleId, femaleId } = f;
    const confirmationDate = "2024-01-01";
    const cycle = await create.execute({
      ...f,
      status: "PREGNANT",
      confirmationDate,
    });
    await editAnimal.execute({
      userId,
      id: maleId,
      birthDate: confirmationDate,
    });
    await expect(
      editAnimal.execute({ userId, id: maleId, birthDate: "2024-01-02" }),
    ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
    await editAnimal.execute({
      userId,
      id: femaleId,
      status: "SOLD",
      exitDate: deliveryDate,
    });
    const id = cycle.id;
    await new UpdateBreedingUseCase(unit).execute({
      userId,
      id,
      confirmationNotes: "Revisada",
    });
    await expect(
      new RecordDeliveryUseCase(unit).execute({
        userId,
        id,
        deliveryDate,
        liveBirths: 1,
      }),
    ).resolves.toMatchObject({
      status: "DELIVERED",
      confirmationDate,
      confirmationNotes: "Revisada",
    });
    await expect(
      create.execute({ ...f, status: "MATED", matingDate: deliveryDate }),
    ).rejects.toMatchObject({ code: "BREEDING_FEMALE_INACTIVE" });
  });

  test("round-trips same-day matings, corrects one and preserves untouched offline metadata through closure", async () => {
    const parents = await family();
    const { userId } = parents;
    const matingDate = "2023-12-20";
    const first = await create.execute({
      ...parents,
      status: "MATED",
      matingDate,
      method: "NATURAL",
      notes: " Primero ",
    });
    const id = first.id;
    const original = first.matings[0].id;
    const added = await new AddMatingUseCase(unit, ids).execute({
      userId,
      id,
      matingDate,
      notes: "Segundo",
    });
    const untouched = added.matings.find((m) => m.id !== original)!;
    const before = await db.mating.findUniqueOrThrow({
      where: { id: untouched.id },
    });
    const old = await db.mating.findUniqueOrThrow({ where: { id: original } });
    const corrected = await new UpdateMatingUseCase(unit).execute({
      userId,
      id,
      matingId: original,
      matingDate: "2023-12-18",
      method: null,
      notes: null,
    });
    expect(corrected.startDate).toBe("2023-12-18");
    await new ConfirmPregnancyUseCase(unit).execute({
      userId,
      id,
      confirmationDate: "2024-02-29",
      expectedDeliveryDate: "2024-05-03",
      notes: "Confirmada",
    });
    await new RecordDeliveryUseCase(unit).execute({
      userId,
      id,
      deliveryDate,
      liveBirths: 2,
      stillbirths: 1,
    });
    const result = await new GetBreedingUseCase(repo).execute(userId, id);
    expect(result).toMatchObject({
      id,
      userId,
      status: "DELIVERED",
      totalBirths: 3,
      confirmationDate: "2024-02-29",
      confirmationNotes: "Confirmada",
      expectedDeliveryDate: "2024-05-03",
      outcomeDate: deliveryDate,
      matings: [
        { id: original, method: null, notes: null },
        { id: untouched.id, notes: "Segundo" },
      ],
    });
    expect(
      await db.mating.findUniqueOrThrow({ where: { id: untouched.id } }),
    ).toEqual(before);
    expect(
      (await db.mating.findUniqueOrThrow({ where: { id: original } }))
        .clientCreatedAt,
    ).toEqual(old.clientCreatedAt);
    expect(await repo.hasOpenCycle(userId, parents.femaleId)).toBe(false);
    await new DeleteBreedingUseCase(unit).execute(userId, id);
    expect(await db.mating.count({ where: { breedingId: id } })).toBe(0);
    expect(
      await db.syncRecord.findUnique({
        where: { tableName_recordId: { tableName: "breedings", recordId: id } },
      }),
    ).toMatchObject({ deleted: true, data: null });
  });

  test("paginates by first event with inclusive AND filters, stable ties and an empty last page", async () => {
    const f = await family();
    const { userId } = f;
    const first = await create.execute({
      ...f,
      status: "MATED",
      matingDate: "2022-01-02",
    });
    await new AddMatingUseCase(unit, ids).execute({
      userId,
      id: first.id,
      matingDate: "2022-02-01",
    });
    await new ConfirmNotPregnantUseCase(unit).execute({
      userId,
      id: first.id,
      outcomeDate: "2022-02-04",
    });
    const second = await create.execute({
      ...f,
      status: "PREGNANT",
      confirmationDate: "2023-03-01",
    });
    await new RecordPregnancyLossUseCase(unit).execute({
      userId,
      id: second.id,
      outcomeDate: "2023-03-02",
    });
    const birth = await create.execute({
      ...f,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 1,
    });
    const other = await create.execute({
      ...f,
      femaleId: (await animal(f)).id,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 1,
    });
    const unrelated = await family();
    await create.execute({
      ...unrelated,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 1,
    });
    const expected = [...[birth.id, other.id].sort(), second.id, first.id];
    const page = await history.execute({ userId, limit: 2, offset: 1 });
    expect(page.total).toBe(4);
    expect(page.cycles.map((c) => c.id)).toEqual(expected.slice(1, 3));
    expect(await history.execute({ userId, offset: 4 })).toEqual({
      cycles: [],
      total: 4,
    });
    const filtered = await history.execute({
      ...f,
      animalId: f.maleId,
      startFrom: "2022-01-02",
      startTo: "2022-01-02",
      status: "NOT_PREGNANT",
    });
    expect(filtered).toMatchObject({ total: 1, cycles: [{ id: first.id }] });
    expect(filtered.cycles[0].matings).toHaveLength(2);
    expect(
      (
        await history.execute({
          userId,
          startFrom: "2022-02-01",
          startTo: "2022-02-01",
        })
      ).total,
    ).toBe(0);
    expect(
      (await history.execute({ userId, animalId: f.femaleId })).total,
    ).toBe(3);
    expect(
      (await history.execute({ userId, speciesId: unrelated.speciesId })).total,
    ).toBe(0);
  });

  test("agenda includes overdue estimates, excluding sold females and pregnancies without an estimate", async () => {
    const f = await family();
    const { userId } = f;
    const pregnancy = (femaleId: string, expectedDeliveryDate?: string) =>
      create.execute({
        userId,
        femaleId,
        status: "PREGNANT",
        confirmationDate: "2022-01-01",
        expectedDeliveryDate,
      });
    const later = await pregnancy(f.femaleId, "2023-02-01");
    const earlier = await pregnancy((await animal(f)).id, "2022-10-01");
    const sold = await animal(f);
    await pregnancy(sold.id, "2022-10-10");
    await editAnimal.execute({
      userId,
      id: sold.id,
      status: "SOLD",
      exitDate: "2022-03-01",
    });
    await pregnancy((await animal(f)).id);
    const agenda = new ListUpcomingDeliveriesUseCase(repo);
    expect((await agenda.execute({ userId })).cycles.map((c) => c.id)).toEqual([
      earlier.id,
      later.id,
    ]);
    expect(
      await agenda.execute({
        userId,
        expectedFrom: "2023-02-01",
        expectedTo: "2023-02-01",
        speciesId: f.speciesId,
      }),
    ).toMatchObject({ total: 1, cycles: [{ id: later.id }] });
    expect((await history.execute({ userId, status: "PREGNANT" })).total).toBe(
      4,
    );
  });

  test("returns one consistent agenda snapshot if the pregnancy ends during page hydration", async () => {
    const f = await family();
    const { userId } = f;
    const { id } = await create.execute({
      ...f,
      status: "PREGNANT",
      confirmationDate: "2024-01-01",
      expectedDeliveryDate: deliveryDate,
    });
    // Commit a competing write between the page query and the aggregate read.
    const reader = db.$extends({
      query: {
        breeding: {
          async findMany({ args, query }) {
            await new RecordDeliveryUseCase(unit).execute({
              userId,
              id,
              deliveryDate,
              liveBirths: 1,
            });
            return query(args);
          },
        },
      },
    });
    const agenda = new ListUpcomingDeliveriesUseCase(
      new BreedingPrismaRepository(reader as unknown as PrismaClient),
    );
    expect(await agenda.execute({ userId })).toMatchObject({
      total: 1,
      cycles: [{ id, status: "PREGNANT" }],
    });
    expect((await repo.findById(userId, id))?.status).toBe("DELIVERED");
    expect(
      await new ListUpcomingDeliveriesUseCase(repo).execute({ userId }),
    ).toEqual({ cycles: [], total: 0 });
  });

  test("creates and links siblings, enriches missing parents atomically, and unlinks by link UUID only", async () => {
    const f = await family();
    const { userId, femaleId, maleId } = f;
    const { id } = await create.execute({
      userId,
      femaleId,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 2,
    });
    const { animal: child, cycle } = await new CreateOffspringUseCase(
      unit,
      ids,
    ).execute({ userId, id, sex: "MALE", code: " A " });
    const original = cycle.offspring[0];
    const originalRow = await db.breedingOffspring.findUniqueOrThrow({
      where: { id: original.id },
    });
    const existing = await animal(f, {
      status: "SOLD",
      exitDate: "2024-06-01",
    });
    const linked = await new LinkOffspringUseCase(unit, ids).execute({
      userId,
      id,
      animalId: existing.id,
    });
    expect(linked.animal).toMatchObject({
      motherId: femaleId,
      fatherId: null,
      birthDate: deliveryDate,
      status: "SOLD",
    });
    await new UpdateBreedingUseCase(unit).execute({ userId, id, maleId });
    const siblings = await db.animal.findMany({
      where: { userId, motherId: femaleId, fatherId: maleId },
    });
    expect(siblings).toHaveLength(2);
    expect(
      await db.breedingOffspring.findUnique({ where: { id: original.id } }),
    ).toEqual(originalRow);
    expect((await history.execute({ userId, animalId: child.id })).total).toBe(
      0,
    );
    await expect(
      new DeleteBreedingUseCase(unit).execute(userId, id),
    ).rejects.toMatchObject({ code: "BREEDING_LINKED_OFFSPRING" });
    await new UnlinkOffspringUseCase(unit).execute({
      userId,
      id,
      linkId: original.id,
    });
    expect(await repo.hasBirthLink(userId, child.id)).toBe(false);
    expect(
      await db.animal.findUnique({ where: { id: child.id } }),
    ).toMatchObject({ fatherId: maleId, motherId: femaleId, code: "A" });
    const relink = await new LinkOffspringUseCase(unit, ids).execute({
      userId,
      id,
      animalId: child.id,
    });
    expect(relink.cycle.offspring).toHaveLength(2);
    expect(relink.cycle.offspring.map((link) => link.id)).not.toContain(
      original.id,
    );
  });

  test("rolls back animal, cycle, snapshots and clock when the link insert fails", async () => {
    const f = await family();
    const { userId } = f;
    const { id } = await create.execute({
      ...f,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 1,
    });
    const another = await create.execute({
      ...f,
      status: "DELIVERED",
      deliveryDate: "2023-03-01",
      liveBirths: 1,
    });
    const created = await new CreateOffspringUseCase(unit, ids).execute({
      userId,
      id: another.id,
      sex: "MALE",
      code: "OLD",
    });
    const duplicate = { generate: () => created.cycle.offspring[0].id };
    const child = await animal(f);
    const before = await snapshots(userId);
    await expect(
      new LinkOffspringUseCase(unit, duplicate).execute({
        userId,
        id,
        animalId: child.id,
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await snapshots(userId)).toEqual(before);
    expect(
      await db.animal.findUnique({ where: { id: child.id } }),
    ).toMatchObject({ motherId: null, fatherId: null, birthDate: null });
    expect((await repo.findById(userId, id))?.offspring).toHaveLength(0);
    const newId = randomUUID();
    const failingIds = {
      generate: jest
        .fn()
        .mockReturnValueOnce(newId)
        .mockReturnValueOnce(duplicate.generate()),
    };
    await expect(
      new CreateOffspringUseCase(unit, failingIds).execute({
        userId,
        id,
        code: "NEW",
        sex: "FEMALE",
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await db.animal.findUnique({ where: { id: newId } })).toBeNull();
    expect(await snapshots(userId)).toEqual(before);
  });

  test("rolls back the whole litter when identifying the sire would create a lineage cycle", async () => {
    const f = await family();
    const { userId, femaleId } = f;
    const { id } = await create.execute({
      userId,
      femaleId,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 2,
    });
    const newborn = new CreateOffspringUseCase(unit, ids);
    for (const code of ["A", "B"])
      await newborn.execute({ userId, id, sex: "FEMALE", code });
    const cycle = await new GetBreedingUseCase(repo).execute(userId, id);
    const male = await animal(f, {
      sex: "MALE",
      motherId: cycle.offspring[1].animalId,
    });
    const before = await snapshots(userId);
    await expect(
      new UpdateBreedingUseCase(unit).execute({ userId, id, maleId: male.id }),
    ).rejects.toMatchObject({ code: "ANIMAL_LINEAGE_CYCLE" });
    expect((await repo.findById(userId, id))?.maleId).toBeNull();
    expect(
      await db.animal.count({
        where: { userId, motherId: femaleId, fatherId: null },
      }),
    ).toBe(2);
    expect(await snapshots(userId)).toEqual(before);
  });

  test("serializes the last birth slot and the opening of a cycle before business validation", async () => {
    const f = await family();
    const { userId } = f;
    const { id } = await create.execute({
      ...f,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 1,
    });
    const createChild = new CreateOffspringUseCase(unit, ids);
    const children = await Promise.allSettled(
      ["A", "B"].map((code) =>
        createChild.execute({ userId, id, sex: "FEMALE", code }),
      ),
    );
    expect(children.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(children.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "BREEDING_CAPACITY_EXCEEDED" },
    });
    expect(await db.animal.count({ where: { userId } })).toBe(3);
    const openings = await Promise.allSettled(
      ["2024-09-01", "2024-09-02"].map((matingDate) =>
        create.execute({ ...f, status: "MATED", matingDate }),
      ),
    );
    expect(openings.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(openings.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "BREEDING_OPEN_CYCLE" },
    });
  });

  test("scopes reads, links, edits and deletions to the authenticated account", async () => {
    const f = await family();
    const other = await family();
    const { id } = await create.execute({
      ...f,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 2,
    });
    const child = await new CreateOffspringUseCase(unit, ids).execute({
      userId: f.userId,
      id,
      sex: "FEMALE",
      code: "A",
    });
    expect(await repo.findById(other.userId, id)).toBeNull();
    expect(await repo.hasBirthLink(other.userId, child.animal.id)).toBe(false);
    await expect(
      new LinkOffspringUseCase(unit, ids).execute({
        userId: f.userId,
        id,
        animalId: other.femaleId,
      }),
    ).rejects.toMatchObject({ code: "BREEDING_ANIMAL_NOT_FOUND" });
    await expect(
      new UpdateBreedingUseCase(unit).execute({
        userId: other.userId,
        id,
        outcomeNotes: "X",
      }),
    ).rejects.toMatchObject({ code: "BREEDING_NOT_FOUND" });
    await expect(repo.delete(other.userId, id)).rejects.toMatchObject({
      code: "P2025",
    });
    expect(await repo.findById(f.userId, id)).toMatchObject({
      outcomeNotes: null,
    });
  });

  test("a high-risk assessment is read-only and does not block recording an actual mating", async () => {
    const familyData = await family();
    const { userId, maleId } = familyData;
    const daughter = await animal(familyData, {
      fatherId: maleId,
      birthDate: "2020-01-01",
    });
    const pair = { userId, maleId, femaleId: daughter.id };
    const before = await snapshots(userId);
    await expect(
      new EvaluateCrossUseCase(pedigree).execute(pair),
    ).resolves.toMatchObject({
      riskLevel: "HIGH",
      relationship: "PARENT_OFFSPRING",
      coi: 0.25,
    });
    expect(await snapshots(userId)).toEqual(before);
    const matingDate = "2024-01-01";
    await create.execute({ ...pair, status: "MATED", matingDate });
    expect(await history.execute({ userId })).toMatchObject({
      total: 1,
      cycles: [
        {
          femaleId: daughter.id,
          maleId,
          status: "MATED",
          matings: [{ matingDate }],
        },
      ],
    });
  });

  test("loads shared ancestors once, bounds depth and computes projected and individual COI from current data", async () => {
    const f = await family();
    const other = await family();
    const { userId } = f;
    const motherId = f.femaleId;
    const fatherId = f.maleId;
    const male = await animal(f, { sex: "MALE", motherId, fatherId });
    const female = await animal(f, { motherId, fatherId });
    const child = await animal(f, { motherId: female.id, fatherId: male.id });
    const rows = await pedigree.loadPedigree(
      userId,
      [child.id, other.femaleId],
      1,
    );
    expect(rows.map((r) => r.id).sort()).toEqual(
      [child.id, male.id, female.id].sort(),
    );
    expect(await pedigree.loadPedigree(userId, [child.id], 2)).toHaveLength(5);
    expect(await pedigree.loadPedigree(userId, [], 5)).toEqual([]);
    const evaluate = new EvaluateCrossUseCase(pedigree);
    const pair = { userId, maleId: male.id, femaleId: female.id };
    await expect(evaluate.execute(pair)).resolves.toMatchObject({
      relationship: "FULL_SIBLINGS",
      coi: 0.25,
      commonAncestorIds: [motherId, fatherId].sort(),
    });
    await expect(
      new GetAnimalInbreedingUseCase(pedigree).execute(userId, child.id),
    ).resolves.toMatchObject({ coi: 0.25 });
    await editAnimal.execute({ userId, id: female.id, fatherId: null });
    await expect(evaluate.execute(pair)).resolves.toMatchObject({
      relationship: "SHARED_PARENT",
      coi: 0.125,
    });
    await expect(
      evaluate.execute({ ...pair, userId: other.userId }),
    ).rejects.toMatchObject({ code: "BREEDING_ANIMAL_NOT_FOUND" });
  });
});
