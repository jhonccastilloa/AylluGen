import { HealthEntity } from "@ayllugen/core/health/domain/entities/HealthEntity";
import type { IAnimalSummary } from "@ayllugen/core/animal/domain/ports/AnimalReader";
import type {
  IHealthQuery,
  IHealthRepository,
} from "@ayllugen/core/health/domain/ports/HealthRepository";
import type { IHealthPageResult } from "@ayllugen/core/health/application/results/HealthPageResult";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";
import type {
  HealthRecord,
  Prisma,
} from "@infrastructure/database/prisma/generated/client";

const animalSelect = {
  id: true,
  userId: true,
  code: true,
  crotal: true,
  status: true,
  birthDate: true,
  exitDate: true,
} satisfies Prisma.AnimalSelect;

type HealthAnimalRow = Prisma.AnimalGetPayload<{ select: typeof animalSelect }>;

export class HealthPrismaRepository implements IHealthRepository {
  constructor(private readonly db: PrismaTransaction) {}

  async findById(userId: string, id: string): Promise<HealthEntity | null> {
    const row = await this.db.healthRecord.findFirst({ where: { userId, id } });
    return row ? HealthPrismaRepository.toEntity(row) : null;
  }

  async list(userId: string, query: IHealthQuery): Promise<IHealthPageResult> {
    const where: Prisma.HealthRecordWhereInput = {
      userId,
      animalId: query.animalId,
      type: query.type,
      status: query.status,
      animal: {
        userId,
        ...(query.activeAnimalsOnly ? { status: "ACTIVE" } : {}),
      },
      scheduledDate: HealthPrismaRepository.dateRange(
        query.scheduledFrom,
        query.scheduledTo,
      ),
      performedDate: HealthPrismaRepository.dateRange(
        query.performedFrom,
        query.performedTo,
      ),
    };
    const [rows, total] = await Promise.all([
      this.db.healthRecord.findMany({
        where,
        include: { animal: { select: animalSelect } },
        orderBy:
          query.orderBy === "SCHEDULED_DATE_ASC"
            ? [{ scheduledDate: "asc" }, { id: "asc" }]
            : [{ createdAt: "desc" }, { id: "asc" }],
        take: query.limit,
        skip: query.offset,
      }),
      this.db.healthRecord.count({ where }),
    ]);
    return {
      records: rows.map((row) => ({
        record: HealthPrismaRepository.toEntity(row),
        animal: HealthPrismaRepository.toAnimal(row.animal),
      })),
      total,
    };
  }

  async create(record: HealthEntity): Promise<HealthEntity> {
    const row = await this.db.healthRecord.create({
      data: {
        id: record.id,
        userId: record.userId,
        animalId: record.animalId,
        ...HealthPrismaRepository.toData(record),
      },
    });
    return HealthPrismaRepository.toEntity(row);
  }

  async update(record: HealthEntity): Promise<HealthEntity> {
    const row = await this.db.healthRecord.update({
      where: { id: record.id, userId: record.userId },
      data: {
        ...HealthPrismaRepository.toData(record),
        clientUpdatedAt: new Date(),
      },
    });
    return HealthPrismaRepository.toEntity(row);
  }

  async delete(userId: string, id: string): Promise<void> {
    await this.db.healthRecord.delete({ where: { id, userId } });
  }

  private static dateRange(
    from?: string,
    to?: string,
  ): Prisma.DateTimeNullableFilter | undefined {
    if (from === undefined && to === undefined) return undefined;
    return {
      ...(from === undefined ? {} : { gte: new Date(`${from}T00:00:00.000Z`) }),
      ...(to === undefined ? {} : { lte: new Date(`${to}T00:00:00.000Z`) }),
    };
  }

  private static toData(record: HealthEntity) {
    return {
      type: record.type,
      title: record.title,
      status: record.status,
      scheduledDate:
        record.scheduledDate === null
          ? null
          : new Date(`${record.scheduledDate}T00:00:00.000Z`),
      performedDate:
        record.performedDate === null
          ? null
          : new Date(`${record.performedDate}T00:00:00.000Z`),
      notes: record.notes,
      cancellationReason: record.cancellationReason,
    };
  }

  private static toEntity(row: HealthRecord): HealthEntity {
    return HealthEntity.restore({
      id: row.id,
      userId: row.userId,
      animalId: row.animalId,
      type: row.type,
      title: row.title,
      status: row.status,
      scheduledDate: row.scheduledDate?.toISOString().slice(0, 10) ?? null,
      performedDate: row.performedDate?.toISOString().slice(0, 10) ?? null,
      notes: row.notes,
      cancellationReason: row.cancellationReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  private static toAnimal(row: HealthAnimalRow): IAnimalSummary {
    return {
      id: row.id,
      userId: row.userId,
      code: row.code,
      crotal: row.crotal,
      status: row.status,
      birthDate: row.birthDate?.toISOString().slice(0, 10) ?? null,
      exitDate: row.exitDate?.toISOString().slice(0, 10) ?? null,
    };
  }
}
