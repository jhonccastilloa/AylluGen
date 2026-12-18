import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import type { PoolClient } from "pg";

const connectionString = process.env.HEALTH_TEST_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;

interface IHealthData {
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED";
  scheduledDate?: string | null;
  performedDate?: string | null;
  title?: string;
  notes?: string | null;
  cancellationReason?: string | null;
}

integration("Health PostgreSQL schema and lifecycle migration", () => {
  const schema = `health_test_${randomUUID().replaceAll("-", "")}`;
  const legacyOwner = randomUUID();
  const legacySpecies = randomUUID();
  const legacyAnimal = randomUUID();
  const legacyProduction = randomUUID();
  const legacyRecords = [randomUUID(), randomUUID(), randomUUID()];
  let pool: Pool;
  let nextDni = 40000000;
  let previousVersion: string;
  let previousHealthSnapshots: Record<string, unknown>[];
  let previousOtherSnapshots: Record<string, unknown>[];

  beforeAll(async () => {
    pool = new Pool({
      connectionString,
      connectionTimeoutMillis: 5000,
      options: `-c search_path=${schema} -c statement_timeout=15000`,
    });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const client = await pool.connect();
    try {
      const root = path.resolve(__dirname, "../../prisma/migrations");
      const dirs = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      for (const dir of dirs) {
        if (dir === "20261114000000_health_lifecycle") {
          await client.query(
            `INSERT INTO users(id,dni,password,"updatedAt") VALUES ($1,'39999999','hash',now())`,
            [legacyOwner],
          );
          await client.query(
            `INSERT INTO species(id,name,"userId","updatedAt") VALUES ($1,'Alpaca',$2,now())`,
            [legacySpecies, legacyOwner],
          );
          await client.query(
            `INSERT INTO animals(id,code,sex,"speciesId","userId","birthDate","updatedAt")
             VALUES ($1,'LEGACY','FEMALE',$2,$3,'2020-01-01',now())`,
            [legacyAnimal, legacySpecies, legacyOwner],
          );
          await client.query(
            `INSERT INTO production_records(id,"animalId",type,date,value,unit,"userId","updatedAt")
             VALUES ($1,$2,'WEIGHT','2021-01-01',10,'kg',$3,now())`,
            [legacyProduction, legacyAnimal, legacyOwner],
          );
          for (const [index, id] of legacyRecords.entries()) {
            await client.query(
              `INSERT INTO health_records(id,"animalId",type,date,"nextDueDate",completed,"userId","updatedAt")
               VALUES ($1,$2,'CHECKUP','2021-01-01','2022-01-01',$3,$4,now())`,
              [id, legacyAnimal, index !== 1, legacyOwner],
            );
          }
          await client.query("DELETE FROM health_records WHERE id = $1", [
            legacyRecords[2],
          ]);
          previousVersion = (
            await client.query(
              'SELECT version::text FROM sync_clocks WHERE "userId" = $1',
              [legacyOwner],
            )
          ).rows[0].version;
          previousHealthSnapshots = (
            await client.query(
              `SELECT "recordId", "userId" FROM sync_records
               WHERE "tableName" = 'health_records' ORDER BY "recordId"`,
            )
          ).rows;
          previousOtherSnapshots = (
            await client.query(
              `SELECT "tableName", "recordId", "userId", version, deleted, data, "changedAt"
               FROM sync_records WHERE "tableName" <> 'health_records' ORDER BY "recordId"`,
            )
          ).rows;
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
  }, 60000);

  afterAll(async () => {
    if (pool) {
      try {
        await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await pool.end();
      }
    }
  });

  const account = async () => {
    const userId = randomUUID();
    const speciesId = randomUUID();
    const animalId = randomUUID();
    await pool.query(
      `INSERT INTO users(id,dni,password,"updatedAt") VALUES ($1,$2,'hash',now())`,
      [userId, String(nextDni++)],
    );
    await pool.query(
      `INSERT INTO species(id,name,"userId","updatedAt") VALUES ($1,'Alpaca',$2,now())`,
      [speciesId, userId],
    );
    await pool.query(
      `INSERT INTO animals(id,code,sex,"speciesId","userId","birthDate","updatedAt")
       VALUES ($1,'A-1','FEMALE',$2,$3,'2020-01-01',now())`,
      [animalId, speciesId, userId],
    );
    return { userId, animalId };
  };

  const record = async (
    owner: { userId: string; animalId: string },
    data: IHealthData,
    client: Pool | PoolClient = pool,
    id = randomUUID(),
  ) => {
    await client.query(
      `INSERT INTO health_records(id,"animalId","userId",type,title,status,
        "scheduledDate","performedDate",notes,"cancellationReason","updatedAt")
       VALUES ($1,$2,$3,'CHECKUP',$4,$5,$6,$7,$8,$9,now())`,
      [
        id,
        owner.animalId,
        owner.userId,
        data.title ?? "Revisión general",
        data.status,
        data.scheduledDate ?? null,
        data.performedDate ?? null,
        data.notes ?? null,
        data.cancellationReason ?? null,
      ],
    );
    return id;
  };

  test("resets only legacy health rows, preserving tombstones, identities and other snapshots", async () => {
    expect((await pool.query("SELECT id FROM health_records")).rows).toEqual(
      [],
    );
    expect(
      (
        await pool.query(
          `SELECT "recordId", "userId" FROM sync_records
           WHERE "tableName" = 'health_records' ORDER BY "recordId"`,
        )
      ).rows,
    ).toEqual(previousHealthSnapshots);
    const tombstones = await pool.query(
      `SELECT deleted, data FROM sync_records WHERE "tableName" = 'health_records'`,
    );
    expect(tombstones.rows).toEqual(
      legacyRecords.map(() => ({ deleted: true, data: null })),
    );
    expect(
      (
        await pool.query(
          `SELECT * FROM sync_records WHERE "tableName" <> 'health_records' ORDER BY "recordId"`,
        )
      ).rows,
    ).toEqual(previousOtherSnapshots);
    expect(
      (
        await pool.query(
          'SELECT version::text FROM sync_clocks WHERE "userId" = $1',
          [legacyOwner],
        )
      ).rows[0].version,
    ).toBe(String(BigInt(previousVersion) + 2n));
    expect(
      (await pool.query("SELECT id FROM animals WHERE id = $1", [legacyAnimal]))
        .rowCount,
    ).toBe(1);
    expect(
      (
        await pool.query("SELECT id FROM production_records WHERE id = $1", [
          legacyProduction,
        ])
      ).rowCount,
    ).toBe(1);
    await expect(
      record(
        { userId: legacyOwner, animalId: legacyAnimal },
        { status: "COMPLETED", performedDate: "2021-01-01" },
        pool,
        legacyRecords[0],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  test.each<IHealthData>([
    { status: "SCHEDULED", scheduledDate: "2021-01-01" },
    { status: "SCHEDULED", scheduledDate: "2099-01-01" },
    { status: "COMPLETED", performedDate: "2021-01-01" },
    {
      status: "COMPLETED",
      performedDate: "2021-01-01",
      scheduledDate: "2099-01-01",
    },
    {
      status: "CANCELLED",
      scheduledDate: "2021-01-01",
      cancellationReason: "Cambio de plan",
    },
  ])("stores valid calendar values and new snapshots: %j", async (data) => {
    const owner = await account();
    const id = await record(owner, data);
    const snapshot = (
      await pool.query(
        `SELECT data FROM sync_records WHERE "tableName" = 'health_records' AND "recordId" = $1`,
        [id],
      )
    ).rows[0].data;
    expect(snapshot).toMatchObject({
      ...data,
      scheduledDate: data.scheduledDate ?? null,
      performedDate: data.performedDate ?? null,
    });
    for (const field of ["date", "completed", "nextDueDate"]) {
      expect(snapshot).not.toHaveProperty(field);
    }
  });

  test.each<IHealthData>([
    { status: "SCHEDULED" },
    {
      status: "SCHEDULED",
      scheduledDate: "2021-01-01",
      performedDate: "2021-01-01",
    },
    {
      status: "SCHEDULED",
      scheduledDate: "2021-01-01",
      cancellationReason: "No corresponde",
    },
    { status: "COMPLETED" },
    {
      status: "COMPLETED",
      performedDate: "2021-01-01",
      cancellationReason: "No corresponde",
    },
    { status: "CANCELLED" },
    {
      status: "CANCELLED",
      scheduledDate: "2021-01-01",
      performedDate: "2021-01-01",
    },
    { status: "COMPLETED", performedDate: "9999-12-31" },
    { status: "SCHEDULED", scheduledDate: "10000-01-01" },
    { status: "SCHEDULED", scheduledDate: "infinity" },
    { status: "COMPLETED", performedDate: "2021-01-01", title: " " },
    { status: "COMPLETED", performedDate: "2021-01-01", notes: "" },
  ])("rejects invalid row invariants: %j", async (data) => {
    await expect(record(await account(), data)).rejects.toMatchObject({
      code: "23514",
    });
  });

  test.each(["title", "notes", "cancellationReason"] as const)(
    "enforces the maximum length of %s",
    async (field) => {
      const limits = { title: 150, notes: 2000, cancellationReason: 500 };
      await expect(
        record(await account(), {
          status: "CANCELLED",
          scheduledDate: "2021-01-01",
          [field]: "x".repeat(limits[field] + 1),
        }),
      ).rejects.toMatchObject({ code: "22001" });
    },
  );

  test("checks birth and exit chronology from both tables, rolling back snapshots and clocks", async () => {
    const owner = await account();
    await expect(
      record(owner, { status: "SCHEDULED", scheduledDate: "2019-12-31" }),
    ).rejects.toMatchObject({
      code: "23514",
      constraint: "health_records_animal_dates_valid",
    });
    await expect(
      record(owner, { status: "COMPLETED", performedDate: "2019-12-31" }),
    ).rejects.toMatchObject({ code: "23514" });
    const id = await record(owner, {
      status: "COMPLETED",
      performedDate: "2021-01-01",
    });
    const snapshots = await pool.query(
      'SELECT * FROM sync_records WHERE "userId" = $1 ORDER BY "recordId"',
      [owner.userId],
    );
    const clock = await pool.query(
      'SELECT * FROM sync_clocks WHERE "userId" = $1',
      [owner.userId],
    );
    await expect(
      pool.query('UPDATE animals SET "birthDate" = $1 WHERE id = $2', [
        "2021-01-02",
        owner.animalId,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query(
        `UPDATE animals SET status = 'SOLD', "exitDate" = '2020-12-31' WHERE id = $1`,
        [owner.animalId],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query(
        'UPDATE health_records SET "performedDate" = $1 WHERE id = $2',
        ["2019-01-01", id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    expect(
      (
        await pool.query(
          'SELECT * FROM sync_records WHERE "userId" = $1 ORDER BY "recordId"',
          [owner.userId],
        )
      ).rows,
    ).toEqual(snapshots.rows);
    expect(
      (
        await pool.query('SELECT * FROM sync_clocks WHERE "userId" = $1', [
          owner.userId,
        ])
      ).rows,
    ).toEqual(clock.rows);
    await pool.query(
      `UPDATE animals SET status = 'DECEASED', "exitDate" = '2021-01-01' WHERE id = $1`,
      [owner.animalId],
    );
    await expect(
      record(owner, { status: "COMPLETED", performedDate: "2021-01-02" }),
    ).rejects.toMatchObject({ code: "23514" });
    await record(owner, { status: "COMPLETED", performedDate: "2020-01-01" });
    await record(owner, { status: "COMPLETED", performedDate: "2021-01-01" });
  });

  test("preserves pending tasks after exit and checks their birth chronology on animal edits", async () => {
    const owner = await account();
    const id = await record(owner, {
      status: "SCHEDULED",
      scheduledDate: "2021-01-01",
    });
    await pool.query(
      `UPDATE animals SET status = 'SOLD', "exitDate" = '2020-06-01' WHERE id = $1`,
      [owner.animalId],
    );
    expect(
      (
        await pool.query("SELECT status FROM health_records WHERE id = $1", [
          id,
        ])
      ).rows[0].status,
    ).toBe("SCHEDULED");
    await pool.query(
      `UPDATE animals SET "birthDate" = NULL, "exitDate" = NULL WHERE id = $1`,
      [owner.animalId],
    );
    await expect(
      pool.query('UPDATE animals SET "birthDate" = $1 WHERE id = $2', [
        "2021-01-02",
        owner.animalId,
      ]),
    ).rejects.toMatchObject({
      code: "23514",
      constraint: "health_records_animal_dates_valid",
    });
    await record(owner, { status: "COMPLETED", performedDate: "2010-01-01" });
  });

  test("keeps ownership and restrictive deletion, and tracks physical health deletion", async () => {
    const owner = await account();
    const foreign = await account();
    await expect(
      record(
        { ...owner, animalId: foreign.animalId },
        { status: "COMPLETED", performedDate: "2021-01-01" },
      ),
    ).rejects.toMatchObject({ code: "23514" });
    const id = await record(owner, {
      status: "COMPLETED",
      performedDate: "2021-01-01",
    });
    await expect(
      pool.query("DELETE FROM animals WHERE id = $1", [owner.animalId]),
    ).rejects.toMatchObject({ code: "23503" });
    await pool.query("DELETE FROM health_records WHERE id = $1", [id]);
    expect(
      (
        await pool.query(
          `SELECT deleted, data FROM sync_records WHERE "tableName" = 'health_records' AND "recordId" = $1`,
          [id],
        )
      ).rows[0],
    ).toEqual({ deleted: true, data: null });
    await pool.query("DELETE FROM animals WHERE id = $1", [owner.animalId]);
  });

  test("rechecks later writes after constraints have been forced immediate", async () => {
    const owner = await account();
    const id = await record(owner, {
      status: "COMPLETED",
      performedDate: "2021-01-01",
    });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE health_records SET notes = 'Temporal' WHERE id = $1`,
        [id],
      );
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      await expect(
        client.query('UPDATE animals SET "birthDate" = $1 WHERE id = $2', [
          "2022-01-01",
          owner.animalId,
        ]),
      ).rejects.toMatchObject({
        code: "23514",
        constraint: "health_records_animal_dates_valid",
      });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    expect(
      (await pool.query("SELECT notes FROM health_records WHERE id = $1", [id]))
        .rows[0].notes,
    ).toBeNull();
  });

  test("rejects incompatible concurrent chronology changes when writers lock the owner before reads", async () => {
    const owner = await account();
    const write = async (action: (client: PoolClient) => Promise<unknown>) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        await client.query(
          'SELECT "userId" FROM sync_clocks WHERE "userId" = $1 FOR UPDATE',
          [owner.userId],
        );
        await action(client);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    };
    const results = await Promise.allSettled([
      write((client) =>
        record(
          owner,
          { status: "COMPLETED", performedDate: "2021-01-01" },
          client,
        ),
      ),
      write((client) =>
        client.query('UPDATE animals SET "birthDate" = $1 WHERE id = $2', [
          "2022-01-01",
          owner.animalId,
        ]),
      ),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === "rejected"),
    ).toMatchObject({
      reason: {
        code: "23514",
        constraint: "health_records_animal_dates_valid",
      },
    });
  });
});
