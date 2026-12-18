import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import express from "express";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { SpecieEntity } from "@ayllugen/core/species/domain/entities/SpecieEntity";
import { buildContainer } from "../../src/composition/container";
import { buildInfrastructure } from "../../src/composition/infrastructure";
import { PrismaClient } from "../../src/infrastructure/database/prisma/generated/client";
import { AnimalPrismaUnitOfWork } from "../../src/infrastructure/database/AnimalPrismaUnitOfWork";
import { SpeciePrismaUnitOfWork } from "../../src/infrastructure/database/SpeciePrismaUnitOfWork";
import { SpeciePrismaRepository } from "../../src/modules/specie/infrastructure/persistence/SpeciePrismaRepository";
import { specieResponseSchema } from "../../src/modules/specie/presentation/http/specieSchema";
import { makeErrorHandler } from "../../src/presentation/middlewares/http-error.middleware";
import { mapHttpError } from "../../src/presentation/errors/mapHttpError";
import { createRoutes } from "../../src/presentation/routes";
import { testDatabaseOptions } from "./connection";

describe("Species HTTP and PostgreSQL integrity", () => {
  const schema = `species_test_${randomUUID().replaceAll("-", "")}`;
  const root = path.resolve(__dirname, "../../prisma/migrations");
  const migration = "20261215000000_species_name_uniqueness";
  const infrastructure = buildInfrastructure();
  let pool: Pool;
  let db: PrismaClient;
  let unit: SpeciePrismaUnitOfWork;
  let server: Server;
  let base: string;
  let dni = 30000000;

  beforeAll(async () => {
    const options = testDatabaseOptions(schema);
    pool = new Pool(options);
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const client = await pool.connect();
    try {
      const dirs = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      for (const dir of dirs)
        await client.query(
          await readFile(path.join(root, dir, "migration.sql"), "utf8"),
        );
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    db = new PrismaClient({ adapter: new PrismaPg(options, { schema }) });
    unit = new SpeciePrismaUnitOfWork(db);
    const { controllers } = buildContainer({
      ...infrastructure,
      specieUnitOfWork: unit,
      animalUnitOfWork: new AnimalPrismaUnitOfWork(db),
      repositories: {
        ...infrastructure.repositories,
        species: new SpeciePrismaRepository(db),
      },
    });
    const app = express();
    app.use(express.json());
    app.use("/api", createRoutes(controllers));
    app.use(makeErrorHandler(infrastructure.logger));
    server = await new Promise<Server>((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  }, 60000);

  afterAll(async () => {
    if (server)
      await new Promise<void>((resolve) => server.close(() => resolve()));
    await db?.$disconnect();
    try {
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await pool.end();
    }
  });

  async function account() {
    const user = await db.user.create({
      data: { dni: String(dni++), password: "hash" },
    });
    const { accessToken } = infrastructure.tokens.issue({ userId: user.id });
    const request = (method: string, resource: string, body?: object) =>
      fetch(`${base}/${resource}`, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const create = async (name: string) => {
      const response = await request("POST", "species", { name });
      expect(response.status).toBe(201);
      return specieResponseSchema.parse(await response.json());
    };
    return { userId: user.id, request, create };
  }

  test("refuses duplicate history and rolls back the migration without modifying rows", async () => {
    const client = await pool.connect();
    const previous = `${schema}_previous`;
    try {
      await client.query(`CREATE SCHEMA "${previous}"; SET search_path TO "${previous}";
        CREATE TABLE species ("userId" text, name text);
        CREATE UNIQUE INDEX "species_userId_name_key" ON species ("userId",name);
        INSERT INTO species VALUES ('owner','Alpaca'),('owner',' ALPACA ');`);
      const sql = await readFile(
        path.join(root, migration, "migration.sql"),
        "utf8",
      );
      try {
        await expect(client.query(sql)).rejects.toMatchObject({
          code: "23505",
          constraint: "species_owner_name_key",
        });
      } finally {
        await client.query("ROLLBACK");
      }
      expect(
        (await client.query("SELECT name FROM species ORDER BY length(name)"))
          .rows,
      ).toEqual([{ name: "Alpaca" }, { name: " ALPACA " }]);
      expect(
        (
          await client.query(
            "SELECT to_regprocedure('species_name_key(text)') AS fn",
          )
        ).rows[0].fn,
      ).toBeNull();
    } finally {
      try {
        await client.query(`DROP SCHEMA IF EXISTS "${previous}" CASCADE`);
      } finally {
        client.release(true);
      }
    }
  });

  test("concurrent equivalent creations return one 201 and two domain conflicts", async () => {
    const { request, userId } = await account();
    const responses = await Promise.all(
      [" Bovino ", "BOVINO", "bovino"].map((name) =>
        request("POST", "species", { name }),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    for (const response of responses.filter((r) => r.status === 409))
      expect(await response.json()).toMatchObject({ code: "SPECIE_DUPLICATE" });
    expect(await db.species.count({ where: { userId } })).toBe(1);
  });

  test("database enforces Unicode case and trim on direct inserts and renames", async () => {
    const { userId, create } = await account();
    const first = await create("  Vicuña  ");
    expect(first.name).toBe("Vicuña");
    const other = await create("Vicuna");
    const conflict = { code: "23505", constraint: "species_owner_name_key" };
    await expect(
      pool.query(
        `INSERT INTO species (id,"userId",name,"updatedAt") VALUES ($1,$2,$3,now())`,
        [randomUUID(), userId, "\tVICUÑA\u00a0"],
      ),
    ).rejects.toMatchObject(conflict);
    await expect(
      pool.query(`UPDATE species SET name='VICUÑA' WHERE id=$1`, [other.id]),
    ).rejects.toMatchObject(conflict);
    const duplicate = Promise.resolve(
      db.species.create({ data: { userId, name: "vicuña" } }),
    );
    await expect(duplicate).rejects.toMatchObject({ code: "P2002" });
    await expect(duplicate.catch(mapHttpError)).resolves.toMatchObject({
      statusCode: 409,
      body: { code: "RESOURCE_CONFLICT" },
    });
  });

  test("ownership scopes uniqueness, listing, detail, updates and deletion", async () => {
    const a = await account();
    const b = await account();
    const first = await a.create("Ovino");
    const second = await b.create("OVINO");
    const alpaca = await b.create("Alpaca");
    expect(await (await b.request("GET", "species")).json()).toEqual([
      alpaca,
      second,
    ]);
    for (const method of ["GET", "PUT", "DELETE"]) {
      const response = await b.request(
        method,
        `species/${first.id}`,
        method === "PUT" ? { name: "Ovino nuevo" } : undefined,
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "SPECIE_NOT_FOUND" });
    }
    expect(
      await (await a.request("GET", `species/${first.id}`)).json(),
    ).toEqual(first);
  });

  test("the repository rejects direct writes to another owner's species", async () => {
    const owner = await account();
    const other = await account();
    const { id } = await owner.create("Ovino");
    const repo = new SpeciePrismaRepository(db);
    const edit = SpecieEntity.create({
      id,
      userId: other.userId,
      name: "Caprino",
    });
    await expect(repo.update(edit)).rejects.toMatchObject({ code: "P2025" });
    await expect(repo.delete(other.userId, id)).rejects.toMatchObject({
      code: "P2025",
    });
    expect(await repo.findById(owner.userId, id)).toMatchObject({
      name: "Ovino",
    });
  });

  test("case-only changes are allowed, collisions rejected, and wildcard characters are literal", async () => {
    const { create, request } = await account();
    const first = await create("Alpaca");
    const second = await create("A%");
    await create("A_");
    const changed = await request("PUT", `species/${first.id}`, {
      name: " ALPACA ",
    });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ ...first, name: "ALPACA" });
    const conflict = await request("PUT", `species/${second.id}`, {
      name: "alpaca",
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "SPECIE_DUPLICATE" });
  });

  test("concurrent partial edits preserve independent fields and merge against the locked row", async () => {
    const { create, request } = await account();
    const { id } = await create("Ovino");
    const path = `species/${id}`;
    const responses = await Promise.all([
      request("PUT", path, { name: "Caprino" }),
      request("PUT", path, { description: " Leche " }),
    ]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect(await (await request("GET", path)).json()).toEqual({
      id,
      name: "Caprino",
      description: "Leche",
    });
  });

  test("only one of two concurrent renames can claim a name", async () => {
    const { create, request } = await account();
    const a = await create("Alpaca");
    const b = await create("Llama");
    const results = await Promise.all([
      request("PUT", `species/${a.id}`, { name: "Ovino" }),
      request("PUT", `species/${b.id}`, { name: "ovino" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await results.find((r) => r.status === 409)!.json()).toMatchObject({
      code: "SPECIE_DUPLICATE",
    });
  });

  test.each(["ACTIVE", "SOLD", "DECEASED"])(
    "an associated %s animal prevents deletion",
    async (status) => {
      const { create, request } = await account();
      const { id } = await create("Bovino");
      expect(
        (
          await request("POST", "animals", {
            code: "A1",
            speciesId: id,
            sex: "FEMALE",
            status,
          })
        ).status,
      ).toBe(201);
      const response = await request("DELETE", `species/${id}`);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "SPECIE_IN_USE" });
    },
  );

  test("animal registration and species deletion cannot both succeed", async () => {
    const { create, request } = await account();
    const { id } = await create("Bovino");
    const [registration, deletion] = await Promise.all([
      request("POST", "animals", { code: "A1", speciesId: id, sex: "FEMALE" }),
      request("DELETE", `species/${id}`),
    ]);
    if (deletion.status === 204) {
      expect(registration.status).toBe(404);
      expect(await registration.json()).toMatchObject({
        code: "ANIMAL_SPECIES_NOT_FOUND",
      });
      expect(await db.animal.count({ where: { speciesId: id } })).toBe(0);
    } else {
      expect(registration.status).toBe(201);
      expect(deletion.status).toBe(409);
      expect(await deletion.json()).toMatchObject({ code: "SPECIE_IN_USE" });
      expect(await db.animal.count({ where: { speciesId: id } })).toBe(1);
    }
  });

  test("deletion releases the name and preserves the previous identity as a tombstone", async () => {
    const { create, request } = await account();
    const { id } = await create("Alpaca");
    expect((await request("DELETE", `species/${id}`)).status).toBe(204);
    expect(await db.species.findUnique({ where: { id } })).toBeNull();
    expect((await request("DELETE", `species/${id}`)).status).toBe(404);
    expect((await create("ALPACA")).id).not.toBe(id);
    expect(
      await db.syncRecord.findFirst({
        where: { tableName: "species", recordId: id },
      }),
    ).toMatchObject({ deleted: true });
  });

  test("missing owner lock prevents all transactional work", async () => {
    const { userId } = await account();
    await db.syncClock.delete({ where: { userId } });
    const operation = jest.fn().mockResolvedValue(null);
    await expect(unit.withOwnerTransaction(userId, operation)).rejects.toThrow(
      "Owner transaction lock is unavailable.",
    );
    expect(operation).not.toHaveBeenCalled();
  });

  test("a failed write rolls back the species, snapshot and owner clock", async () => {
    const { userId } = await account();
    const clock = await db.syncClock.findUniqueOrThrow({ where: { userId } });
    const row = SpecieEntity.create({
      id: randomUUID(),
      userId,
      name: "Ovino",
    });
    await expect(
      unit.withOwnerTransaction(userId, async ({ species }) => {
        await species.create(row);
        expect(await species.findByName(userId, "OVINO")).toMatchObject({
          id: row.id,
        });
        throw new Error("abort write");
      }),
    ).rejects.toThrow("abort write");
    expect(await db.species.count({ where: { userId } })).toBe(0);
    expect(await db.syncRecord.count({ where: { userId } })).toBe(0);
    expect(await db.syncClock.findUniqueOrThrow({ where: { userId } })).toEqual(
      clock,
    );
  });
});
