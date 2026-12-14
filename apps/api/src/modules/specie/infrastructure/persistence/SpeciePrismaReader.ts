import type { ISpecieReader } from "@ayllugen/core/species/domain/ports/SpecieReader";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";

export class SpeciePrismaReader implements ISpecieReader {
  constructor(private readonly db: PrismaTransaction) {}

  async exists(userId: string, speciesId: string): Promise<boolean> {
    const row = await this.db.species.findFirst({
      where: { userId, id: speciesId },
      select: { id: true },
    });
    return row !== null;
  }
}
