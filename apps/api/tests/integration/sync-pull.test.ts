import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { createSyncDatabase, syncIntegration } from "./sync-database";
import {
  PullSyncUseCase,
  PushSyncUseCase,
} from "@ayllugen/core/sync/application/use-cases/index";
import { SyncPrismaUnitOfWork } from "../../src/infrastructure/database/SyncPrismaUnitOfWork";
import type { PrismaClient } from "../../src/infrastructure/database/prisma/generated/client";
import { SyncPrismaReader } from "../../src/modules/sync/infrastructure/persistence/SyncPrismaReader";
import { SyncController } from "../../src/modules/sync/presentation/http/SyncController";
import { syncPullResponseSchema } from "../../src/modules/sync/presentation/http/syncSchema";
import example from "../../../../docs/sync/examples/sync-pull.json";

syncIntegration("Sync Pull snapshots in PostgreSQL", () => {
  let close: () => Promise<void>;
  let pool: Pool;
  let db: PrismaClient;
  let dni = 82000000;

  beforeAll(async () => {
    ({ pool, db, close } = await createSyncDatabase());
  }, 60000);
  afterAll(async () => close?.());

  async function account() {
    const user = await db.user.create({
      data: { dni: String(dni++), password: "hash" },
    });
    return user.id;
  }

  async function pull(
    userId: string,
    lastPulledAt: number | null = null,
    client = db,
  ) {
    const controller = new SyncController({
      pullSyncUseCase: new PullSyncUseCase(new SyncPrismaReader(client)),
      pushSyncUseCase: new PushSyncUseCase(new SyncPrismaUnitOfWork(client)),
    });
    const result = await controller.pull(userId, {
      lastPulledAt,
      schemaVersion: 1,
      migration: null,
    });
    return syncPullResponseSchema.parse(result.body);
  }

  test("projects all six collections including calendar dates, client times and independent birth links", async () => {
    const userId = await account();
    const {
      species,
      animals,
      health_records,
      breedings,
      matings,
      breeding_offspring,
    } = example.changes;
    const [dam, kid] = animals.updated;
    const cycle = breedings.updated[0];
    const common = (row: {
      id: string;
      created_at: number;
      updated_at: number;
    }) => ({
      id: row.id,
      clientCreatedAt: new Date(row.created_at),
      clientUpdatedAt: new Date(row.updated_at),
    });
    const speciesId = species.updated[0].id;
    await db.species.create({
      data: { ...common(species.updated[0]), userId, name: "Ovino" },
    });
    await db.animal.create({
      data: {
        ...common(dam),
        userId,
        speciesId,
        sex: "FEMALE",
        code: "M01",
        birthDate: new Date("2021-04-30"),
      },
    });
    await db.animal.create({
      data: {
        ...common(kid),
        userId,
        speciesId,
        sex: "MALE",
        code: "C01",
        motherId: dam.id,
        birthDate: new Date("2024-06-01"),
      },
    });
    await db.healthRecord.create({
      data: {
        ...common(health_records.updated[0]),
        userId,
        animalId: kid.id,
        type: "CHECKUP",
        title: "Revisión de la cría",
        status: "SCHEDULED",
        scheduledDate: new Date("2024-06-08"),
      },
    });
    await db.breeding.create({
      data: {
        ...common(cycle),
        userId,
        femaleId: dam.id,
        status: "DELIVERED",
        confirmationDate: new Date("2024-02-29"),
        expectedDeliveryDate: new Date("2024-06-02"),
        outcomeDate: new Date("2024-06-01"),
        liveBirths: 1,
        stillbirths: 0,
        matings: {
          create: {
            ...common(matings.updated[0]),
            matingDate: new Date("2024-01-05"),
            method: "NATURAL",
          },
        },
        offspring: {
          create: {
            ...common(breeding_offspring.updated[0]),
            animalId: kid.id,
          },
        },
      },
    });
    await db.productionRecord.create({
      data: {
        userId,
        animalId: dam.id,
        type: "WEIGHT",
        date: new Date(),
        value: 45,
        unit: "kg",
      },
    });
    const initial = await pull(userId);
    expect(initial.changes).toEqual(example.changes);
    expect(await pull(userId, 0)).toEqual(initial);
    const empty = await pull(userId, initial.timestamp);
    expect(empty.timestamp).toBe(initial.timestamp);
    for (const changes of Object.values(empty.changes))
      expect(changes).toEqual({ created: [], updated: [], deleted: [] });

    await db.breedingOffspring.delete({
      where: { id: breeding_offspring.updated[0].id },
    });
    await db.breeding.delete({ where: { id: cycle.id } });
    const delta = await pull(userId, initial.timestamp);
    expect(delta.changes.breedings.deleted).toEqual([cycle.id]);
    expect(delta.changes.matings.deleted).toEqual([matings.updated[0].id]);
    expect(delta.changes.breeding_offspring.deleted).toEqual([
      breeding_offspring.updated[0].id,
    ]);
    expect(delta.changes.animals.deleted).toEqual([]);
    expect((await pull(userId)).changes.breedings.deleted).toEqual([]);
  });

  test("isolates accounts and returns new and edited rows together, including inactive animals", async () => {
    const userId = await account();
    const foreign = await account();
    const start = await pull(userId);
    const species = await db.species.create({
      data: { userId, name: "Ovino" },
    });
    await db.species.create({ data: { userId: foreign, name: "Ajena" } });
    await db.species.update({
      where: { id: species.id },
      data: { name: "OVINO" },
    });
    const created = await pull(userId, start.timestamp);
    expect(created.changes.species.created).toEqual([]);
    expect(created.changes.species.updated).toMatchObject([{ name: "OVINO" }]);
    await db.species.update({
      where: { id: species.id },
      data: { description: "Activa" },
    });
    for (const status of ["SOLD", "DECEASED"] as const) {
      await db.animal.create({
        data: {
          userId,
          speciesId: species.id,
          code: status,
          status,
          sex: "MALE",
        },
      });
    }
    const delta = await pull(userId, created.timestamp);
    expect(delta.changes.species.updated).toMatchObject([
      { id: species.id, description: "Activa" },
    ]);
    expect(delta.changes.animals.updated.map((a) => a.status)).toEqual([
      "SOLD",
      "DECEASED",
    ]);
    const other = await pull(foreign);
    expect(other.changes.species.updated).toMatchObject([{ name: "Ajena" }]);
    expect(other.changes.animals.updated).toEqual([]);
  });

  test("a change committed between clock and record reads is visible only on the following Pull", async () => {
    const userId = await account();
    const species = await db.species.create({
      data: { userId, name: "Antes" },
    });
    const before = await pull(userId);
    // Use a separate connection to commit after the reader acquired its snapshot.
    const interleaved = db.$extends({
      query: {
        syncRecord: {
          async findMany({ args, query }) {
            await db.species.update({
              where: { id: species.id },
              data: { name: "Después" },
            });
            return query(args);
          },
        },
      },
    });
    const during = await pull(
      userId,
      null,
      interleaved as unknown as PrismaClient,
    );
    expect(during).toEqual(before);
    const next = await pull(userId, during.timestamp);
    expect(next.timestamp).toBeGreaterThan(during.timestamp);
    expect(next.changes.species.updated).toMatchObject([
      { id: species.id, name: "Después" },
    ]);
  });

  test("fails closed on a missing clock or mismatched owner in the stored snapshot", async () => {
    const userId = await account();
    await db.species.create({ data: { userId, name: "Ovino" } });
    await pool.query(
      `UPDATE sync_records SET data=jsonb_set(data,'{userId}',to_jsonb($2::text)) WHERE "userId"=$1`,
      [userId, randomUUID()],
    );
    await expect(pull(userId)).rejects.toThrow(
      "Invalid synchronization snapshot",
    );
    await db.syncClock.delete({ where: { userId } });
    await expect(pull(userId)).rejects.toThrow("Invalid synchronization clock");
  });
});
