import type { IHealthTransaction } from "@ayllugen/core/health/application/ports/HealthUnitOfWork";
import type { PrismaClient } from "../../../src/infrastructure/database/prisma/generated/client";
import { HealthPrismaUnitOfWork } from "../../../src/infrastructure/database/HealthPrismaUnitOfWork";
import { AnimalPrismaRepository } from "../../../src/modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { HealthPrismaRepository } from "../../../src/modules/health/infrastructure/persistence/HealthPrismaRepository";

describe("Health unit of work boundaries", () => {
  test("awaits the owner lock and binds both repositories to the same local client", async () => {
    const events: string[] = [];
    let releaseLock!: () => void;
    const lock = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const transaction = {
      $queryRaw: jest.fn(async () => {
        events.push("lock");
        await lock;
        return [{ userId: "owner" }];
      }),
      animal: {
        findFirst: jest.fn(async () => {
          events.push("animal");
          return null;
        }),
      },
      healthRecord: {
        findFirst: jest.fn(async () => {
          events.push("health");
          return null;
        }),
        delete: jest.fn(async () => {
          events.push("delete");
        }),
      },
    };
    const rootAnimalRead = jest.fn().mockResolvedValue(null);
    const rootHealthRead = jest.fn().mockResolvedValue(null);
    const client = {
      $transaction: jest.fn(async (operation) => {
        const result = await operation(transaction);
        events.push("commit");
        return result;
      }),
      animal: { findFirst: rootAnimalRead },
      healthRecord: { findFirst: rootHealthRead },
    };
    const db = client as unknown as PrismaClient;
    const animals = new AnimalPrismaRepository(db);
    const health = new HealthPrismaRepository(db);
    const unitOfWork = new HealthPrismaUnitOfWork(db);
    const contexts: IHealthTransaction[] = [];
    const operation = jest.fn(async (stores: IHealthTransaction) => {
      contexts.push(stores);
      await stores.animals.findById("owner", "animal");
      await stores.health.findById("owner", "health");
      await stores.health.delete("owner", "health");
      return "saved";
    });
    const pending = unitOfWork.withOwnerTransaction("owner", operation);
    expect(events).toEqual(["lock"]);
    expect(operation).not.toHaveBeenCalled();
    releaseLock();
    await expect(pending).resolves.toBe("saved");
    await unitOfWork.withOwnerTransaction("owner", operation);
    expect(contexts[0].animals).not.toBe(contexts[1].animals);
    expect(contexts[0].health).not.toBe(contexts[1].health);
    expect(events).toEqual([
      "lock",
      "animal",
      "health",
      "delete",
      "commit",
      "lock",
      "animal",
      "health",
      "delete",
      "commit",
    ]);
    expect(client.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "ReadCommitted",
    });
    expect(transaction.$queryRaw.mock.calls[0].slice(1)).toEqual(["owner"]);
    expect(transaction.animal.findFirst).toHaveBeenCalledWith({
      where: { userId: "owner", id: "animal" },
    });
    expect(transaction.healthRecord.delete).toHaveBeenCalledWith({
      where: { userId: "owner", id: "health" },
    });
    expect(rootAnimalRead).not.toHaveBeenCalled();
    expect(rootHealthRead).not.toHaveBeenCalled();
    await animals.findById("other", "animal");
    await health.findById("other", "health");
    expect(rootAnimalRead).toHaveBeenCalledWith({
      where: { userId: "other", id: "animal" },
    });
    expect(rootHealthRead).toHaveBeenCalledWith({
      where: { userId: "other", id: "health" },
    });
  });

  test("refuses missing locks and propagates callback and commit failures", async () => {
    const transaction = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const runTransaction = jest.fn(async (operation) => operation(transaction));
    const unitOfWork = new HealthPrismaUnitOfWork({
      $transaction: runTransaction,
    } as unknown as PrismaClient);
    const operation = jest.fn();
    await expect(
      unitOfWork.withOwnerTransaction("owner", operation),
    ).rejects.toThrow("Owner transaction lock is unavailable.");
    expect(operation).not.toHaveBeenCalled();
    transaction.$queryRaw.mockResolvedValue([{ userId: "owner" }]);
    const failure = new Error("rollback");
    await expect(
      unitOfWork.withOwnerTransaction("owner", async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    runTransaction.mockImplementationOnce(async (callback) => {
      await callback(transaction);
      throw failure;
    });
    await expect(
      unitOfWork.withOwnerTransaction("owner", async () => "saved"),
    ).rejects.toBe(failure);
  });

  test("overlapping operations keep their own transaction clients", async () => {
    const makeTransaction = (userId: string) => ({
      $queryRaw: jest.fn().mockResolvedValue([{ userId }]),
      animal: { findFirst: jest.fn().mockResolvedValue(null) },
      healthRecord: { delete: jest.fn().mockResolvedValue(undefined) },
    });
    const first = makeTransaction("first");
    const second = makeTransaction("second");
    const runTransaction = jest
      .fn()
      .mockImplementationOnce(async (operation) => operation(first))
      .mockImplementationOnce(async (operation) => operation(second));
    const unitOfWork = new HealthPrismaUnitOfWork({
      $transaction: runTransaction,
    } as unknown as PrismaClient);
    let resumeFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      resumeFirst = resolve;
    });
    const firstOperation = unitOfWork.withOwnerTransaction(
      "first",
      async (stores) => {
        await gate;
        await stores.animals.findById("first", "a");
        await stores.health.delete("first", "h1");
      },
    );
    await unitOfWork.withOwnerTransaction("second", async (stores) => {
      await stores.animals.findById("second", "b");
      await stores.health.delete("second", "h2");
    });
    resumeFirst();
    await firstOperation;
    expect(first.animal.findFirst).toHaveBeenCalledTimes(1);
    expect(first.animal.findFirst).toHaveBeenCalledWith({
      where: { userId: "first", id: "a" },
    });
    expect(first.healthRecord.delete).toHaveBeenCalledWith({
      where: { userId: "first", id: "h1" },
    });
    expect(second.animal.findFirst).toHaveBeenCalledTimes(1);
    expect(second.animal.findFirst).toHaveBeenCalledWith({
      where: { userId: "second", id: "b" },
    });
    expect(second.healthRecord.delete).toHaveBeenCalledWith({
      where: { userId: "second", id: "h2" },
    });
  });
});
