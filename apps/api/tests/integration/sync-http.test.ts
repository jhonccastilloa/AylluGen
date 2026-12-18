import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { buildContainer } from "../../src/composition/container";
import { buildInfrastructure } from "../../src/composition/infrastructure";
import { SpeciePrismaUnitOfWork } from "../../src/infrastructure/database/SpeciePrismaUnitOfWork";
import { SyncPrismaUnitOfWork } from "../../src/infrastructure/database/SyncPrismaUnitOfWork";
import { SyncPrismaReader } from "../../src/modules/sync/infrastructure/persistence/SyncPrismaReader";
import { SpeciePrismaRepository } from "../../src/modules/specie/infrastructure/persistence/SpeciePrismaRepository";
import { syncPullResponseSchema } from "../../src/modules/sync/presentation/http/syncSchema";
import { createSyncDatabase } from "./sync-database";
import example from "../../../../docs/sync/examples/sync-pull.json";
import incremental from "../../../../docs/sync/examples/sync-push.json";
import App from "../../src/server";

describe("Sync over HTTP and PostgreSQL", () => {
  const infrastructure = buildInfrastructure();
  let database: Awaited<ReturnType<typeof createSyncDatabase>>;
  let server: Server;
  let base: string;
  let dni = 90000000;
  beforeAll(async () => {
    database = await createSyncDatabase();
    const { db } = database;
    const { controllers } = buildContainer({
      ...infrastructure,
      repositories: {
        ...infrastructure.repositories,
        species: new SpeciePrismaRepository(db),
      },
      syncReader: new SyncPrismaReader(db),
      syncUnitOfWork: new SyncPrismaUnitOfWork(db),
      specieUnitOfWork: new SpeciePrismaUnitOfWork(db),
    });
    const app = new App(
      controllers,
      infrastructure.logger,
      infrastructure.shutdown,
    );
    server = await new Promise<Server>((resolve) => {
      const listener = app
        .getApp()
        .listen(0, "127.0.0.1", () => resolve(listener));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  }, 60000);
  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()));
    await database?.close();
    await infrastructure.shutdown();
  });

  async function account() {
    const { id: userId } = await database.db.user.create({
      data: { dni: String(dni++), password: "hash" },
    });
    const token = infrastructure.tokens.issue({ userId }).accessToken;
    const request = (path: string, body: unknown, method = "POST") =>
      fetch(`${base}/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const pull = async (lastPulledAt: number | null = null) => {
      const r = await request("sync/pull", {
        lastPulledAt,
        schemaVersion: 1,
        migration: null,
      });
      expect(r.status).toBe(200);
      return syncPullResponseSchema.parse(await r.json());
    };
    const push = (lastPulledAt: number, changes: unknown) =>
      request("sync/push", { lastPulledAt, changes });
    return { request, push, pull };
  }

  async function confirmed(response: Response) {
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
  }

  test("Pull → Push → Pull covers six collections, lost response, replay, correction and deletion", async () => {
    const { push, pull } = await account();
    const initial = await pull();
    const changes = structuredClone(example.changes);
    Object.assign(changes.animals.updated[0], {
      _status: "created",
      _changed: "code",
    });
    await confirmed(await push(initial.timestamp, changes));
    const stale = await push(initial.timestamp, changes);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: "SYNC_CONFLICT" });
    const first = await pull(initial.timestamp);
    expect(first.changes).toEqual(example.changes);
    await confirmed(await push(first.timestamp, changes));
    expect(await pull(first.timestamp)).toEqual({
      ...initial,
      timestamp: first.timestamp,
    });
    await confirmed(await push(first.timestamp, incremental.changes));
    const delta = await pull(first.timestamp);
    expect(delta.changes).toEqual({
      ...initial.changes,
      ...incremental.changes,
    });
    const id = incremental.changes.health_records.updated[0].id;
    const deletion = {
      health_records: { created: [], updated: [], deleted: [id] },
    };
    await confirmed(await push(delta.timestamp, deletion));
    const last = await pull(delta.timestamp);
    expect(last.changes).toEqual({ ...initial.changes, ...deletion });
    await confirmed(await push(last.timestamp, deletion));
    expect((await pull()).timestamp).toBe(last.timestamp);
  });

  test("REST and Push reject incompatible species before they can block the initial Pull", async () => {
    const { request, push, pull } = await account();
    const row = {
      ...example.changes.species.updated[0],
      id: randomUUID(),
      description: "x".repeat(200),
    };
    const tooLong = { ...row, description: row.description + "x" };
    const invalidId = "01234567-89ab-cdef-0123-456789abcdef";
    const create = (record: typeof row) =>
      push(1, { species: { created: [record], updated: [], deleted: [] } });

    expect(
      (
        await request("species", {
          name: row.name,
          description: tooLong.description,
        })
      ).status,
    ).toBe(400);
    expect((await create(tooLong)).status).toBe(400);
    expect(
      (await request(`species/${invalidId}`, undefined, "GET")).status,
    ).toBe(400);
    expect((await create({ ...row, id: invalidId })).status).toBe(400);
    expect((await pull()).timestamp).toBe(1);

    await confirmed(await create(row));
    const detail = await request(`species/${row.id}`, undefined, "GET");
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      id: row.id,
      description: row.description,
    });
    expect((await pull()).changes.species.updated).toEqual([row]);
  });

  test("REST edits after Pull conflict only with submitted identities; a failed batch has no partial effects", async () => {
    const { request, push, pull } = await account();
    const a = await request("species", { name: "Ovino" });
    expect(a.status).toBe(201);
    const start = await pull();
    const [row] = start.changes.species.updated;
    expect(
      (await request(`species/${row.id}`, { name: "Ovejas" }, "PUT")).status,
    ).toBe(200);
    const b = { ...row, id: randomUUID(), name: "Bovino" };
    const conflict = await push(start.timestamp, {
      species: { created: [b], updated: [row], deleted: [] },
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({
      code: "SYNC_CONFLICT",
      error: expect.any(String),
      table: "species",
      id: row.id,
    });
    expect((await pull()).changes.species.updated).toMatchObject([
      { name: "Ovejas" },
    ]);
    await confirmed(
      await push(start.timestamp, {
        species: { created: [b], updated: [], deleted: [] },
      }),
    );
    const after = await pull();
    const duplicate = { ...b, id: randomUUID(), name: "BOVINO" };
    const invalid = await push(after.timestamp, {
      species: {
        created: [{ ...b, id: randomUUID(), name: "Alpaca" }, duplicate],
        updated: [],
        deleted: [],
      },
    });
    expect(invalid.status).toBe(409);
    expect(await invalid.json()).toMatchObject({
      code: "SPECIE_DUPLICATE",
      table: "species",
      id: duplicate.id,
    });
    expect(await pull()).toEqual(after);
  });

  test("the token determines ownership and future checkpoints do not advance the clock", async () => {
    const owner = await account(),
      other = await account();
    const row = { ...example.changes.species.updated[0], id: randomUUID() };
    const data = { species: { created: [row], updated: [], deleted: [] } };
    await confirmed(await owner.push(1, data));
    const reserved = await other.push(1, data);
    expect(reserved.status).toBe(409);
    expect(await reserved.json()).toMatchObject({
      code: "SYNC_ID_UNAVAILABLE",
    });
    const animal = {
      ...example.changes.animals.updated[0],
      id: randomUUID(),
      species_id: row.id,
    };
    const missing = await other.push(1, {
      animals: { created: [animal], updated: [], deleted: [] },
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      code: "ANIMAL_SPECIES_NOT_FOUND",
      table: "animals",
      id: animal.id,
    });
    const future = await other.push(2, {});
    expect(future.status).toBe(409);
    expect(await future.json()).toMatchObject({ code: "SYNC_CURSOR_AHEAD" });
    expect((await other.pull()).timestamp).toBe(1);
    expect((await owner.pull()).changes.species.updated).toEqual([row]);
  });

  test("a history larger than 100 KiB is committed across multiple insert batches and replayed intact", async () => {
    const { push, pull } = await account();
    const [specie] = example.changes.species.updated;
    const species = { ...specie, id: randomUUID() };
    const animal = {
      ...example.changes.animals.updated[0],
      id: randomUUID(),
      species_id: species.id,
    };
    const records = Array.from({ length: 505 }, () => ({
      ...example.changes.health_records.updated[0],
      id: randomUUID(),
      animal_id: animal.id,
      notes: "a".repeat(300),
    }));
    const created = (...rows: unknown[]) => ({
      created: rows,
      updated: [],
      deleted: [],
    });
    const data = {
      species: created(species),
      animals: created(animal),
      health_records: created(...records),
    };
    expect(Buffer.byteLength(JSON.stringify(data))).toBeGreaterThan(100 * 1024);
    await confirmed(await push(1, data));
    const first = await pull();
    expect(first.changes.health_records.updated).toEqual(records);
    await confirmed(await push(first.timestamp, data));
    expect((await pull(first.timestamp)).timestamp).toBe(first.timestamp);
  }, 30000);
});
