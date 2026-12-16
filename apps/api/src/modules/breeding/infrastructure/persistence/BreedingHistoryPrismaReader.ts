import type {
  IBreedingHistoryReader,
  ILinkedBirth,
} from "@ayllugen/core/breeding/domain/ports/BreedingHistoryReader";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";
import type { Prisma } from "@infrastructure/database/prisma/generated/client";

export class BreedingHistoryPrismaReader implements IBreedingHistoryReader {
  constructor(
    private readonly db: PrismaTransaction,
    private readonly excludedIds: string[] = [],
  ) {}

  private scope(userId: string): Prisma.BreedingWhereInput {
    return this.excludedIds.length
      ? { userId, id: { notIn: this.excludedIds } }
      : { userId };
  }

  async findBirth(
    userId: string,
    animalId: string,
  ): Promise<ILinkedBirth | null> {
    const cycle = await this.db.breeding.findFirst({
      where: { ...this.scope(userId), offspring: { some: { animalId } } },
      select: { femaleId: true, maleId: true, outcomeDate: true },
    });
    if (!cycle) return null;
    if (!cycle.outcomeDate) throw new Error("Missing linked delivery date.");
    return {
      motherId: cycle.femaleId,
      fatherId: cycle.maleId,
      birthDate: cycle.outcomeDate.toISOString().slice(0, 10),
    };
  }

  async hasDateConflict(
    userId: string,
    animalId: string,
    birthDate: string | null,
    exitDate: string | null,
  ): Promise<boolean> {
    const conflicts: Prisma.BreedingWhereInput[] = [];
    if (birthDate !== null) {
      const birth = new Date(`${birthDate}T00:00:00Z`);
      conflicts.push(
        { femaleId: animalId, outcomeDate: { lt: birth } },
        {
          AND: [
            { OR: [{ femaleId: animalId }, { maleId: animalId }] },
            {
              OR: [
                { confirmationDate: { lt: birth } },
                { matings: { some: { matingDate: { lt: birth } } } },
                { status: "DELIVERED", outcomeDate: { lte: birth } },
              ],
            },
          ],
        },
      );
    }
    if (exitDate !== null) {
      const exit = new Date(`${exitDate}T00:00:00Z`);
      conflicts.push(
        {
          femaleId: animalId,
          OR: [
            { confirmationDate: { gt: exit } },
            { outcomeDate: { gt: exit } },
            { matings: { some: { matingDate: { gt: exit } } } },
          ],
        },
        {
          maleId: animalId,
          matings: { some: { method: "NATURAL", matingDate: { gt: exit } } },
        },
      );
    }
    if (!conflicts.length) return false;
    return (
      (await this.db.breeding.findFirst({
        where: { ...this.scope(userId), OR: conflicts },
        select: { id: true },
      })) !== null
    );
  }
}
