import type { PrismaClient } from "../../../src/infrastructure/database/prisma/generated/client";
import { AnimalPrismaRepository } from "../../../src/modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { AnimalPrismaUnitOfWork } from "../../../src/infrastructure/database/AnimalPrismaUnitOfWork";
import { HealthHistoryPrismaReader } from "../../../src/modules/health/infrastructure/persistence/HealthHistoryPrismaReader";
import { UpdateAnimalUseCase } from "@ayllugen/core/animal/application/use-cases/UpdateAnimalUseCase";
import { AnimalEntity } from "@ayllugen/core/animal/domain/entities/AnimalEntity";

describe("Animal persistence boundaries", () => {
  const row = {
    id: "animal",
    userId: "owner",
    code: "A",
    crotal: null,
    speciesId: "species",
    sex: "MALE" as const,
    birthDate: new Date("2020-02-29T00:00:00Z"),
    fatherId: null,
    motherId: null,
    status: "ACTIVE" as const,
    exitDate: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    clientCreatedAt: new Date(),
    clientUpdatedAt: new Date(),
  };

  test("locks before reading and runs all validation and update queries on the same local client", async () => {
    const events: string[] = [];
    const transaction = {
      $queryRaw: jest.fn(async () => {
        events.push("lock");
        return [{ userId: "owner" }];
      }),
      animal: {
        findFirst: jest.fn(async ({ where }) => {
          events.push("animal");
          return where.id || where.code ? row : null;
        }),
        update: jest.fn(async ({ data }) => {
          events.push("update");
          return { ...row, ...data };
        }),
      },
      species: {
        findFirst: jest.fn(async () => {
          events.push("species");
          return { id: "species" };
        }),
      },
      healthRecord: {
        findFirst: jest.fn(async () => {
          events.push("health");
          return null;
        }),
      },
      breeding: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const rootRead = jest.fn().mockResolvedValue(null);
    const client = {
      $transaction: jest.fn(async (operation) => operation(transaction)),
      animal: { findFirst: rootRead },
    };
    const db = client as unknown as PrismaClient;
    const repo = new AnimalPrismaRepository(db);
    const update = new UpdateAnimalUseCase(new AnimalPrismaUnitOfWork(db));
    const animal = await update.execute({
      userId: "owner",
      id: "animal",
      status: "SOLD",
      exitDate: "2021-01-01",
    });
    expect(animal.birthDate).toBe("2020-02-29");
    expect(animal.exitDate).toBe("2021-01-01");
    expect(events[0]).toBe("lock");
    expect(events.at(-1)).toBe("update");
    expect(client.$transaction).toHaveBeenCalledTimes(1);
    expect(client.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "ReadCommitted",
    });
    expect(transaction.$queryRaw.mock.calls[0].slice(1)).toEqual(["owner"]);
    expect(transaction.species.findFirst).toHaveBeenCalledWith({
      where: { userId: "owner", id: "species" },
      select: { id: true },
    });
    expect(transaction.healthRecord.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "owner", animalId: "animal" }),
      }),
    );
    expect(rootRead).not.toHaveBeenCalled();
    expect(transaction.breeding.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "owner" }),
      }),
    );
    await repo.findById("other", "animal");
    expect(rootRead).toHaveBeenCalledWith({
      where: { userId: "other", id: "animal" },
    });
  });

  test("delegates filtering, stable ordering, count and pagination to the database", async () => {
    const findMany = jest.fn().mockResolvedValue([row]);
    const count = jest.fn().mockResolvedValue(5);
    const repo = new AnimalPrismaRepository({
      animal: { findMany, count },
    } as unknown as PrismaClient);
    const result = await repo.list("owner", {
      sex: "MALE",
      status: "ACTIVE",
      search: "A_%",
      parentId: "parent",
      limit: 2,
      offset: 3,
    });
    const call = findMany.mock.calls[0][0];
    expect(call).toMatchObject({
      where: { userId: "owner", sex: "MALE", status: "ACTIVE" },
      orderBy: [{ code: "asc" }, { id: "asc" }],
      take: 2,
      skip: 3,
    });
    expect(call.where.AND).toContainEqual({
      OR: [{ fatherId: "parent" }, { motherId: "parent" }],
    });
    expect(call.where.AND[1].OR[0].code.contains).toBe("A\\_\\%");
    expect(count).toHaveBeenCalledWith({ where: call.where });
    expect(result.total).toBe(5);
    expect(result.animals[0].birthDate).toBe("2020-02-29");
  });

  test.each([
    "fatherOf",
    "motherOf",
    "healthRecords",
    "productionRecords",
    "maleBreedings",
    "femaleBreedings",
  ])("detects the %s reference category", async (relation) => {
    const findFirst = jest
      .fn()
      .mockResolvedValue({ _count: { [relation]: 1 } });
    const repo = new AnimalPrismaRepository({
      animal: { findFirst },
    } as unknown as PrismaClient);
    expect(await repo.hasReferences("owner", "animal")).toBe(true);
    expect(findFirst.mock.calls[0][0].select._count.select[relation]).toBe(
      true,
    );
    expect(findFirst.mock.calls[0][0].where).toEqual({
      id: "animal",
      userId: "owner",
    });
  });

  test("recognizes a birth link as the only reference until unlinked", async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({ birthLink: { id: "link" }, _count: {} })
      .mockResolvedValueOnce({ birthLink: null, _count: {} });
    const repo = new AnimalPrismaRepository({
      animal: { findFirst },
    } as unknown as PrismaClient);
    expect(await repo.hasReferences("owner", "animal")).toBe(true);
    expect(findFirst.mock.calls[0][0].select.birthLink).toEqual({
      select: { id: true },
    });
    expect(await repo.hasReferences("owner", "animal")).toBe(false);
  });

  test("maps only business fields and scopes update/delete by owner", async () => {
    const update = jest.fn().mockResolvedValue(row);
    const remove = jest.fn().mockResolvedValue(row);
    const repo = new AnimalPrismaRepository({
      animal: { update, delete: remove },
    } as unknown as PrismaClient);
    const animal = AnimalEntity.restore({ ...row, birthDate: "2020-02-29" });
    await repo.update(animal);
    const call = update.mock.calls[0][0];
    expect(call.where).toEqual({ id: "animal", userId: "owner" });
    expect(call.data.birthDate).toEqual(new Date("2020-02-29T00:00:00Z"));
    expect(call.data).not.toHaveProperty("isFounder");
    expect(call.data).not.toHaveProperty("userId");
    expect(call.data).not.toHaveProperty("deletedAt");
    await repo.delete("owner", "animal");
    expect(remove).toHaveBeenCalledWith({
      where: { id: "animal", userId: "owner" },
    });
  });

  test("checks health dates with strict comparisons, ownership and no status filter", async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: "health" });
    const reader = new HealthHistoryPrismaReader({
      healthRecord: { findFirst },
    } as unknown as PrismaClient);
    expect(
      await reader.hasDateConflict(
        "owner",
        "animal",
        "2020-01-01",
        "2021-01-01",
      ),
    ).toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        userId: "owner",
        animalId: "animal",
        OR: [
          { scheduledDate: { lt: new Date("2020-01-01T00:00:00Z") } },
          { performedDate: { lt: new Date("2020-01-01T00:00:00Z") } },
          { performedDate: { gt: new Date("2021-01-01T00:00:00Z") } },
        ],
      },
      select: { id: true },
    });
    findFirst.mockClear().mockResolvedValue(null);
    expect(await reader.hasDateConflict("owner", "animal", null, null)).toBe(
      false,
    );
    expect(findFirst).not.toHaveBeenCalled();
    expect(
      await reader.hasDateConflict("owner", "animal", null, "2021-01-01"),
    ).toBe(false);
    expect(findFirst.mock.calls[0][0].where.OR).toEqual([
      { performedDate: { gt: new Date("2021-01-01T00:00:00Z") } },
    ]);
  });

  test("does not proceed when the owner lock row is missing", async () => {
    const operation = jest.fn();
    const unitOfWork = new AnimalPrismaUnitOfWork({
      $transaction: jest.fn(async (callback) =>
        callback({ $queryRaw: jest.fn().mockResolvedValue([]) }),
      ),
    } as unknown as PrismaClient);
    await expect(
      unitOfWork.withOwnerTransaction("owner", operation),
    ).rejects.toThrow("Owner transaction lock is unavailable.");
    expect(operation).not.toHaveBeenCalled();
  });
});
