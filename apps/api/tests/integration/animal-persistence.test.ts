import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/infrastructure/database/prisma/generated/client";
import { AnimalPrismaRepository } from "../../src/modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { AnimalPrismaUnitOfWork } from "../../src/infrastructure/database/AnimalPrismaUnitOfWork";
import {
  CreateAnimalUseCase,
  UpdateAnimalUseCase,
  DeleteAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import type { ICreateAnimalInput } from "@ayllugen/core/animal/application/use-cases/CreateAnimalUseCase";
import { testDatabaseOptions } from "./connection";

describe("Animal PostgreSQL migrations, relationships and transactions", () => {
  const schema = `animal_test_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let db: PrismaClient;
  let repo: AnimalPrismaRepository;
  let unitOfWork: AnimalPrismaUnitOfWork;
  let create: CreateAnimalUseCase;
  let update: UpdateAnimalUseCase;
  let remove: DeleteAnimalUseCase;
  const legacyOwner = randomUUID();
  const legacySpecies = randomUUID();
  const legacyAnimal = randomUUID();
  const legacyDeleted = randomUUID();
  let nextDni = 20000000;

  beforeAll(async () => {
    const options = testDatabaseOptions(schema);
    pool = new Pool(options);
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const client = await pool.connect();
    try {
      const root = path.resolve(__dirname, "../../prisma/migrations");
      const dirs = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      for (const dir of dirs) {
        if (dir === "20261110000000_animal_lifecycle") {
          await client.query(
            "INSERT INTO users(id,dni,password,\"updatedAt\") VALUES ($1,'19999999','hash',now())",
            [legacyOwner],
          );
          await client.query(
            'INSERT INTO species(id,name,"userId","updatedAt") VALUES ($1,\'Alpaca\',$2,now())',
            [legacySpecies, legacyOwner],
          );
          await client.query(
            'INSERT INTO animals(id,crotal,sex,"speciesId","userId","birthDate","updatedAt") VALUES ($1,\' tag-1 \',\'MALE\',$2,$3,\'2020-02-29 12:30:00\',now())',
            [legacyAnimal, legacySpecies, legacyOwner],
          );
          await client.query(
            'INSERT INTO animals(id,crotal,sex,"speciesId","userId","updatedAt","deletedAt") VALUES ($1,\'OLD\',\'MALE\',$2,$3,now(),now())',
            [legacyDeleted, legacySpecies, legacyOwner],
          );
        }
        await client.query(
          await readFile(path.join(root, dir, "migration.sql"), "utf8"),
        );
      }
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    db = new PrismaClient({ adapter: new PrismaPg(options, { schema }) });
    repo = new AnimalPrismaRepository(db);
    unitOfWork = new AnimalPrismaUnitOfWork(db);
    create = new CreateAnimalUseCase(unitOfWork, { generate: randomUUID });
    update = new UpdateAnimalUseCase(unitOfWork);
    remove = new DeleteAnimalUseCase(unitOfWork);
  }, 60000);

  afterAll(async () => {
    await db?.$disconnect();
    if (pool) {
      try {
        await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await pool.end();
      }
    }
  });

  const account = async () => {
    const user = await db.user.create({
      data: { dni: String(nextDni++), password: "hash" },
    });
    const species = await db.species.create({
      data: { name: "Alpaca", userId: user.id },
    });
    return { userId: user.id, speciesId: species.id };
  };
  const animal = (
    owner: { userId: string; speciesId: string },
    changes: Partial<ICreateAnimalInput> = {},
  ) =>
    create.execute({ ...owner, code: randomUUID(), sex: "MALE", ...changes });

  test("migrates existing identities, date-only values and technical snapshots", async () => {
    const restored = await repo.findById(legacyOwner, legacyAnimal);
    expect(restored).toMatchObject({
      code: "TAG-1",
      crotal: "TAG-1",
      birthDate: "2020-02-29",
      status: "ACTIVE",
      isFounder: true,
    });
    expect(await repo.findById(legacyOwner, legacyDeleted)).toBeNull();
    const snapshot = await db.syncRecord.findUniqueOrThrow({
      where: {
        tableName_recordId: { tableName: "animals", recordId: legacyAnimal },
      },
    });
    expect(snapshot.data).toMatchObject({ code: "TAG-1", status: "ACTIVE" });
    expect(snapshot.data).not.toHaveProperty("isFounder");
    expect(snapshot.data).not.toHaveProperty("deletedAt");
    expect(
      (
        await db.syncRecord.findUniqueOrThrow({
          where: {
            tableName_recordId: {
              tableName: "animals",
              recordId: legacyDeleted,
            },
          },
        })
      ).deleted,
    ).toBe(true);
  });

  test("serializes duplicate creation and allows null crotals and another owner's identifiers", async () => {
    const owner = await account();
    const results = await Promise.allSettled([
      animal(owner, { code: " a " }),
      animal(owner, { code: "A" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "ANIMAL_DUPLICATE_CODE" },
    });
    await animal(owner, { code: "B" });
    await animal(await account(), { code: "A" });
    await expect(
      db.animal.create({ data: { ...owner, code: "A", sex: "MALE" } }),
    ).rejects.toMatchObject({ code: "P2002" });
    const tagged = await animal(owner, { crotal: "TAG", status: "SOLD" });
    await expect(
      db.animal.create({
        data: { ...owner, code: "C", crotal: tagged.crotal, sex: "MALE" },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  test("the repository isolates animal lists, references and direct writes by owner", async () => {
    const owner = await account();
    const other = await account();
    const { id } = await animal(owner);
    const before = await db.animal.findUniqueOrThrow({ where: { id } });
    const edit = AnimalPrismaRepository.toEntity({
      ...before,
      userId: other.userId,
      code: "OTHER",
    });
    await expect(repo.update(edit)).rejects.toMatchObject({ code: "P2025" });
    await expect(repo.delete(other.userId, id)).rejects.toMatchObject({
      code: "P2025",
    });
    expect(await db.animal.findUnique({ where: { id } })).toEqual(before);
    await animal(owner, { fatherId: id });
    expect(await repo.hasReferences(other.userId, id)).toBe(false);
    expect(await repo.list(other.userId, { limit: 10, offset: 0 })).toEqual({
      animals: [],
      total: 0,
    });
  });

  test("prevents concurrent reciprocal parent links and lost unrelated updates", async () => {
    const owner = await account();
    const first = await animal(owner);
    const second = await animal(owner);
    const results = await Promise.allSettled([
      update.execute({
        userId: owner.userId,
        id: first.id,
        fatherId: second.id,
      }),
      update.execute({
        userId: owner.userId,
        id: second.id,
        fatherId: first.id,
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "ANIMAL_LINEAGE_CYCLE" },
    });
    await Promise.all([
      update.execute({ userId: owner.userId, id: first.id, crotal: "TAG" }),
      update.execute({
        userId: owner.userId,
        id: first.id,
        birthDate: "2000-01-01",
      }),
    ]);
    expect(await repo.findById(owner.userId, first.id)).toMatchObject({
      crotal: "TAG",
      birthDate: "2000-01-01",
    });
  });

  test.each([
    "father",
    "mother",
    "health",
    "production",
    "male",
    "female",
    "offspring",
  ])(
    "restricts physical deletion and corrections for %s references without cascading",
    async (kind) => {
      const owner = await account();
      const target = await animal(owner, {
        sex: ["mother", "female"].includes(kind) ? "FEMALE" : "MALE",
      });
      if (kind === "father" || kind === "mother") {
        await animal(
          owner,
          kind === "father" ? { fatherId: target.id } : { motherId: target.id },
        );
      } else if (kind === "health") {
        await db.healthRecord.create({
          data: {
            userId: owner.userId,
            animalId: target.id,
            type: "CHECKUP",
            title: "Revisión general",
            status: "COMPLETED",
            performedDate: new Date("2020-01-01T00:00:00.000Z"),
          },
        });
      } else if (kind === "production") {
        await db.productionRecord.create({
          data: {
            userId: owner.userId,
            animalId: target.id,
            type: "WEIGHT",
            date: new Date(),
            value: 10,
            unit: "kg",
          },
        });
      } else {
        const male = kind === "male" ? target : await animal(owner);
        const female =
          kind === "female" ? target : await animal(owner, { sex: "FEMALE" });
        if (kind === "offspring") {
          await update.execute({
            userId: owner.userId,
            id: target.id,
            motherId: female.id,
            fatherId: male.id,
            birthDate: "2022-01-01",
          });
        }
        await db.breeding.create({
          data: {
            userId: owner.userId,
            maleId: male.id,
            femaleId: female.id,
            status: "DELIVERED",
            outcomeDate: new Date("2022-01-01T00:00:00Z"),
            liveBirths: 1,
            stillbirths: 0,
            offspring:
              kind === "offspring"
                ? { create: { animalId: target.id } }
                : undefined,
          },
        });
      }
      await expect(
        remove.execute(owner.userId, target.id),
      ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
      await expect(
        update.execute({
          userId: owner.userId,
          id: target.id,
          sex: target.sex === "MALE" ? "FEMALE" : "MALE",
        }),
      ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
      await expect(
        db.animal.delete({ where: { id: target.id } }),
      ).rejects.toMatchObject({ code: "P2003" });
      expect(await repo.hasReferences(owner.userId, target.id)).toBe(true);
      expect(await repo.findById(owner.userId, target.id)).not.toBeNull();
      if (kind === "offspring") {
        await db.breedingOffspring.delete({ where: { animalId: target.id } });
        expect(await repo.hasReferences(owner.userId, target.id)).toBe(false);
        await remove.execute(owner.userId, target.id);
        expect(await repo.findById(owner.userId, target.id)).toBeNull();
      }
    },
  );

  test("rejects conflicts with an existing birth link before the deferred database check", async () => {
    const owner = await account();
    const female = await animal(owner, { sex: "FEMALE" });
    const child = await animal(owner, {
      motherId: female.id,
      birthDate: "2024-04-02",
    });
    await db.breeding.create({
      data: {
        userId: owner.userId,
        femaleId: female.id,
        status: "DELIVERED",
        outcomeDate: new Date("2024-04-02"),
        liveBirths: 1,
        stillbirths: 0,
        offspring: { create: { animalId: child.id } },
      },
    });
    for (const changes of [
      { motherId: null },
      { birthDate: "2024-04-01" },
      { fatherId: (await animal(owner)).id },
    ]) {
      await expect(
        update.execute({ userId: owner.userId, id: child.id, ...changes }),
      ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    }
    await expect(
      update.execute({
        userId: owner.userId,
        id: female.id,
        status: "SOLD",
        exitDate: "2024-04-01",
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
    await expect(
      update.execute({ userId: owner.userId, id: child.id, code: "NEW" }),
    ).resolves.toMatchObject({ code: "NEW" });
  });

  test.each(["NATURAL", "ARTIFICIAL_INSEMINATION", null] as const)(
    "checks dates against %s matings in the owner's transaction",
    async (method) => {
      const owner = await account();
      const female = await animal(owner, { sex: "FEMALE" });
      const male = await animal(owner);
      await db.breeding.create({
        data: {
          userId: owner.userId,
          femaleId: female.id,
          maleId: male.id,
          status: "MATED",
          matings: { create: { matingDate: new Date("2024-04-01"), method } },
        },
      });
      for (const id of [female.id, male.id]) {
        await expect(
          update.execute({
            userId: owner.userId,
            id,
            birthDate: "2024-04-02",
          }),
        ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
      }
      const exit = update.execute({
        userId: owner.userId,
        id: male.id,
        status: "SOLD",
        exitDate: "2024-03-31",
      });
      if (method === "NATURAL")
        await expect(exit).rejects.toMatchObject({
          code: "ANIMAL_INVALID_DATES",
        });
      else await expect(exit).resolves.toMatchObject({ status: "SOLD" });
    },
  );

  test("rejects a foreign parent without creating the animal or its sync record", async () => {
    const owner = await account();
    const foreign = await animal(await account());
    const id = randomUUID();
    await expect(
      pool.query(
        `INSERT INTO animals (id, "userId", "speciesId", code, sex, "fatherId", "updatedAt")
         VALUES ($1, $2, $3, 'FOREIGN', 'MALE', $4, now())`,
        [id, owner.userId, owner.speciesId, foreign.id],
      ),
    ).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("Invalid animal relationships"),
    });
    expect(await db.animal.findUnique({ where: { id } })).toBeNull();
    expect(
      await db.syncRecord.findFirst({
        where: { tableName: "animals", recordId: id },
      }),
    ).toBeNull();
  });

  test("rejects cyclic ancestry and preserves the original parent link", async () => {
    const owner = await account();
    const first = await animal(owner);
    const second = await animal(owner, { fatherId: first.id });
    await expect(
      pool.query('UPDATE animals SET "fatherId" = $1 WHERE id = $2', [
        second.id,
        first.id,
      ]),
    ).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("Cyclic animal ancestry"),
    });
    expect((await repo.findById(owner.userId, first.id))?.fatherId).toBeNull();
    expect((await repo.findById(owner.userId, second.id))?.fatherId).toBe(
      first.id,
    );
  });

  test("rolls back writes and sync snapshots together and records physical tombstones", async () => {
    const owner = await account();
    const target = await animal(owner, { code: "FREE" });
    await expect(
      unitOfWork.withOwnerTransaction(owner.userId, async ({ animals }) => {
        await animals.delete(owner.userId, target.id);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await repo.findById(owner.userId, target.id)).not.toBeNull();
    await remove.execute(owner.userId, target.id);
    const snapshot = await db.syncRecord.findUniqueOrThrow({
      where: {
        tableName_recordId: { tableName: "animals", recordId: target.id },
      },
    });
    expect(snapshot).toMatchObject({ deleted: true, data: null });
    expect((await animal(owner, { code: "FREE" })).id).not.toBe(target.id);
  });

  test("combines either parent, sex, status and literal code or tag search on ordered pages", async () => {
    const owner = await account();
    const father = await animal(owner);
    const mother = await animal(owner, { sex: "FEMALE" });
    const parents = { fatherId: father.id, motherId: mother.id };
    const second = await animal(owner, {
      ...parents,
      code: "B_%",
      birthDate: "2020-02-29",
    });
    const first = await animal(owner, {
      ...parents,
      code: "A",
      crotal: "TAG_%",
    });
    await animal(owner, { ...parents, code: "C1%" });
    await animal(owner, { ...parents, code: "D_1" });
    await animal(owner, { ...parents, code: "E_%", sex: "FEMALE" });
    await animal(owner, { ...parents, code: "F_%", status: "SOLD" });
    await animal(owner, { code: "G_%" });

    for (const parentId of [father.id, mother.id]) {
      const page = (offset: number) =>
        repo.list(owner.userId, {
          parentId,
          sex: "MALE",
          status: "ACTIVE",
          search: "_%",
          limit: 1,
          offset,
        });
      expect(await page(0)).toMatchObject({
        total: 2,
        animals: [{ id: first.id }],
      });
      expect(await page(1)).toMatchObject({
        total: 2,
        animals: [{ id: second.id, birthDate: "2020-02-29" }],
      });
    }
  });
});
