import type {
  ISyncKey,
  ISyncTransaction,
  SyncTarget,
  SyncWrite,
} from "@ayllugen/core/sync/application/ports/SyncUnitOfWork";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";
import type { Prisma } from "@infrastructure/database/prisma/generated/client";
import { clockVersion, snapshotRecord } from "./syncSnapshot";
import { SyncPrismaLivestock } from "./SyncPrismaLivestock";

interface TargetRow extends ISyncKey {
  cascade: boolean;
  owned: boolean | null;
  version: bigint | null;
  deleted: boolean | null;
  data: Prisma.JsonValue;
}

const date = (value: string | null) =>
  value === null ? null : new Date(`${value}T00:00:00.000Z`);

export class SyncPrismaTransaction implements ISyncTransaction {
  readonly version: number;
  readonly livestock: SyncPrismaLivestock;
  constructor(
    private readonly db: PrismaTransaction,
    private readonly userId: string,
    version: bigint,
  ) {
    this.version = clockVersion(version);
    this.livestock = new SyncPrismaLivestock(db, userId);
  }

  async readTargets(
    keys: readonly ISyncKey[],
    deletedCycles: readonly string[],
  ): Promise<SyncTarget[]> {
    // The composite identity is global. Never load another owner's data or
    // version, even if the client happens to submit a reserved UUID.
    const rows = await this.db.$queryRaw<TargetRow[]>`
      WITH requested AS (
        SELECT k."table", k.id, false AS cascade
        FROM jsonb_to_recordset(${JSON.stringify(keys)}::jsonb) AS k("table" text, id text)
        UNION ALL
        SELECT 'matings', m.id, true FROM matings m
          JOIN breedings b ON b.id = m."breedingId"
          WHERE b."userId" = ${this.userId} AND b.id = ANY(${[...deletedCycles]}::text[])
      )
      SELECT k.*, r."userId" = ${this.userId} AS owned,
        CASE WHEN r."userId" = ${this.userId} THEN r.version END AS version,
        CASE WHEN r."userId" = ${this.userId} THEN r.deleted END AS deleted,
        CASE WHEN r."userId" = ${this.userId} THEN r.data END AS data
      FROM requested k LEFT JOIN sync_records r ON r."tableName" = k."table" AND r."recordId" = k.id
      WHERE k.cascade OR r."recordId" IS NOT NULL`;
    return rows.map(({ table, id, cascade, owned, version, deleted, data }) => {
      if (cascade && (!owned || deleted))
        throw new Error("Missing cascade tracking");
      if (!owned) return { table, id, available: false };
      if (!version || version < 1n || version > BigInt(this.version))
        throw new Error("Invalid synchronization metadata");
      return {
        table,
        id,
        available: true,
        version: Number(version),
        record: deleted ? null : snapshotRecord(this.userId, table, id, data),
      };
    });
  }

  // Batch only consecutive independent inserts. Flush before any change of
  // table or operation, preserving the order chosen by the core and one commit.
  async writeAll(ordered: readonly SyncWrite[]): Promise<void> {
    const animals: Prisma.AnimalCreateManyInput[] = [];
    const history: Prisma.HealthRecordCreateManyInput[] = [];
    for (const change of ordered) {
      const { table, row, previous } = change;
      if (
        animals.length &&
        (table !== "animals" || previous || !row || animals.length === 500)
      )
        await this.db.animal.createMany({ data: animals.splice(0) });
      if (
        history.length &&
        (table !== "health_records" ||
          previous ||
          !row ||
          history.length === 500)
      )
        await this.db.healthRecord.createMany({ data: history.splice(0) });
      if (row && !previous && table === "animals") {
        animals.push({
          id: change.id,
          userId: this.userId,
          clientCreatedAt: new Date(row.clientCreatedAt),
          ...animalData(row),
        });
      } else if (row && !previous && table === "health_records") {
        history.push({
          id: change.id,
          userId: this.userId,
          clientCreatedAt: new Date(row.clientCreatedAt),
          animalId: row.fields.animalId,
          ...healthData(row),
        });
      } else await this.writeOne(change);
    }
    if (animals.length) await this.db.animal.createMany({ data: animals });
    if (history.length)
      await this.db.healthRecord.createMany({ data: history });
  }

