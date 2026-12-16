import { SYNC_TABLES } from "@ayllugen/core/sync/domain/constants/SyncConstants";
import type {
  ISyncReader,
  ISyncSnapshot,
} from "@ayllugen/core/sync/domain/ports/SyncReader";
import type { PrismaClient } from "@infrastructure/database/prisma/generated/client";

import { clockVersion, snapshotRecord } from "./syncSnapshot";

export class SyncPrismaReader implements ISyncReader {
  constructor(private readonly db: PrismaClient) {}

  async readSnapshot(userId: string, since: number): Promise<ISyncSnapshot> {
    const { version, rows } = await this.db.$transaction(
      async (tx) => {
        const clock = await tx.syncClock.findUnique({
          where: { userId },
          select: { version: true },
        });
        const version = clockVersion(clock?.version);
        const rows = await tx.syncRecord.findMany({
          where: {
            userId,
            tableName: { in: [...SYNC_TABLES] },
            version: { gt: BigInt(since), lte: BigInt(version) },
            ...(since === 0 ? { deleted: false } : {}),
          },
          select: {
            tableName: true,
            recordId: true,
            createdVersion: true,
            version: true,
            deleted: true,
            data: true,
          },
          orderBy: [
            { version: "asc" },
            { tableName: "asc" },
            { recordId: "asc" },
          ],
        });
        return { version, rows };
      },
      { isolationLevel: "RepeatableRead" },
    );

    const records = rows.map(
      ({ tableName, recordId: id, createdVersion, version, deleted, data }) => {
        const table = SYNC_TABLES.find((name) => name === tableName);
        if (!table || createdVersion < 1n || createdVersion > version)
          throw new Error("Invalid synchronization metadata");
        const entry = { table, id, createdVersion: Number(createdVersion) };
        return {
          ...entry,
          record: deleted ? null : snapshotRecord(userId, table, id, data),
        };
      },
    );
    return { version, records };
  }
}
