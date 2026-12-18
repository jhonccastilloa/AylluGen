import { randomUUID } from "node:crypto";
import { PullSyncUseCase } from "@ayllugen/core/sync/application/use-cases/index";
import { withSyncPush } from "@ayllugen/core/sync/application/services/withSyncPush";
import { SyncPrismaUnitOfWork } from "../../src/infrastructure/database/SyncPrismaUnitOfWork";
import { SyncPrismaReader } from "../../src/modules/sync/infrastructure/persistence/SyncPrismaReader";
import { SyncDtoMapper } from "../../src/modules/sync/presentation/http/SyncDtoMapper";
import { syncPushRequestSchema } from "../../src/modules/sync/presentation/http/syncSchema";
import { createSyncDatabase } from "./sync-database";
import example from "../../../../docs/sync/examples/sync-pull.json";

describe("Sync Push transaction in PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof createSyncDatabase>>;
  let unit: SyncPrismaUnitOfWork;
  let reader: PullSyncUseCase;
  let dni = 86000000;
  beforeAll(async () => {
    database = await createSyncDatabase();
    unit = new SyncPrismaUnitOfWork(database.db);
    reader = new PullSyncUseCase(new SyncPrismaReader(database.db));
  }, 60000);
  afterAll(async () => database?.close());

  async function account() {
    const user = await database.db.user.create({
      data: { dni: String(dni++), password: "hash" },
    });
    return user.id;
  }
  async function pull(userId: string, lastPulledAt: number | null = null) {
    return SyncDtoMapper.toResponse(
      await reader.execute({ userId, lastPulledAt }),
    );
  }
  const species = (name: string) => ({
    ...example.changes.species.updated[0],
    id: randomUUID(),
    name,
  });
  const add = (...created: unknown[]) => ({
    created,
    updated: [],
    deleted: [],
  });
  const remove = (...deleted: string[]) => ({
    created: [],
    updated: [],
    deleted,
  });
  function input(userId: string, lastPulledAt: number, changes: unknown) {
    return SyncDtoMapper.toPushInput(
      userId,
      syncPushRequestSchema.parse({ lastPulledAt, changes }),
    );
  }
  // Fixtures here are already ordered. This exercises the storage boundary,
  // not the business validation and ordering required by the HTTP endpoint.
  async function store(userId: string, lastPulledAt: number, changes: unknown) {
    await withSyncPush(
      unit,
      input(userId, lastPulledAt, changes),
      async (tx, plan) => {
        await tx.writeAll(plan);
      },
    );
  }

  test("a lost response, another Pull and a replay keep all six collections and the clock stable", async () => {
    const owner = await account();
    await store(owner, 1, example.changes);
    const result = await pull(owner, 1);
    expect(result.changes).toEqual(example.changes);
    expect(result.timestamp).toBe(8);
    await expect(store(owner, 1, example.changes)).rejects.toMatchObject({
      code: "SYNC_CONFLICT",
    });
    await store(owner, result.timestamp, example.changes);
    expect(await pull(owner)).toEqual(result);
    const record = example.changes.health_records.updated[0];
    const edit = {
      ...record,
      title: "Revisión corregida",
      updated_at: record.updated_at - 1,
    };
    await store(owner, result.timestamp, { health_records: add(edit) });
    const delta = await pull(owner, result.timestamp);
    expect(delta.timestamp).toBe(result.timestamp + 1);
    expect(delta.changes.health_records.updated).toEqual([edit]);
    await expect(
      store(owner, delta.timestamp, {
        health_records: add({ ...edit, animal_id: randomUUID() }),
      }),
    ).rejects.toMatchObject({
      code: "SYNC_IMMUTABLE_FIELD",
      target: { table: "health_records", id: record.id },
    });
  });

  test("unknown updated IDs are created, creation time is immutable and deleted IDs cannot be reused", async () => {
    const owner = await account();
    const row = species("Alpaca");
    await store(owner, 1, { species: { ...add(), updated: [row] } });
    expect((await pull(owner)).changes.species.updated).toEqual([row]);
    await expect(
      store(owner, 2, { species: add({ ...row, created_at: 0 }) }),
    ).rejects.toMatchObject({ code: "SYNC_IMMUTABLE_FIELD" });
    const deletion = { species: remove(row.id, randomUUID()) };
    await store(owner, 2, deletion);
    await store(owner, 2, deletion);
    expect((await pull(owner, 2)).changes.species.deleted).toEqual([row.id]);
    await expect(store(owner, 2, { species: add(row) })).rejects.toMatchObject({
      code: "SYNC_CONFLICT",
    });
    await expect(store(owner, 3, { species: add(row) })).rejects.toMatchObject({
      code: "SYNC_ID_UNAVAILABLE",
    });
    expect((await pull(owner)).timestamp).toBe(3);
  });

  test("an unrelated change permits a stale cursor; conflicting changes abort before the first write", async () => {
    const owner = await account();
    const a = species("Alpaca");
    const b = species("Bovino");
    const c = species("Caprino");
    await store(owner, 1, { species: add(a, b) });
    await database.db.species.update({
      where: { id: a.id },
      data: { name: "Alpacas" },
    });
    await store(owner, 3, { species: add({ ...b, name: "Bovinos" }) });
    const apply = jest.fn();
    await expect(
      withSyncPush(
        unit,
        input(owner, 3, { species: { ...add(c), deleted: [a.id] } }),
        apply,
      ),
    ).rejects.toMatchObject({
      code: "SYNC_CONFLICT",
      target: { table: "species", id: a.id },
    });
    expect(apply).not.toHaveBeenCalled();
    expect((await pull(owner)).timestamp).toBe(5);
    await expect(store(owner, 6, {})).rejects.toMatchObject({
      code: "SYNC_CURSOR_AHEAD",
    });
    await store(owner, 5, {});
  });

  test("foreign live rows and tombstones never expose data or permit takeover", async () => {
    const owner = await account(),
      other = await account();
    const row = species("Privada");
    await store(owner, 1, { species: add(row) });
    for (const deleted of [false, true]) {
      if (deleted) await store(owner, 2, { species: remove(row.id) });
      const target = { table: "species" as const, id: row.id };
      const result = await unit.withOwnerTransaction(other, (tx) =>
        tx.readTargets([target], []),
      );
      expect(result).toEqual([{ ...target, available: false }]);
      await expect(
        store(other, 1, { species: add(row) }),
      ).rejects.toMatchObject({ code: "SYNC_ID_UNAVAILABLE" });
      await store(other, 1, { species: remove(row.id) });
      expect((await pull(other)).timestamp).toBe(1);
      expect((await pull(owner)).timestamp).toBe(deleted ? 3 : 2);
    }
  });

  test("a concurrent push sharing the cursor cannot overwrite a committed change", async () => {
    const owner = await account();
    const row = species("Ovino");
    await store(owner, 1, { species: add(row) });
    const results = await Promise.allSettled(
      ["Ovino A", "Ovino B"].map((name) =>
        store(owner, 2, { species: add({ ...row, name }) }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "SYNC_CONFLICT" },
    });
    expect((await pull(owner)).timestamp).toBe(3);
  });

  test("a late uniqueness error rolls back earlier writes, snapshots and versions", async () => {
    const owner = await account();
    await expect(
      store(owner, 1, { species: add(species("Ovino"), species("OVINO")) }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await database.db.species.count({ where: { userId: owner } })).toBe(
      0,
    );
    expect(
      await database.db.syncRecord.count({ where: { userId: owner } }),
    ).toBe(0);
    expect((await pull(owner)).timestamp).toBe(1);
  });

  test("the owner lock spans validation and writes without locking other accounts", async () => {
    const owner = await account();
    const other = await account();
    const lock = (userId: string) =>
      database.pool.query(
        'SELECT version FROM sync_clocks WHERE "userId"=$1 FOR UPDATE NOWAIT',
        [userId],
      );
    await withSyncPush(
      unit,
      input(owner, 1, { species: add(species("Ovino")) }),
      async (tx, plan) => {
        await expect(lock(owner)).rejects.toMatchObject({ code: "55P03" });
        await expect(lock(other)).resolves.toMatchObject({ rowCount: 1 });
        await tx.writeAll([plan[0]]);
        expect((await pull(owner)).timestamp).toBe(1);
      },
    );
    expect((await pull(owner)).timestamp).toBe(2);
  });

  test("a male recorded as the mother fails at commit and rolls back the clock and all rows", async () => {
    const owner = await account();
    const s = species("Ovino");
    // Use an existing parent in the same batch so only the relationship is invalid.
    const male = {
      ...example.changes.animals.updated[0],
      id: randomUUID(),
      species_id: s.id,
      sex: "MALE",
    };
    const child = {
      ...example.changes.animals.updated[1],
      id: randomUUID(),
      species_id: s.id,
      mother_id: male.id,
    };
    let completed = false;
    await expect(
      withSyncPush(
        unit,
        input(owner, 1, { species: add(s), animals: add(male, child) }),
        async (tx, plan) => {
          await tx.writeAll(plan);
          completed = true;
        },
      ),
    ).rejects.toMatchObject({
      cause: {
        originalCode: "23514",
        originalMessage: expect.stringContaining(
          "Invalid animal relationships",
        ),
      },
    });
    expect(completed).toBe(true);
    expect((await pull(owner)).timestamp).toBe(1);
    expect(await database.db.species.count({ where: { userId: owner } })).toBe(
      0,
    );
    expect(await database.db.animal.count({ where: { userId: owner } })).toBe(
      0,
    );
    expect(
      await database.db.syncRecord.count({ where: { userId: owner } }),
    ).toBe(0);
  });

  test("cycle deletion checks implicit matings and a standalone removal is rejected", async () => {
    const owner = await account();
    const speciesId = randomUUID(),
      femaleId = randomUUID(),
      cycle = randomUUID(),
      mating = randomUUID();
    const { db } = database;
    await db.species.create({
      data: { id: speciesId, userId: owner, name: "Ovino" },
    });
    await db.animal.create({
      data: {
        id: femaleId,
        userId: owner,
        code: "M1",
        speciesId,
        sex: "FEMALE",
      },
    });
    await db.breeding.create({
      data: {
        id: cycle,
        userId: owner,
        femaleId,
        status: "MATED",
        matings: { create: { id: mating, matingDate: new Date("2024-01-05") } },
      },
    });
    const before = await pull(owner);
    await expect(
      store(owner, before.timestamp, { matings: remove(mating) }),
    ).rejects.toMatchObject({ code: "SYNC_INVALID_MATING_CHANGE" });
    await db.mating.update({
      where: { id: mating },
      data: { notes: "Corregido" },
    });
    await expect(
      store(owner, before.timestamp, { breedings: remove(cycle) }),
    ).rejects.toMatchObject({
      code: "SYNC_CONFLICT",
      target: { table: "matings", id: mating },
    });
    const latest = await pull(owner);
    await store(owner, latest.timestamp, {
      breedings: remove(cycle),
      matings: remove(mating),
    });
    const delta = await pull(owner, latest.timestamp);
    expect(delta.timestamp).toBe(latest.timestamp + 2);
    expect(delta.changes.matings.deleted).toEqual([mating]);
    expect(delta.changes.breedings.deleted).toEqual([cycle]);
  });
});
