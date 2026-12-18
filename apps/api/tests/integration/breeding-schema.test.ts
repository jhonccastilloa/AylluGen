import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import type { PoolClient } from "pg";

const connectionString = process.env.BREEDING_TEST_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;

integration("Breeding PostgreSQL lifecycle migration", () => {
  const schema = `breeding_test_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let dni = 67000000;
  const oldCycle = randomUUID();
  const previousDelete = randomUUID();
  let legacy: Awaited<ReturnType<typeof family>>;
  let snapshots: unknown[];
  let oldVersion: bigint;

  async function family(db: Pool | PoolClient = pool) {
    const user = randomUUID();
    const species = randomUUID();
    const dam = randomUUID();
    const sire = randomUUID();
    const kids = [randomUUID(), randomUUID()];
    await db.query(
      `INSERT INTO users(id,dni,password,"updatedAt") VALUES ($1,$2,'hash',now())`,
      [user, String(dni++)],
    );
    await db.query(
      `INSERT INTO species(id,name,"userId","updatedAt") VALUES ($1,'Ovino',$2,now())`,
      [species, user],
    );
    await db.query(
      `INSERT INTO animals(id,code,sex,"speciesId","userId","birthDate","updatedAt") VALUES
      ($1,'M','FEMALE',$3,$4,'2019-01-01',now()), ($2,'P','MALE',$3,$4,'2020-01-01',now())`,
      [dam, sire, species, user],
    );
    await db.query(
      `INSERT INTO animals(id,code,sex,"speciesId","userId","motherId","fatherId","birthDate","updatedAt") VALUES
      ($1,'C1','MALE',$3,$4,$5,$6,'2024-05-01',now()), ($2,'C2','FEMALE',$3,$4,$5,$6,'2024-05-01',now())`,
      [...kids, species, user, dam, sire],
    );
    return { user, species, dam, sire, kids };
  }

  const otherSnapshots = async (db: Pool | PoolClient) =>
    (
      await db.query(
        `SELECT "tableName", "recordId", "userId", version, deleted, data, "changedAt"
         FROM sync_records WHERE "userId"=$1 AND "recordId"<>$2 ORDER BY "recordId"`,
        [legacy.user, oldCycle],
      )
    ).rows;

  beforeAll(async () => {
    pool = new Pool({
      connectionString,
      connectionTimeoutMillis: 5000,
      options: `-c search_path=${schema} -c statement_timeout=15000`,
    });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const db = await pool.connect();
    try {
      const root = path.resolve(__dirname, "../../prisma/migrations");
      const dirs = (await readdir(root, { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
      for (const dir of dirs) {
        if (dir === "20261214000000_breeding_cycles") {
          legacy = await family(db);
          await db.query(
            `INSERT INTO breedings(id,"userId","femaleId","maleId","offspringId","projectedCOI","riskLevel","updatedAt") VALUES
            ($1,$3,$4,$5,$6,0,'GREEN',now()),($2,$3,$4,$5,NULL,0,'GREEN',now())`,
            [
              oldCycle,
              previousDelete,
              legacy.user,
              legacy.dam,
              legacy.sire,
              legacy.kids[0],
            ],
          );
          await db.query("DELETE FROM breedings WHERE id=$1", [previousDelete]);
          snapshots = await otherSnapshots(db);
          oldVersion = BigInt(
            (
              await db.query(
                'SELECT version FROM sync_clocks WHERE "userId"=$1',
                [legacy.user],
              )
            ).rows[0].version,
          );
        }
        await db.query(
          await readFile(path.join(root, dir, "migration.sql"), "utf8"),
        );
      }
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }, 60000);

  afterAll(async () => {
    try {
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await pool.end();
    }
  });

  const delivered = async (
    f: typeof legacy,
    count = 1,
    id: string = randomUUID(),
  ) => {
    await pool.query(
      `INSERT INTO breedings(id,"userId","femaleId","maleId",status,"outcomeDate","liveBirths",stillbirths,"updatedAt")
      VALUES ($1,$2,$3,$4,'DELIVERED','2024-05-01',$5,0,now())`,
      [id, f.user, f.dam, f.sire, count],
    );
    return id;
  };

  const link = (cycle: string, animal: string, id: string = randomUUID()) =>
    pool.query(
      `INSERT INTO breeding_offspring(id,"breedingId","animalId","clientCreatedAt","clientUpdatedAt","updatedAt")
     VALUES ($1,$2,$3,'2024-05-02','2024-05-03',now())`,
      [id, cycle, animal],
    );

  test("resets only legacy cycles, preserving pedigree, old tombstones and the owner clock", async () => {
    expect(
      (
        await pool.query('SELECT id FROM breedings WHERE "userId"=$1', [
          legacy.user,
        ])
      ).rows,
    ).toEqual([]);
    expect(await otherSnapshots(pool)).toEqual(snapshots);
    expect(
      (
        await pool.query(
          'SELECT "motherId","fatherId" FROM animals WHERE id=$1',
          [legacy.kids[0]],
        )
      ).rows[0],
    ).toEqual({ motherId: legacy.dam, fatherId: legacy.sire });
    expect(
      (
        await pool.query(
          `SELECT deleted,data,version FROM sync_records WHERE "tableName"='breedings' AND "recordId"=$1`,
          [oldCycle],
        )
      ).rows,
    ).toEqual([
      { deleted: true, data: null, version: String(oldVersion + 1n) },
    ]);
    await expect(delivered(legacy, 1, oldCycle)).rejects.toMatchObject({
      code: "23514",
    });
  });

  test.each(["SOLD", "DECEASED"])(
    "blocks new open cycles for a %s female but permits prior deliveries",
    async (status) => {
      const f = await family();
      await pool.query("UPDATE animals SET status=$2 WHERE id=$1", [
        f.dam,
        status,
      ]);
      for (const state of ["MATED", "PREGNANT"]) {
        await expect(
          pool.query(
            `INSERT INTO breedings(id,"userId","femaleId",status,"confirmationDate","updatedAt") VALUES ($1,$2,$3,$4,$5,now())`,
            [
              randomUUID(),
              f.user,
              f.dam,
              state,
              state === "PREGNANT" ? "2024-01-01" : null,
            ],
          ),
        ).rejects.toMatchObject({
          code: "23514",
          constraint: "breeding_active_female_required",
        });
      }
      await expect(delivered(f)).resolves.toBeDefined();
    },
  );

  test("guards the sire's birth on both sides of a confirmation without matings", async () => {
    const f = await family();
    const id = randomUUID();
    const insert = (confirmationDate: string) =>
      pool.query(
        `INSERT INTO breedings(id,"userId","femaleId","maleId",status,"confirmationDate","updatedAt") VALUES ($1,$2,$3,$4,'PREGNANT',$5,now())`,
        [id, f.user, f.dam, f.sire, confirmationDate],
      );
    const conflict = { code: "23514", constraint: "breeding_animals_valid" };
    await expect(insert("2019-12-31")).rejects.toMatchObject(conflict);
    await insert("2020-01-01");
    await expect(
      pool.query(`UPDATE animals SET "birthDate"='2020-01-02' WHERE id=$1`, [
        f.sire,
      ]),
    ).rejects.toMatchObject(conflict);
    await expect(
      pool.query(
        `UPDATE breedings SET "confirmationDate"='2019-12-31' WHERE id=$1`,
        [id],
      ),
    ).rejects.toMatchObject(conflict);
    await pool.query(`UPDATE animals SET status='DECEASED' WHERE id=$1`, [
      f.dam,
    ]);
    await pool.query(
      `UPDATE breedings SET "confirmationNotes"='Rectificación' WHERE id=$1`,
      [id],
    );
    await pool.query(
      `UPDATE breedings SET status='PREGNANCY_LOSS',"outcomeDate"='2020-02-01' WHERE id=$1`,
      [id],
    );
  });

  test("enforces the 2000-character limit on all three note columns", async () => {
    const f = await family();
    const id = await delivered(f);
    const max = "á".repeat(2000);
    await pool.query(
      `UPDATE breedings SET "confirmationDate"='2024-01-01',"confirmationNotes"=$2,"outcomeNotes"=$2 WHERE id=$1`,
      [id, max],
    );
    await pool.query(
      `INSERT INTO matings(id,"breedingId","matingDate",notes,"updatedAt") VALUES ($1,$2,'2023-12-01',$3,now())`,
      [randomUUID(), id, max],
    );
    for (const sql of [
      'UPDATE breedings SET "confirmationNotes"=$2 WHERE id=$1',
      'UPDATE breedings SET "outcomeNotes"=$2 WHERE id=$1',
      'UPDATE matings SET notes=$2 WHERE "breedingId"=$1',
    ]) {
      await expect(pool.query(sql, [id, max + "x"])).rejects.toMatchObject({
        code: "22001",
      });
      await expect(pool.query(sql, [id, "  "])).rejects.toMatchObject({
        code: "23514",
      });
    }
  });

  test("allows same-day matings, keeps offline dates, and cascades only internal records", async () => {
    const f = await family();
    const cycle = randomUUID();
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(
        `INSERT INTO breedings(id,"userId","femaleId",status,"updatedAt") VALUES ($1,$2,$3,'MATED',now())`,
        [cycle, f.user, f.dam],
      );
      await db.query(
        `INSERT INTO matings(id,"breedingId","matingDate",method,"clientCreatedAt","clientUpdatedAt","updatedAt") VALUES
        ($1,$3,'2022-01-01',NULL,'2022-01-02','2022-01-03',now()),($2,$3,'2022-01-01','NATURAL','2022-01-02','2022-01-03',now())`,
        [randomUUID(), randomUUID(), cycle],
      );
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
    expect(
      (
        await pool.query(
          `SELECT id FROM matings WHERE "breedingId"=$1 AND "clientCreatedAt" < "clientUpdatedAt" AND "clientUpdatedAt" < "createdAt"`,
          [cycle],
        )
      ).rowCount,
    ).toBe(2);
    await expect(
      pool.query('DELETE FROM matings WHERE "breedingId"=$1', [cycle]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query(
        `UPDATE breedings SET status='NOT_PREGNANT',"outcomeDate"='2021-12-31' WHERE id=$1`,
        [cycle],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await pool.query(
      `UPDATE breedings SET status='NOT_PREGNANT',"outcomeDate"='2022-01-02' WHERE id=$1`,
      [cycle],
    );
    await pool.query("DELETE FROM breedings WHERE id=$1", [cycle]);
    expect(
      (
        await pool.query('SELECT id FROM matings WHERE "breedingId"=$1', [
          cycle,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (await pool.query('SELECT id FROM animals WHERE "userId"=$1', [f.user]))
        .rowCount,
    ).toBe(4);
  });

  test("permits direct pregnancy, only one open cycle, then a new cycle after loss", async () => {
    const f = await family();
    const pregnancy = (date: string) =>
      pool.query(
        `INSERT INTO breedings(id,"userId","femaleId",status,"confirmationDate","updatedAt") VALUES ($1,$2,$3,'PREGNANT',$4,now())`,
        [randomUUID(), f.user, f.dam, date],
      );
    await pregnancy("2022-01-01");
    await expect(pregnancy("2023-01-01")).rejects.toMatchObject({
      code: "23505",
    });
    await pool.query(
      `UPDATE breedings SET status='PREGNANCY_LOSS',"outcomeDate"='2022-02-01' WHERE "femaleId"=$1`,
      [f.dam],
    );
    await pregnancy("2023-01-01");
  });

  test("a closed cycle retains its state, female and original device timestamp", async () => {
    const f = await family();
    const cycle = await delivered(f);
    await expect(
      pool.query(
        `UPDATE breedings SET status='PREGNANT',"confirmationDate"='2024-01-01',
      "outcomeDate"=NULL,"liveBirths"=NULL,stillbirths=NULL WHERE id=$1`,
        [cycle],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query('UPDATE breedings SET "femaleId"=$2 WHERE id=$1', [
        cycle,
        f.kids[1],
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query(
        `UPDATE breedings SET "clientCreatedAt"='2000-01-01' WHERE id=$1`,
        [cycle],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await pool.query(
      `UPDATE breedings SET "outcomeNotes"='Corrección' WHERE id=$1`,
      [cycle],
    );
  });

  test.each([
    "'MATED',NULL,NULL,NULL,NULL,NULL",
    "'PREGNANT',NULL,NULL,NULL,NULL,NULL",
    "'PREGNANT','2023-01-01','2023-01-01',NULL,NULL,NULL",
    "'PREGNANT','2023-01-01',NULL,'2024-05-01',NULL,NULL",
    "'NOT_PREGNANT','2023-01-01',NULL,'2024-05-01',NULL,NULL",
    "'PREGNANCY_LOSS','2023-01-01',NULL,'2022-01-01',NULL,NULL",
    "'DELIVERED',NULL,NULL,'9999-01-01',1,0",
    "'DELIVERED',NULL,NULL,'2024-05-01',0,0",
    "'DELIVERED',NULL,NULL,'2024-05-01',-1,2",
    "'DELIVERED',NULL,NULL,'2024-05-01',1,NULL",
  ])("rejects inconsistent state %s", async (values) => {
    const f = await family();
    await expect(
      pool.query(
        `INSERT INTO breedings(id,"userId","femaleId",status,"confirmationDate","expectedDeliveryDate","outcomeDate","liveBirths",stillbirths,"updatedAt")
      VALUES ($1,$2,$3,${values},now())`,
        [randomUUID(), f.user, f.dam],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  test("checks both directions of animal chronology and distinguishes artificial insemination", async () => {
    const f = await family();
    const cycle = await delivered(f);
    await pool.query(
      `UPDATE animals SET status='SOLD',"exitDate"='2021-01-01' WHERE id=$1`,
      [f.sire],
    );
    const mating = (method: string | null, date = "2023-10-01") =>
      pool.query(
        `INSERT INTO matings(id,"breedingId","matingDate",method,"updatedAt") VALUES ($1,$2,$3,$4,now())`,
        [randomUUID(), cycle, date, method],
      );
    await expect(mating("NATURAL")).rejects.toMatchObject({ code: "23514" });
    await expect(mating(null, "2024-05-01")).rejects.toMatchObject({
      code: "23514",
    });
    await mating("ARTIFICIAL_INSEMINATION");
    await mating(null);
    await expect(
      pool.query(`UPDATE matings SET method='NATURAL' WHERE "breedingId"=$1`, [
        cycle,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query(
        `UPDATE animals SET status='SOLD',"exitDate"='2024-04-01' WHERE id=$1`,
        [f.dam],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  test("protects linked litter size, animal identity and parentage until unlink", async () => {
    const f = await family();
    const cycle = await delivered(f, 2);
    const first = randomUUID();
    await link(cycle, f.kids[0], first);
    await link(cycle, f.kids[1]);
    await expect(link(cycle, f.kids[0])).rejects.toMatchObject({
      code: "23505",
    });
    await expect(
      pool.query('UPDATE breedings SET "liveBirths"=1 WHERE id=$1', [cycle]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query('UPDATE animals SET "motherId"=NULL WHERE id=$1', [f.kids[0]]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query(`UPDATE animals SET "birthDate"='2024-04-30' WHERE id=$1`, [
        f.kids[0],
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query("DELETE FROM breedings WHERE id=$1", [cycle]),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      pool.query("DELETE FROM animals WHERE id=$1", [f.kids[0]]),
    ).rejects.toMatchObject({ code: "23503" });
    await pool.query("DELETE FROM breeding_offspring WHERE id=$1", [first]);
    await link(cycle, f.kids[0]);
    const links = await pool.query(
      'SELECT id FROM breeding_offspring WHERE "breedingId"=$1 AND "clientCreatedAt" < "clientUpdatedAt"',
      [cycle],
    );
    expect(links.rowCount).toBe(2);
    expect(links.rows.map((row) => row.id)).not.toContain(first);
  });

  test("rejects foreign breeders and offspring and invalid sex", async () => {
    const f = await family();
    const other = await family();
    await expect(delivered({ ...f, sire: other.sire })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(delivered({ ...f, dam: f.sire })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(link(await delivered(f), other.kids[0])).rejects.toMatchObject(
      { code: "23514" },
    );
  });

  test("serializes concurrent inserts into the last live-birth slot", async () => {
    const f = await family();
    const cycle = await delivered(f);
    const results = await Promise.allSettled(
      f.kids.map((id) => link(cycle, id)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "23514", constraint: "breeding_offspring_valid" },
    });
    expect(
      (
        await pool.query(
          'SELECT id FROM breeding_offspring WHERE "breedingId"=$1',
          [cycle],
        )
      ).rowCount,
    ).toBe(1);
  });
});
