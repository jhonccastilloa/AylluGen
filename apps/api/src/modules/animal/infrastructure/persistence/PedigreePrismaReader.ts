import type {
  IPedigreeAnimal,
  IPedigreeReader,
} from "@ayllugen/core/animal/domain/ports/PedigreeReader";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";
import { Prisma } from "@infrastructure/database/prisma/generated/client";

export class PedigreePrismaReader implements IPedigreeReader {
  constructor(private readonly db: PrismaTransaction) {}

  async loadPedigree(
    userId: string,
    roots: readonly string[],
    generations: number,
  ): Promise<readonly IPedigreeAnimal[]> {
    if (!roots.length) return [];
    // One snapshot for both roots. The same animal may occur at multiple depths;
    // keep its parent edges once and let the core reconstruct independent paths.
    return this.db.$queryRaw<IPedigreeAnimal[]>`
      WITH RECURSIVE pedigree AS (
        SELECT id, "userId", sex, "speciesId", "fatherId", "motherId", 0 AS depth
        FROM animals WHERE "userId" = ${userId} AND id IN (${Prisma.join([...roots])})
        UNION
        SELECT a.id, a."userId", a.sex, a."speciesId", a."fatherId", a."motherId", p.depth + 1
        FROM pedigree p JOIN animals a ON a.id IN (p."fatherId", p."motherId")
        WHERE a."userId" = ${userId} AND p.depth < ${generations}
      )
      SELECT DISTINCT id, "userId", sex::text AS sex, "speciesId", "fatherId", "motherId"
      FROM pedigree`;
  }
}
