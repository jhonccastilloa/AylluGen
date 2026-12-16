import type { IHealthHistoryReader } from "@ayllugen/core/health/domain/ports/HealthHistoryReader";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";
import type { Prisma } from "@infrastructure/database/prisma/generated/client";

export class HealthHistoryPrismaReader implements IHealthHistoryReader {
  constructor(
    private readonly db: PrismaTransaction,
    private readonly excludedIds: string[] = [],
  ) {}

  async hasDateConflict(
    userId: string,
    animalId: string,
    birthDate: string | null,
    exitDate: string | null,
  ): Promise<boolean> {
    const conflicts: Prisma.HealthRecordWhereInput[] = [];
    if (birthDate !== null) {
      const birth = new Date(`${birthDate}T00:00:00.000Z`);
      conflicts.push(
        { scheduledDate: { lt: birth } },
        { performedDate: { lt: birth } },
      );
    }
    if (exitDate !== null) {
      conflicts.push({
        performedDate: { gt: new Date(`${exitDate}T00:00:00.000Z`) },
      });
    }
    if (!conflicts.length) return false;
    const row = await this.db.healthRecord.findFirst({
      where: {
        userId,
        animalId,
        OR: conflicts,
        ...(this.excludedIds.length ? { id: { notIn: this.excludedIds } } : {}),
      },
      select: { id: true },
    });
    return row !== null;
  }
}
