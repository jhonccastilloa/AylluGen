import type { IBreedingPageResult } from "@ayllugen/core/breeding/application/results/BreedingPageResult";
import { BreedingEntity } from "@ayllugen/core/breeding/domain/entities/BreedingEntity";
import { BreedingOffspringEntity } from "@ayllugen/core/breeding/domain/entities/BreedingOffspringEntity";
import { MatingEntity } from "@ayllugen/core/breeding/domain/entities/MatingEntity";
import type {
  IBreedingQuery,
  IBreedingRepository,
} from "@ayllugen/core/breeding/domain/ports/BreedingRepository";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";
import { Prisma } from "@infrastructure/database/prisma/generated/client";
import type { PrismaClient } from "@infrastructure/database/prisma/generated/client";

const children = {
  matings: { orderBy: [{ matingDate: "asc" }, { id: "asc" }] },
  offspring: { orderBy: { id: "asc" } },
} satisfies Prisma.BreedingInclude;

type CycleRow = Prisma.BreedingGetPayload<{ include: typeof children }>;

export function restore(row: CycleRow): BreedingEntity {
  return BreedingEntity.restore({
    ...row,
    confirmationDate: row.confirmationDate?.toISOString().slice(0, 10) ?? null,
    expectedDeliveryDate:
      row.expectedDeliveryDate?.toISOString().slice(0, 10) ?? null,
    outcomeDate: row.outcomeDate?.toISOString().slice(0, 10) ?? null,
    matings: row.matings.map((m) =>
      MatingEntity.restore({
        ...m,
        matingDate: m.matingDate.toISOString().slice(0, 10),
      }),
    ),
    offspring: row.offspring.map((o) => BreedingOffspringEntity.restore(o)),
  });
}

function date(value: string | null): Date | null {
  return value === null ? null : new Date(`${value}T00:00:00.000Z`);
}

function cycleData(cycle: BreedingEntity) {
  return {
    maleId: cycle.maleId,
    status: cycle.status,
    confirmationDate: date(cycle.confirmationDate),
    confirmationNotes: cycle.confirmationNotes,
    expectedDeliveryDate: date(cycle.expectedDeliveryDate),
    outcomeDate: date(cycle.outcomeDate),
    outcomeNotes: cycle.outcomeNotes,
    liveBirths: cycle.liveBirths,
    stillbirths: cycle.stillbirths,
  };
}

function matingData(mating: MatingEntity) {
  return {
    matingDate: new Date(`${mating.matingDate}T00:00:00.000Z`),
    method: mating.method,
    notes: mating.notes,
  };
}

function newMating(mating: MatingEntity) {
  return { id: mating.id, ...matingData(mating) };
}

function newLink(link: BreedingOffspringEntity) {
  return { id: link.id, animalId: link.animalId };
}

function childChanges(previous: BreedingEntity, next: BreedingEntity) {
  const oldMatings = new Map(previous.matings.map((m) => [m.id, m]));
  const oldLinks = new Map(previous.offspring.map((o) => [o.id, o.animalId]));
  const create = [];
  const update = [];
  for (const m of next.matings) {
    const old = oldMatings.get(m.id);
    if (!old) create.push(newMating(m));
    else if (
      old.matingDate !== m.matingDate ||
      old.method !== m.method ||
      old.notes !== m.notes
    ) {
      update.push({
        where: { id: m.id },
        data: { ...matingData(m), clientUpdatedAt: m.updatedAt },
      });
    }
    oldMatings.delete(m.id);
  }
  const links = [];
  for (const link of next.offspring) {
    const oldAnimal = oldLinks.get(link.id);
    if (oldAnimal === undefined) links.push(newLink(link));
    else if (oldAnimal !== link.animalId)
      throw new Error("Birth link identity cannot change.");
    oldLinks.delete(link.id);
  }
  return {
    matings: {
      create,
      update,
      delete: [...oldMatings.keys()].map((id) => ({ id })),
    },
    offspring: {
      create: links,
      delete: [...oldLinks.keys()].map((id) => ({ id })),
    },
  };
}

export class BreedingPrismaRepository implements IBreedingRepository {
  constructor(private readonly db: PrismaClient | PrismaTransaction) {}

  // Prisma may fetch the cycle and its two collections in separate statements.
  // Reads within the owner lock already have their transaction and must reuse it.
  private readSnapshot<T>(
    read: (db: PrismaTransaction) => Promise<T>,
  ): Promise<T> {
    if (
      "$transaction" in this.db &&
      typeof this.db.$transaction === "function"
    ) {
      return this.db.$transaction(read, { isolationLevel: "RepeatableRead" });
    }
    return read(this.db);
  }

  async findById(userId: string, id: string): Promise<BreedingEntity | null> {
    const row = await this.readSnapshot((db) =>
      db.breeding.findFirst({
        where: { userId, id },
        include: children,
      }),
    );
    return row ? restore(row) : null;
  }

