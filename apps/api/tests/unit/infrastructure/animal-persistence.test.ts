import type { PrismaClient } from "../../../src/infrastructure/database/prisma/generated/client";
import { AnimalPrismaRepository } from "../../../src/modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { AnimalPrismaUnitOfWork } from "../../../src/infrastructure/database/AnimalPrismaUnitOfWork";
import { HealthHistoryPrismaReader } from "../../../src/modules/health/infrastructure/persistence/HealthHistoryPrismaReader";
import { UpdateAnimalUseCase } from "@ayllugen/core/animal/application/use-cases/UpdateAnimalUseCase";

describe("Animal persistence boundaries", () => {
  test("locks before reading and runs all validation and update queries on the same local client", async () => {
    const row = {
      id: "animal",
      userId: "owner",
      code: "A",
      crotal: null,
      speciesId: "species",
      sex: "MALE",
      birthDate: new Date("2020-02-29T00:00:00Z"),
      fatherId: null,
      motherId: null,
      status: "ACTIVE",
      exitDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const events: string[] = [];
    const query = (name: string, result: unknown) =>
      jest.fn(async () => {
        events.push(name);
        return result;
      });
    const transaction = {
      $queryRaw: query("lock", [{ version: 1n }]),
      animal: {
        findFirst: query("animal", row),
        update: query("update", {
          ...row,
          status: "SOLD",
          exitDate: new Date("2021-01-01"),
        }),
      },
      species: { findFirst: query("species", { id: row.speciesId }) },
      healthRecord: { findFirst: query("health", null) },
      breeding: { findFirst: query("breeding", null) },
    };
    const rootRead = jest.fn().mockResolvedValue(null);
    const client = {
      $transaction: jest.fn(async (operation) => operation(transaction)),
      animal: { findFirst: rootRead },
    };
    const db = client as unknown as PrismaClient;
    const repo = new AnimalPrismaRepository(db);
    const update = new UpdateAnimalUseCase(new AnimalPrismaUnitOfWork(db));
    await update.execute({
      userId: "owner",
      id: "animal",
      status: "SOLD",
      exitDate: "2021-01-01",
    });
    expect(events[0]).toBe("lock");
    expect(events).toEqual(
      expect.arrayContaining(["animal", "species", "health", "breeding"]),
    );
    expect(events.at(-1)).toBe("update");
    expect(client.$transaction).toHaveBeenCalledTimes(1);
    expect(client.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "ReadCommitted",
    });
    expect(transaction.$queryRaw.mock.calls[0].slice(1)).toEqual(["owner"]);
    expect(rootRead).not.toHaveBeenCalled();
    await repo.findById("other", "animal");
    expect(rootRead).toHaveBeenCalledTimes(1);
  });

  test("skips health history reads when neither date is bounded", async () => {
    const findFirst = jest.fn();
    const reader = new HealthHistoryPrismaReader({
      healthRecord: { findFirst },
    } as unknown as PrismaClient);
    expect(await reader.hasDateConflict("owner", "animal", null, null)).toBe(
      false,
    );
    expect(findFirst).not.toHaveBeenCalled();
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
