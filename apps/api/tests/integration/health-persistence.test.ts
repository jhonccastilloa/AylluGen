import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/infrastructure/database/prisma/generated/client";
import { HealthPrismaRepository } from "../../src/modules/health/infrastructure/persistence/HealthPrismaRepository";
import { HealthHistoryPrismaReader } from "../../src/modules/health/infrastructure/persistence/HealthHistoryPrismaReader";
import { HealthEntity } from "@ayllugen/core/health/domain/entities/HealthEntity";
import { HealthPrismaUnitOfWork } from "../../src/infrastructure/database/HealthPrismaUnitOfWork";
import { AnimalPrismaRepository } from "../../src/modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { AnimalPrismaUnitOfWork } from "../../src/infrastructure/database/AnimalPrismaUnitOfWork";
import {
  CreateHealthUseCase,
  UpdateHealthUseCase,
  CompleteHealthUseCase,
  CancelHealthUseCase,
  DeleteHealthUseCase,
  GetHealthUseCase,
  ListHealthUseCase,
  ListUpcomingHealthUseCase,
} from "@ayllugen/core/health/application/use-cases/index";
import type { ICreateHealthInput } from "@ayllugen/core/health/application/use-cases/CreateHealthUseCase";
import {
  CreateAnimalUseCase,
  UpdateAnimalUseCase,
  DeleteAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import { testDatabaseOptions } from "./connection";

describe("Health Prisma workflows and shared Animal transactions", () => {
  const schema = `health_persistence_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let db: PrismaClient;
  let healthRepository: HealthPrismaRepository;
  let healthUnitOfWork: HealthPrismaUnitOfWork;
  let animalRepository: AnimalPrismaRepository;
  let animalUnitOfWork: AnimalPrismaUnitOfWork;
  let create: CreateHealthUseCase;
  let update: UpdateHealthUseCase;
  let complete: CompleteHealthUseCase;
  let cancel: CancelHealthUseCase;
  let remove: DeleteHealthUseCase;
  let get: GetHealthUseCase;
  let list: ListHealthUseCase;
  let upcoming: ListUpcomingHealthUseCase;
  let updateAnimal: UpdateAnimalUseCase;
  let deleteAnimal: DeleteAnimalUseCase;
  let nextDni = 50000000;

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
    healthRepository = new HealthPrismaRepository(db);
    healthUnitOfWork = new HealthPrismaUnitOfWork(db);
    animalRepository = new AnimalPrismaRepository(db);
    animalUnitOfWork = new AnimalPrismaUnitOfWork(db);
    create = new CreateHealthUseCase(healthUnitOfWork, {
      generate: randomUUID,
    });
    update = new UpdateHealthUseCase(healthUnitOfWork);
    complete = new CompleteHealthUseCase(healthUnitOfWork);
    cancel = new CancelHealthUseCase(healthUnitOfWork);
    remove = new DeleteHealthUseCase(healthUnitOfWork);
    get = new GetHealthUseCase(healthRepository, animalRepository);
    list = new ListHealthUseCase(healthRepository, animalRepository);
    upcoming = new ListUpcomingHealthUseCase(
      healthRepository,
      animalRepository,
    );
    updateAnimal = new UpdateAnimalUseCase(animalUnitOfWork);
    deleteAnimal = new DeleteAnimalUseCase(animalUnitOfWork);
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
    const animal = await new CreateAnimalUseCase(animalUnitOfWork, {
      generate: randomUUID,
    }).execute({
      userId: user.id,
      speciesId: species.id,
      code: "A",
      sex: "FEMALE",
      birthDate: "2020-01-01",
    });
    return { userId: user.id, animalId: animal.id };
  };

  const schedule = (
    owner: { userId: string; animalId: string },
    changes: Partial<ICreateHealthInput> = {},
  ) =>
    create.execute({
      ...owner,
      type: "CHECKUP",
      title: " Revisión ",
      status: "SCHEDULED",
      scheduledDate: "2024-02-29",
      ...changes,
    });

  test("persists transitions, nullable fields, date-only values and current animal projections", async () => {
    const owner = await account();
    const first = await schedule(owner, { notes: " Observación " });
    expect(first.record).toMatchObject({
      title: "Revisión",
      notes: "Observación",
      scheduledDate: "2024-02-29",
      performedDate: null,
    });
    await complete.execute({
      userId: owner.userId,
      id: first.record.id,
      performedDate: "2024-03-01",
    });
    await update.execute({
      userId: owner.userId,
      id: first.record.id,
      notes: null,
      scheduledDate: null,
    });
    await updateAnimal.execute({
      userId: owner.userId,
      id: owner.animalId,
      code: "NEW",
      status: "SOLD",
      exitDate: "2024-03-01",
    });
    const detail = await get.execute(owner.userId, first.record.id);
    expect(detail.record).toMatchObject({
      status: "COMPLETED",
      scheduledDate: null,
      performedDate: "2024-03-01",
      notes: null,
    });
    const history = await list.execute({ userId: owner.userId });
    expect(history.records[0].record).not.toHaveProperty("clientCreatedAt");
    expect(history.records[0].animal).toEqual({
      id: owner.animalId,
      userId: owner.userId,
      birthDate: "2020-01-01",
      code: "NEW",
      crotal: null,
      status: "SOLD",
      exitDate: "2024-03-01",
    });
    expect(detail.animal).toMatchObject(history.records[0].animal);
    const snapshot = await db.syncRecord.findUniqueOrThrow({
      where: {
        tableName_recordId: {
          tableName: "health_records",
          recordId: first.record.id,
        },
      },
    });
    expect(snapshot.data).toMatchObject({
      status: "COMPLETED",
      scheduledDate: null,
      performedDate: "2024-03-01",
    });
    expect(snapshot.data).not.toHaveProperty("completed");
  });

  test("scopes reads, writes and related animals by owner, including direct repository writes", async () => {
    const owner = await account();
    const other = await account();
    const first = await schedule(owner);
    expect(
      await healthRepository.findById(other.userId, first.record.id),
    ).toBeNull();
    expect(
      await animalRepository.findById(other.userId, owner.animalId),
    ).toBeNull();
    await expect(
      get.execute(other.userId, first.record.id),
    ).rejects.toMatchObject({ code: "HEALTH_NOT_FOUND" });
    await expect(
      schedule(other, { animalId: owner.animalId }),
    ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_NOT_FOUND" });
    const where = { id: first.record.id };
    const before = await db.healthRecord.findUniqueOrThrow({ where });
    const edit = HealthEntity.restore({
      ...before,
      ...other,
      title: "Otro registro",
      scheduledDate: first.record.scheduledDate,
      performedDate: null,
    });
    await expect(healthRepository.update(edit)).rejects.toMatchObject({
      code: "P2025",
    });
    await expect(
      healthRepository.delete(other.userId, first.record.id),
    ).rejects.toMatchObject({ code: "P2025" });
    expect(await db.healthRecord.findUnique({ where })).toEqual(before);
    await expect(
      list.execute({ userId: other.userId, animalId: owner.animalId }),
    ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_NOT_FOUND" });
    expect(await list.execute({ userId: other.userId })).toEqual({
      records: [],
      total: 0,
    });
  });

  test("an edit preserves the animal and creation times and refreshes the device edit time", async () => {
    const owner = await account();
    const original = await db.healthRecord.create({
      data: {
        ...owner,
        type: "CHECKUP",
        title: "Revisión",
        status: "SCHEDULED",
        scheduledDate: new Date("2024-02-29"),
        clientCreatedAt: new Date("2024-01-01"),
        clientUpdatedAt: new Date("2024-01-01"),
      },
    });
    const edit = HealthEntity.restore({
      ...original,
      animalId: randomUUID(),
      createdAt: new Date("2023-01-01"),
      title: "Segunda revisión",
      scheduledDate: "2024-03-01",
      performedDate: null,
    });
    await healthRepository.update(edit);
    const saved = await db.healthRecord.findUniqueOrThrow({
      where: { id: original.id },
    });
    expect(saved).toMatchObject({
      ...owner,
      title: edit.title,
      scheduledDate: new Date("2024-03-01"),
      createdAt: original.createdAt,
      clientCreatedAt: original.clientCreatedAt,
    });
    expect(saved.clientUpdatedAt.getTime()).toBeGreaterThan(
      original.clientUpdatedAt.getTime(),
    );
  });

  test("a performed-only checkup limits birth and exit dates only for its owner and animal", async () => {
    const owner = await account();
    const other = await account();
    await schedule(owner, {
      status: "COMPLETED",
      scheduledDate: null,
      performedDate: "2024-03-01",
    });
    const history = new HealthHistoryPrismaReader(db);
    const { userId, animalId } = owner;
    expect(
      await history.hasDateConflict(userId, animalId, "2024-03-02", null),
    ).toBe(true);
    expect(
      await history.hasDateConflict(userId, animalId, null, "2024-02-29"),
    ).toBe(true);
    expect(
      await history.hasDateConflict(
        userId,
        animalId,
        "2024-03-01",
        "2024-03-01",
      ),
    ).toBe(false);
    expect(
      await history.hasDateConflict(other.userId, animalId, "2024-03-02", null),
    ).toBe(false);
    expect(
      await history.hasDateConflict(userId, other.animalId, "2024-03-02", null),
    ).toBe(false);
  });

  test("queries health history before animal date corrections and returns domain errors", async () => {
    const owner = await account();
    const first = await schedule(owner, {
      status: "COMPLETED",
      scheduledDate: "2021-01-01",
      performedDate: "2022-01-01",
    });
    for (const changes of [
      { birthDate: "2021-01-02" },
      { status: "SOLD" as const, exitDate: "2021-12-31" },
    ]) {
      await expect(
        updateAnimal.execute({
          userId: owner.userId,
          id: owner.animalId,
          ...changes,
        }),
      ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
    }
    await updateAnimal.execute({
      userId: owner.userId,
      id: owner.animalId,
      birthDate: "2021-01-01",
      status: "DECEASED",
      exitDate: "2022-01-01",
    });
    await expect(
      update.execute({
        userId: owner.userId,
        id: first.record.id,
        performedDate: "2022-01-02",
      }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
    await expect(
      updateAnimal.execute({
        userId: owner.userId,
        id: owner.animalId,
        birthDate: null,
        exitDate: null,
      }),
    ).resolves.toBeDefined();
  });

  test("retains cancelled and pending chronology without requiring scheduled dates before exit", async () => {
    const owner = await account();
    const first = await schedule(owner, { scheduledDate: "2021-01-01" });
    await cancel.execute({ userId: owner.userId, id: first.record.id });
    await expect(
      updateAnimal.execute({
        userId: owner.userId,
        id: owner.animalId,
        birthDate: "2021-01-02",
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
    const pending = await schedule(owner, { scheduledDate: "2099-01-01" });
    await updateAnimal.execute({
      userId: owner.userId,
      id: owner.animalId,
      status: "SOLD",
      exitDate: "2020-06-01",
    });
    expect(
      (await get.execute(owner.userId, pending.record.id)).record.status,
    ).toBe("SCHEDULED");
    expect(
      await upcoming.execute({
        userId: owner.userId,
        animalId: owner.animalId,
      }),
    ).toEqual({ records: [], total: 0 });
    await cancel.execute({ userId: owner.userId, id: pending.record.id });
  });

  test("combines inclusive ranges and null exclusions in SQL with stable pages and totals", async () => {
    const owner = await account();
    await schedule(owner, {
      status: "COMPLETED",
      scheduledDate: null,
      performedDate: "2024-03-01",
    });
    const a = await schedule(owner, {
      status: "COMPLETED",
      performedDate: "2024-03-01",
    });
    const b = await schedule(owner, {
      status: "COMPLETED",
      performedDate: "2024-03-01",
    });
    await schedule(owner, {
      status: "COMPLETED",
      performedDate: "2024-03-01",
      type: "TREATMENT",
    });
    await schedule(owner);
    const query = {
      userId: owner.userId,
      animalId: owner.animalId,
      status: "COMPLETED" as const,
      type: "CHECKUP" as const,
      scheduledFrom: "2024-02-29",
      scheduledTo: "2024-02-29",
      performedFrom: "2024-03-01",
      performedTo: "2024-03-01",
    };
    const page = await list.execute({ ...query, limit: 1 });
    const rest = await list.execute({ ...query, limit: 1, offset: 1 });
    expect(page.total).toBe(2);
    expect(page.records).toHaveLength(1);
    expect(rest.records).toHaveLength(1);
    expect(
      [page.records[0].record.id, rest.records[0].record.id].sort(),
    ).toEqual([a.record.id, b.record.id].sort());
    expect(await list.execute({ ...query, offset: 10 })).toEqual({
      records: [],
      total: 2,
    });
    const all = await list.execute({ userId: owner.userId });
    const ordered = [...all.records].sort(
      (left, right) =>
        right.record.createdAt.getTime() - left.record.createdAt.getTime() ||
        left.record.id.localeCompare(right.record.id),
    );
    expect(all.records.map((item) => item.record.id)).toEqual(
      ordered.map((item) => item.record.id),
    );
  });

  test("agenda includes overdue and day 30 but excludes final states and inactive animals", async () => {
    const owner = await account();
    const today = new Date().toISOString().slice(0, 10);
    const day30 = new Date(`${today}T00:00:00Z`);
    day30.setUTCDate(day30.getUTCDate() + 30);
    const day31 = new Date(day30);
    day31.setUTCDate(day31.getUTCDate() + 1);
    const overdue = await schedule(owner, { scheduledDate: "2020-01-01" });
    const current = await schedule(owner, { scheduledDate: today });
    const edge = await schedule(owner, {
      scheduledDate: day30.toISOString().slice(0, 10),
    });
    const later = await schedule(owner, {
      scheduledDate: day31.toISOString().slice(0, 10),
    });
    const cancelled = await schedule(owner);
    await cancel.execute({ userId: owner.userId, id: cancelled.record.id });
    await schedule(owner, { status: "COMPLETED", performedDate: "2024-03-01" });
    const page = await upcoming.execute({ userId: owner.userId });
    expect(page.records.map((item) => item.record.id)).toEqual([
      overdue.record.id,
      current.record.id,
      edge.record.id,
    ]);
    expect(page.total).toBe(3);
    const fromToday = await upcoming.execute({
      userId: owner.userId,
      scheduledFrom: today,
    });
    expect(fromToday.records.map((item) => item.record.id)).toEqual([
      current.record.id,
      edge.record.id,
      later.record.id,
    ]);
    await updateAnimal.execute({
      userId: owner.userId,
      id: owner.animalId,
      status: "SOLD",
    });
    expect(await upcoming.execute({ userId: owner.userId })).toEqual({
      records: [],
      total: 0,
    });
    expect((await list.execute({ userId: owner.userId })).total).toBe(6);
  });

  test("rolls back rows, owner versions and snapshots together", async () => {
    const owner = await account();
    const first = await schedule(owner);
    const before = await db.syncRecord.findMany({
      where: { userId: owner.userId },
      orderBy: { recordId: "asc" },
    });
    const clock = await db.syncClock.findUniqueOrThrow({
      where: { userId: owner.userId },
    });
    await expect(
      healthUnitOfWork.withOwnerTransaction(
        owner.userId,
        async ({ animals, health }) => {
          expect(
            await animals.findById(owner.userId, owner.animalId),
          ).not.toBeNull();
          await health.delete(owner.userId, first.record.id);
          throw new Error("rollback");
        },
      ),
    ).rejects.toThrow("rollback");
    expect((await get.execute(owner.userId, first.record.id)).record.id).toBe(
      first.record.id,
    );
    expect(
      await db.syncRecord.findMany({
        where: { userId: owner.userId },
        orderBy: { recordId: "asc" },
      }),
    ).toEqual(before);
    expect(
      await db.syncClock.findUniqueOrThrow({ where: { userId: owner.userId } }),
    ).toEqual(clock);
  });

  test("health references restrict animal deletion until a tracked physical health deletion", async () => {
    const owner = await account();
    const first = await schedule(owner);
    await expect(
      deleteAnimal.execute(owner.userId, owner.animalId),
    ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    await expect(
      updateAnimal.execute({
        userId: owner.userId,
        id: owner.animalId,
        sex: "MALE",
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    await remove.execute(owner.userId, first.record.id);
    expect(
      await db.syncRecord.findUniqueOrThrow({
        where: {
          tableName_recordId: {
            tableName: "health_records",
            recordId: first.record.id,
          },
        },
      }),
    ).toMatchObject({ deleted: true, data: null });
    await expect(
      remove.execute(owner.userId, first.record.id),
    ).rejects.toMatchObject({ code: "HEALTH_NOT_FOUND" });
    await deleteAnimal.execute(owner.userId, owner.animalId);
  });

  test("serializes complete versus cancel and preserves disjoint concurrent corrections", async () => {
    const owner = await account();
    const first = await schedule(owner);
    const results = await Promise.allSettled([
      complete.execute({
        userId: owner.userId,
        id: first.record.id,
        performedDate: "2024-03-01",
      }),
      cancel.execute({ userId: owner.userId, id: first.record.id }),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === "rejected"),
    ).toMatchObject({ reason: { code: "HEALTH_INVALID_STATE" } });
    await Promise.all([
      update.execute({
        userId: owner.userId,
        id: first.record.id,
        title: "Corregida",
      }),
      update.execute({
        userId: owner.userId,
        id: first.record.id,
        notes: "Nueva nota",
      }),
    ]);
    expect(
      (await get.execute(owner.userId, first.record.id)).record,
    ).toMatchObject({ title: "Corregida", notes: "Nueva nota" });
  });

  test.each(["birth", "exit", "delete"] as const)(
    "coordinates Health with a concurrent Animal %s mutation",
    async (kind) => {
      const owner = await account();
      const pending = kind === "exit" ? await schedule(owner) : null;
      const healthWrite = () =>
        pending
          ? complete.execute({
              userId: owner.userId,
              id: pending.record.id,
              performedDate: "2023-01-01",
            })
          : schedule(owner, {
              status: "COMPLETED",
              scheduledDate: null,
              performedDate: "2021-01-01",
            });
      const animalWrite = () =>
        kind === "delete"
          ? deleteAnimal.execute(owner.userId, owner.animalId)
          : updateAnimal.execute({
              userId: owner.userId,
              id: owner.animalId,
              ...(kind === "birth"
                ? { birthDate: "2022-01-01" }
                : { status: "SOLD" as const, exitDate: "2022-01-01" }),
            });
      const results = await Promise.allSettled([healthWrite(), animalWrite()]);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      const rejected = results.find((result) => result.status === "rejected");
      expect(rejected).toMatchObject({
        reason: {
          code: expect.stringMatching(
            kind === "delete"
              ? /^(ANIMAL_IN_USE|HEALTH_ANIMAL_NOT_FOUND)$/
              : /^(ANIMAL_INVALID_DATES|HEALTH_INVALID_DATES)$/,
          ),
        },
      });
    },
  );
});
