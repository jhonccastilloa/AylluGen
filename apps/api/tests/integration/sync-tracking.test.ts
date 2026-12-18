import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import type { PoolClient } from "pg";

const connectionString = process.env.SYNC_TEST_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;

integration("PostgreSQL change tracking for WatermelonDB", () => {
  const schema = `sync_test_${randomUUID().replaceAll("-", "")}`;
  const owner = randomUUID();
  const other = randomUUID();
  const species = randomUUID();
  const dam = randomUUID();
  const kid = randomUUID();
  const cycle = randomUUID();
  const mating = randomUUID();
  const link = randomUUID();
  const removed = randomUUID();
  let pool: Pool;
  let previous: number;

  const version = async (db: PoolClient, userId = owner) =>
    Number(
      (
        await db.query('SELECT version FROM sync_clocks WHERE "userId"=$1', [
          userId,
        ])
      ).rows[0].version,
    );
  const changes = async (db: PoolClient, since: number) =>
    (
      await db.query(
        `SELECT "tableName", "recordId", version::text, deleted, data
     FROM sync_records WHERE "userId"=$1 AND version > $2 ORDER BY "tableName"`,
        [owner, since],
      )
    ).rows;

  async function seed(db: PoolClient) {
    await db.query(
      `INSERT INTO users(id,dni,password,"updatedAt") VALUES
      ($1,'81000001','hash',now()),($2,'81000002','hash',now())`,
      [owner, other],
    );
    await db.query(
      `INSERT INTO species(id,name,"userId","updatedAt") VALUES
      ($1,'Ovino',$3,now()),($2,'Antigua',$3,now())`,
      [species, removed, owner],
    );
    await db.query("DELETE FROM species WHERE id=$1", [removed]);
    await db.query(
      `INSERT INTO animals(id,code,sex,"speciesId","userId","birthDate","motherId","updatedAt") VALUES
      ($1,'M','FEMALE',$3,$4,'2019-01-01',null,now()),($2,'C','MALE',$3,$4,'2024-05-01',$1,now())`,
      [dam, kid, species, owner],
    );
    await db.query(
      `INSERT INTO breedings(id,"userId","femaleId",status,"outcomeDate","liveBirths",stillbirths,"updatedAt")
      VALUES($1,$2,$3,'DELIVERED','2024-05-01',1,0,now())`,
      [cycle, owner, dam],
    );
    await db.query(
      `INSERT INTO matings(id,"breedingId","matingDate","clientCreatedAt","updatedAt")
      VALUES($1,$2,'2023-12-01','2023-12-02',now())`,
      [mating, cycle],
    );
    await db.query(
      `INSERT INTO breeding_offspring(id,"breedingId","animalId","updatedAt") VALUES ($1,$2,$3,now())`,
      [link, cycle, kid],
    );
    previous = await version(db);
  }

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
        if (dir === "20261215020000_sync_tracking") await seed(client);
        const sql = await readFile(
          path.join(root, dir, "migration.sql"),
          "utf8",
        );
        if (dir === "20261217000000_simplify_sync_tracking") {
          // A legacy receipt must survive a blocked upgrade. Remove only our fixture before retrying.
          await client.query(
            `INSERT INTO sync_receipts ("userId", hash) VALUES ($1, 'legacy')`,
            [owner],
          );
          await expect(client.query(sql)).rejects.toThrow(
            "sync_receipts is not empty",
          );
          await client.query("ROLLBACK");
          const receipt = await client.query(
            `DELETE FROM sync_receipts WHERE "userId"=$1 AND hash='legacy'`,
            [owner],
          );
          expect(receipt.rowCount).toBe(1);
        }
        await client.query(sql);
      }
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }, 60000);

  afterAll(async () => {
    try {
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await pool.end();
    }
  });

  let db: PoolClient;
  beforeEach(async () => {
    db = await pool.connect();
    await db.query("BEGIN");
  });
  afterEach(async () => {
    try {
      await db.query("ROLLBACK");
    } finally {
      db.release();
    }
  });

  test("publishes existing children without changing previous identities or another account", async () => {
    const checkpoint = previous + 1;
    expect(await version(db)).toBe(checkpoint);
    expect(await version(db, other)).toBe(1);
    expect(await changes(db, previous)).toMatchObject([
      {
        tableName: "breeding_offspring",
        recordId: link,
        version: String(checkpoint),
        data: { animalId: kid, breedingId: cycle },
      },
      {
        tableName: "matings",
        recordId: mating,
        version: String(checkpoint),
        data: { breedingId: cycle, clientCreatedAt: "2023-12-02T00:00:00" },
      },
    ]);
    expect(
      (
        await db.query(
          'SELECT deleted,data FROM sync_records WHERE "recordId"=$1',
          [removed],
        )
      ).rows,
    ).toEqual([{ deleted: true, data: null }]);
  });

  test("multiple edits publish only the latest state and version", async () => {
    const since = await version(db);
    await db.query(`UPDATE matings SET notes='Original' WHERE id=$1`, [mating]);
    await db.query(`UPDATE matings SET notes='Final' WHERE id=$1`, [mating]);
    expect(await changes(db, since)).toMatchObject([
      {
        recordId: mating,
        version: String(since + 2),
        data: { notes: "Final" },
      },
    ]);
    expect(await version(db, other)).toBe(1);
  });

  test("unlink and cascading mating deletion produce tombstones but keep the animal", async () => {
    const since = await version(db);
    await db.query("DELETE FROM breeding_offspring WHERE id=$1", [link]);
    await db.query("DELETE FROM breedings WHERE id=$1", [cycle]);
    expect(await changes(db, since)).toMatchObject(
      [link, cycle, mating].map((recordId) => ({
        recordId,
        deleted: true,
        data: null,
      })),
    );
    expect(
      (await db.query('SELECT "motherId" FROM animals WHERE id=$1', [kid]))
        .rows,
    ).toEqual([{ motherId: dam }]);
  });

  test("a newly inserted child is tracked and a deleted link identity cannot be reused", async () => {
    const since = await version(db);
    const next = randomUUID();
    const insert = (id: string) =>
      db.query(
        `INSERT INTO breeding_offspring(id,"breedingId","animalId","updatedAt") VALUES ($1,$2,$3,now())`,
        [id, cycle, kid],
      );
    await db.query("DELETE FROM breeding_offspring WHERE id=$1", [link]);
    await insert(next);
    expect(await changes(db, since + 1)).toMatchObject([
      { recordId: next, deleted: false, data: { animalId: kid } },
    ]);
    await db.query("DELETE FROM breeding_offspring WHERE id=$1", [next]);
    await expect(insert(link)).rejects.toMatchObject({ code: "23514" });
  });

  test("ignored inserts never publish phantom records or advance the clock", async () => {
    const since = await version(db);
    const result = await db.query(
      `INSERT INTO species(id,name,"userId","updatedAt") VALUES ($1,'OVINO',$2,now()) ON CONFLICT DO NOTHING`,
      [randomUUID(), owner],
    );
    expect(result.rowCount).toBe(0);
    expect(await version(db)).toBe(since);
    expect(await changes(db, since)).toEqual([]);
  });

  test("rolls back versions and child changes together on a failed write", async () => {
    const since = await version(db);
    await db.query("SAVEPOINT write_attempt");
    await db.query("DELETE FROM breeding_offspring WHERE id=$1", [link]);
    await db.query(`UPDATE matings SET "matingDate"='2024-06-01' WHERE id=$1`, [
      mating,
    ]);
    await expect(
      db.query("SET CONSTRAINTS ALL IMMEDIATE"),
    ).rejects.toMatchObject({ code: "23514" });
    await db.query("ROLLBACK TO SAVEPOINT write_attempt");
    expect(await version(db)).toBe(since);
    expect(await changes(db, since)).toEqual([]);
    expect(
      (await db.query("SELECT id FROM breeding_offspring WHERE id=$1", [link]))
        .rowCount,
    ).toBe(1);
  });

  test("a missing clock never allows untracked deletion for an existing owner", async () => {
    await db.query('DELETE FROM sync_clocks WHERE "userId"=$1', [owner]);
    await expect(
      db.query("DELETE FROM breeding_offspring WHERE id=$1", [link]),
    ).rejects.toMatchObject({ code: "23503" });
  });

  test("revalidates ownership after switching to immediate constraints", async () => {
    await db.query(
      `INSERT INTO species(id,name,"userId","updatedAt") VALUES ($1,'Ovino',$2,now())`,
      [randomUUID(), other],
    );
    await db.query("SET CONSTRAINTS ALL IMMEDIATE");
    await expect(
      db.query(
        `INSERT INTO animals(id,code,sex,"userId","speciesId","updatedAt") VALUES ($1,'X','MALE',$2,$3,now())`,
        [randomUUID(), other, species],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