  async hasOpenCycle(userId: string, femaleId: string): Promise<boolean> {
    return (
      (await this.db.breeding.findFirst({
        where: { userId, femaleId, status: { in: ["MATED", "PREGNANT"] } },
        select: { id: true },
      })) !== null
    );
  }

  async hasBirthLink(userId: string, animalId: string): Promise<boolean> {
    return (
      (await this.db.breedingOffspring.findFirst({
        where: { animalId, breeding: { userId } },
        select: { id: true },
      })) !== null
    );
  }

  async list(
    userId: string,
    query: IBreedingQuery,
  ): Promise<IBreedingPageResult> {
    const filters = [
      Prisma.sql`b."userId" = ${userId}`,
      Prisma.sql`f."userId" = ${userId}`,
    ];
    if (query.animalId !== undefined)
      filters.push(Prisma.sql`${query.animalId} IN (b."femaleId", b."maleId")`);
    if (query.femaleId !== undefined)
      filters.push(Prisma.sql`b."femaleId" = ${query.femaleId}`);
    if (query.maleId !== undefined)
      filters.push(Prisma.sql`b."maleId" = ${query.maleId}`);
    if (query.speciesId !== undefined)
      filters.push(Prisma.sql`f."speciesId" = ${query.speciesId}`);
    if (query.status !== undefined)
      filters.push(Prisma.sql`b.status = ${query.status}::"BreedingStatus"`);
    if (query.activeFemalesOnly) filters.push(Prisma.sql`f.status = 'ACTIVE'`);
    if (query.requireExpectedDate)
      filters.push(Prisma.sql`b."expectedDeliveryDate" IS NOT NULL`);
    if (query.expectedFrom !== undefined)
      filters.push(
        Prisma.sql`b."expectedDeliveryDate" >= ${query.expectedFrom}::date`,
      );
    if (query.expectedTo !== undefined)
      filters.push(
        Prisma.sql`b."expectedDeliveryDate" <= ${query.expectedTo}::date`,
      );

    // Filter and page by the first actual event, not createdAt or any matching mating.
    const needsStart =
      query.orderBy === "START_DATE_DESC" ||
      query.startFrom !== undefined ||
      query.startTo !== undefined;
    const firstMating = needsStart
      ? Prisma.sql`CROSS JOIN LATERAL (
      SELECT COALESCE(min(m."matingDate"), b."confirmationDate", b."outcomeDate") AS start_date
      FROM matings m WHERE m."breedingId" = b.id
    ) events`
      : Prisma.empty;
    if (query.startFrom !== undefined)
      filters.push(Prisma.sql`events.start_date >= ${query.startFrom}::date`);
    if (query.startTo !== undefined)
      filters.push(Prisma.sql`events.start_date <= ${query.startTo}::date`);
    const agenda = query.orderBy === "EXPECTED_DELIVERY_ASC";
    const dateColumn = agenda
      ? Prisma.sql`b."expectedDeliveryDate"`
      : Prisma.sql`events.start_date`;
    const direction = agenda ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    return this.readSnapshot(async (db) => {
      const [page] = await db.$queryRaw<{ ids: string[]; total: bigint }[]>`
        WITH matches AS (
          SELECT b.id, ${dateColumn} AS event_date
          FROM breedings b JOIN animals f ON f.id = b."femaleId" ${firstMating}
          WHERE ${Prisma.join(filters, " AND ")}
        )
        SELECT count(*) AS total, ARRAY(
          SELECT id FROM matches ORDER BY event_date ${direction}, id ASC
          LIMIT ${query.limit} OFFSET ${query.offset}
        ) AS ids FROM matches`;
      const total = Number(page.total);
      if (!page.ids.length) return { cycles: [], total };
      const rows = await db.breeding.findMany({
        where: { userId, id: { in: page.ids } },
        include: children,
      });
      const byId = new Map(rows.map((row) => [row.id, restore(row)]));
      return { cycles: page.ids.map((id) => byId.get(id)!), total };
    });
  }

  async create(cycle: BreedingEntity): Promise<BreedingEntity> {
    const row = await this.db.breeding.create({
      data: {
        id: cycle.id,
        userId: cycle.userId,
        femaleId: cycle.femaleId,
        ...cycleData(cycle),
        matings: { create: cycle.matings.map(newMating) },
        offspring: { create: cycle.offspring.map(newLink) },
      },
      include: children,
    });
    return restore(row);
  }

  async update(
    previous: BreedingEntity,
    next: BreedingEntity,
  ): Promise<BreedingEntity> {
    if (
      previous.id !== next.id ||
      previous.userId !== next.userId ||
      previous.femaleId !== next.femaleId
    )
      throw new Error("Breeding identity cannot change.");
    const row = await this.db.breeding.update({
      where: { id: previous.id, userId: previous.userId },
      data: {
        ...cycleData(next),
        clientUpdatedAt: next.updatedAt,
        ...childChanges(previous, next),
      },
      include: children,
    });
    return restore(row);
  }

  async delete(userId: string, id: string): Promise<void> {
    await this.db.breeding.delete({ where: { userId, id } });
  }
}
