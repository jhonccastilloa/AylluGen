import type { SyncTable } from "@ayllugen/core/sync/domain/constants/SyncConstants";
import type { ISyncRecord } from "@ayllugen/core/sync/domain/ports/SyncReader";
import type { Prisma } from "@infrastructure/database/prisma/generated/client";

export function clockVersion(version: bigint | undefined): number {
  if (!version || version < 1n || version > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Invalid synchronization clock");
  return Number(version);
}

// PostgreSQL to_jsonb(timestamp(3)) omits the UTC suffix used by the API.
function deviceTime(value: unknown): number {
  if (typeof value !== "string") throw new Error("Missing sync device time");
  const time = Date.parse(`${value}Z`);
  if (!Number.isSafeInteger(time)) throw new Error("Invalid sync device time");
  return time;
}

export function snapshotRecord(
  userId: string,
  table: SyncTable,
  id: string,
  data: Prisma.JsonValue,
): ISyncRecord {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.id !== id ||
    (table !== "matings" &&
      table !== "breeding_offspring" &&
      data.userId !== userId)
  )
    throw new Error("Invalid synchronization snapshot");
  return {
    id,
    clientCreatedAt: deviceTime(data.clientCreatedAt),
    clientUpdatedAt: deviceTime(data.clientUpdatedAt),
    fields: data,
  };
}
