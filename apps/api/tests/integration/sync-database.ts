import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  PullSyncUseCase,
  PushSyncUseCase,
} from "@ayllugen/core/sync/application/use-cases/index";
import { PrismaClient } from "../../src/infrastructure/database/prisma/generated/client";
import { SyncPrismaUnitOfWork } from "../../src/infrastructure/database/SyncPrismaUnitOfWork";
import { SyncPrismaReader } from "../../src/modules/sync/infrastructure/persistence/SyncPrismaReader";
import { SyncDtoMapper } from "../../src/modules/sync/presentation/http/SyncDtoMapper";
import { syncPushRequestSchema } from "../../src/modules/sync/presentation/http/syncSchema";
import { testDatabaseOptions } from "./connection";

export async function createSyncAccount(db: PrismaClient, dni: number) {
  const { id: userId } = await db.user.create({
    data: { dni: String(dni), password: "hash" },
  });
  const writer = new PushSyncUseCase(new SyncPrismaUnitOfWork(db));
  const reader = new PullSyncUseCase(new SyncPrismaReader(db));
  const pull = async (lastPulledAt: number | null = null) =>
    SyncDtoMapper.toResponse(await reader.execute({ userId, lastPulledAt }));
  const push = async (changes: unknown, lastPulledAt = 1) =>
    writer.execute(
      SyncDtoMapper.toPushInput(
        userId,
        syncPushRequestSchema.parse({ lastPulledAt, changes }),
      ),
    );
  return { userId, push, pull };
}

export async function createSyncDatabase() {
  const schema = `sync_test_${randomUUID().replaceAll("-", "")}`;
  const options = testDatabaseOptions(schema);
  const pool = new Pool(options);
  const db = new PrismaClient({ adapter: new PrismaPg(options, { schema }) });
  const close = async () => {
    await db.$disconnect();
    try {
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await pool.end();
    }
  };
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`);
    const client = await pool.connect();
    try {
      const root = path.resolve(__dirname, "../../prisma/migrations");
      const dirs = (await readdir(root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      for (const dir of dirs)
        await client.query(
          await readFile(path.join(root, dir, "migration.sql"), "utf8"),
        );
    } finally {
      client.release(true);
    }
    return { pool, db, close };
  } catch (error) {
    await close();
    throw error;
  }
}