  private async writeOne({
    table,
    id,
    row,
    previous,
  }: SyncWrite): Promise<void> {
    const userId = this.userId;
    const where = { id, userId };
    const child = { id, breeding: { userId } };
    if (!row) {
      switch (table) {
        case "species":
          await this.db.species.delete({ where });
          return;
        case "animals":
          await this.db.animal.delete({ where });
          return;
        case "health_records":
          await this.db.healthRecord.delete({ where });
          return;
        case "breedings":
          await this.db.breeding.delete({ where });
          return;
        case "breeding_offspring":
          await this.db.breedingOffspring.delete({ where: child });
          return;
        case "matings":
          throw new Error("Matings are deleted by cycle cascade only");
      }
    }
    const clientUpdatedAt = new Date(row.clientUpdatedAt);
    const creation = { id, clientCreatedAt: new Date(row.clientCreatedAt) };
    switch (table) {
      case "species": {
        const { name, description } = row.fields;
        const data = { name, description, clientUpdatedAt };
        if (previous) await this.db.species.update({ where, data });
        else
          await this.db.species.create({
            data: { ...creation, userId, ...data },
          });
        return;
      }
      case "animals": {
        await this.db.animal.update({ where, data: animalData(row) });
        return;
      }
      case "health_records": {
        await this.db.healthRecord.update({ where, data: healthData(row) });
        return;
      }
      case "breedings": {
        const {
          femaleId,
          maleId,
          status,
          confirmationDate,
          confirmationNotes,
          expectedDeliveryDate,
          outcomeDate,
          outcomeNotes,
          liveBirths,
          stillbirths,
        } = row.fields;
        const data = {
          maleId,
          status,
          confirmationDate: date(confirmationDate),
          confirmationNotes,
          expectedDeliveryDate: date(expectedDeliveryDate),
          outcomeDate: date(outcomeDate),
          outcomeNotes,
          liveBirths,
          stillbirths,
          clientUpdatedAt,
        };
        if (previous) await this.db.breeding.update({ where, data });
        else
          await this.db.breeding.create({
            data: { ...creation, userId, femaleId, ...data },
          });
        return;
      }
      case "matings": {
        const { breedingId, matingDate, method, notes } = row.fields;
        const data = {
          matingDate: new Date(`${matingDate}T00:00:00.000Z`),
          method,
          notes,
          clientUpdatedAt,
        };
        if (previous) await this.db.mating.update({ where: child, data });
        else
          await this.db.mating.create({
            data: {
              ...creation,
              breeding: { connect: { id: breedingId, userId } },
              ...data,
            },
          });
        return;
      }
      case "breeding_offspring": {
        const { breedingId, animalId } = row.fields;
        if (previous)
          await this.db.breedingOffspring.update({
            where: child,
            data: { clientUpdatedAt },
          });
        else
          await this.db.breedingOffspring.create({
            data: {
              ...creation,
              clientUpdatedAt,
              breeding: { connect: { id: breedingId, userId } },
              animal: { connect: { id: animalId, userId } },
            },
          });
      }
    }
  }
}

type Row<T extends SyncWrite["table"]> = NonNullable<
  Extract<SyncWrite, { table: T }>["row"]
>;

function animalData(row: Row<"animals">) {
  const {
    code,
    crotal,
    sex,
    speciesId,
    birthDate,
    status,
    exitDate,
    fatherId,
    motherId,
  } = row.fields;
  return {
    code,
    crotal,
    sex,
    speciesId,
    birthDate: date(birthDate),
    status,
    exitDate: date(exitDate),
    fatherId,
    motherId,
    clientUpdatedAt: new Date(row.clientUpdatedAt),
  };
}

function healthData(row: Row<"health_records">) {
  const {
    type,
    title,
    status,
    scheduledDate,
    performedDate,
    notes,
    cancellationReason,
  } = row.fields;
  return {
    type,
    title,
    status,
    scheduledDate: date(scheduledDate),
    performedDate: date(performedDate),
    notes,
    cancellationReason,
    clientUpdatedAt: new Date(row.clientUpdatedAt),
  };
}
