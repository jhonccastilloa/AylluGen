import { createHash, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/infrastructure/database/prisma/generated/client";
import { AuthPrismaRepository } from "../../src/modules/auth/infrastructure/persistence/AuthPrismaRepository";
import { UserEntity } from "@ayllugen/core/user/domain/entities/UserEntity";
import { RefreshTokenEntity } from "@ayllugen/core/auth/domain/entities/RefreshTokenEntity";
import { RefreshTokenUseCase } from "@ayllugen/core/auth/application/use-cases/RefreshTokenUseCase";
import { UserPrismaRepository } from "../../src/modules/user/infrastructure/persistence/UserPrismaRepository";
import { JwtTokenService } from "../../src/modules/auth/infrastructure/security/JwtTokenService";
import { config } from "../../src/shared/constants/config";
import { testDatabaseOptions } from "./connection";

describe("Auth PostgreSQL transactions", () => {
  const schema = `auth_test_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let db: PrismaClient;
  let repo: AuthPrismaRepository;
  const hash = (value: string) =>
    createHash("sha256").update(value).digest("hex");
  const duplicateRefreshToken = {
    code: "P2002",
    meta: { modelName: "RefreshToken" },
  };
  const previousUser = randomUUID();
  const previousId = randomUUID();
  const previousToken = jwt.sign(
    { userId: previousUser, dni: "10000000", tokenUse: "refresh" },
    config.jwtRefreshSecret,
    { expiresIn: "7d", jwtid: randomUUID() },
  );
  const previousExpiry = new Date(
    (jwt.decode(previousToken) as jwt.JwtPayload).exp! * 1000,
  );
  beforeAll(async () => {
    const options = testDatabaseOptions(schema);
    pool = new Pool(options);
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const client = await pool.connect();
    try {
      const root = path.resolve(__dirname, "../../prisma/migrations");
      const dirs = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      for (const dir of dirs) {
        if (dir === "20261215010000_refresh_token_hashes") {
          await client.query(
            `INSERT INTO users(id,dni,password,"updatedAt") VALUES ($1,'10000000','hash',now())`,
            [previousUser],
          );
          await client.query(
            `INSERT INTO refresh_tokens(id,token,"userId","expiresAt") VALUES ($1,$2,$3,$4)`,
            [
              previousId,
              previousToken,
              previousUser,
              previousExpiry.toISOString(),
            ],
          );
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
    db = new PrismaClient({ adapter: new PrismaPg(options, { schema }) });
    repo = new AuthPrismaRepository(db);
  }, 60_000);
  afterAll(async () => {
    await db?.$disconnect();
    if (pool) {
      try {
        await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await pool.end();
      }
    }
  });
  const account = (dni: string) =>
    UserEntity.create({
      id: randomUUID(),
      dni,
      passwordHash: "old-hash",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  const session = (userId: string) =>
    RefreshTokenEntity.create({
      userId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    });

  test("migrates an existing session without extending it and rotates it once into a DNI-free pair", async () => {
    const old = await db.refreshToken.findUniqueOrThrow({
      where: { id: previousId },
    });
    expect(old).toMatchObject({
      userId: previousUser,
      tokenHash: hash(previousToken),
      expiresAt: previousExpiry,
    });
    const refresh = new RefreshTokenUseCase(
      new UserPrismaRepository(db),
      repo,
      new JwtTokenService({ ...config, refreshTokenExpiresIn: "9d" }),
    );
    const issued = await refresh.execute(previousToken);
    expect(issued.user.dni).toBe("10000000");
    for (const token of [issued.accessToken, issued.refreshToken])
      expect(jwt.decode(token)).not.toHaveProperty("dni");
    const payload = jwt.decode(issued.refreshToken) as jwt.JwtPayload;
    expect(payload.exp! - payload.iat!).toBe(9 * 86400);
    expect(
      await db.refreshToken.findMany({ where: { userId: previousUser } }),
    ).toMatchObject([
      {
        tokenHash: hash(issued.refreshToken),
        expiresAt: new Date(payload.exp! * 1000),
      },
    ]);
    await expect(refresh.execute(previousToken)).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    });
    await repo.closeSession(issued.refreshToken);
    await repo.closeSession(issued.refreshToken);
    expect(
      await db.refreshToken.count({ where: { userId: previousUser } }),
    ).toBe(0);
  });

  test("a successful login cleans only that user's expired sessions and rolls back cleanup on failure", async () => {
    const user = account("10000006");
    const other = account("10000007");
    const expired = (userId: string) =>
      RefreshTokenEntity.create({
        userId,
        token: randomUUID(),
        expiresAt: new Date(0),
      });
    await repo.register(user, expired(user.id));
    const otherExpired = expired(other.id);
    await repo.register(other, otherExpired);
    const duplicate = RefreshTokenEntity.create({
      userId: user.id,
      token: otherExpired.token,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(repo.openSession(user, duplicate)).rejects.toMatchObject(
      duplicateRefreshToken,
    );
    expect(
      await db.refreshToken.count({
        where: { userId: user.id, expiresAt: new Date(0) },
      }),
    ).toBe(1);
    const fresh = session(user.id);
    expect(await repo.openSession(user, fresh)).toBe(true);
    expect(
      await db.refreshToken.findMany({ where: { userId: user.id } }),
    ).toMatchObject([{ tokenHash: hash(fresh.token) }]);
    expect(await db.refreshToken.count({ where: { userId: other.id } })).toBe(
      1,
    );
  });

  test("registers account and refresh atomically, rolling back on token failure", async () => {
    const user = account("10000001");
    const token = session(user.id);
    await repo.register(user, token);
    const other = account("10000002");
    await expect(
      repo.register(
        other,
        RefreshTokenEntity.create({
          userId: other.id,
          token: token.token,
          expiresAt: token.expiresAt,
        }),
      ),
    ).rejects.toMatchObject(duplicateRefreshToken);
    expect(await db.user.findUnique({ where: { id: other.id } })).toBeNull();
    expect(
      await db.syncClock.findUnique({ where: { userId: other.id } }),
    ).toBeNull();
    expect(
      await db.refreshToken.findUnique({
        where: { tokenHash: hash(token.token) },
      }),
    ).toMatchObject({ userId: user.id, expiresAt: token.expiresAt });
  });

  test("allows independent sessions but only one winner when rotating the same token", async () => {
    const user = account("10000003");
    const first = session(user.id);
    const second = session(user.id);
    await repo.register(user, first);
    expect(await repo.openSession(user, second)).toBe(true);
    const results = await Promise.all([
      repo.rotateSession(user, first.token, session(user.id)),
      repo.rotateSession(user, first.token, session(user.id)),
    ]);
    expect(results.sort()).toEqual([false, true]);
    expect(await db.refreshToken.count({ where: { userId: user.id } })).toBe(2);
    expect(
      await db.refreshToken.findUnique({
        where: { tokenHash: hash(second.token) },
      }),
    ).not.toBeNull();
  });

  test("restores a consumed refresh if inserting its replacement fails", async () => {
    const user = account("10000004");
    const first = session(user.id);
    const second = session(user.id);
    await repo.register(user, first);
    expect(await repo.openSession(user, second)).toBe(true);
    const sessions = () =>
      db.refreshToken.findMany({
        where: { userId: user.id },
        orderBy: { id: "asc" },
      });
    const before = await sessions();
    await expect(
      repo.rotateSession(user, first.token, second),
    ).rejects.toMatchObject(duplicateRefreshToken);
    expect(await sessions()).toEqual(before);
  });

  test("password changes invalidate sessions despite racing login and refresh", async () => {
    const user = account("10000005");
    const first = session(user.id);
    await repo.register(user, first);
    await Promise.all([
      repo.changePassword(user, "new-hash"),
      repo.openSession(user, session(user.id)),
      repo.rotateSession(user, first.token, session(user.id)),
    ]);
    expect(await db.refreshToken.count({ where: { userId: user.id } })).toBe(0);
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: user.id } })).password,
    ).toBe("new-hash");
    expect(await repo.openSession(user, session(user.id))).toBe(false);
  });
});
