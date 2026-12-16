import type { AnimalEntity } from "@ayllugen/core/animal/domain/entities/AnimalEntity";
import type { BreedingEntity } from "@ayllugen/core/breeding/domain/entities/BreedingEntity";
import type {
  ISpeciesKey,
  ISyncHistory,
  ISyncLivestock,
} from "@ayllugen/core/sync/application/ports/SyncLivestock";
import type { PrismaTransaction } from "@infrastructure/database/prisma/client";
import type { Animal } from "@infrastructure/database/prisma/generated/client";
import { AnimalPrismaRepository } from "../../../animal/infrastructure/persistence/AnimalPrismaRepository";
import { BreedingHistoryPrismaReader } from "../../../breeding/infrastructure/persistence/BreedingHistoryPrismaReader";
import { restore as restoreCycle } from "../../../breeding/infrastructure/persistence/BreedingPrismaRepository";
import { HealthHistoryPrismaReader } from "../../../health/infrastructure/persistence/HealthHistoryPrismaReader";

export class SyncPrismaLivestock implements ISyncLivestock {
  constructor(
    private readonly db: PrismaTransaction,
    private readonly userId: string,
  ) {}

  async readCycles(
    ids: string[],
    femaleIds: string[],
    offspringIds: string[],
  ): Promise<BreedingEntity[]> {
    if (!ids.length) return [];
    const rows = await this.db.breeding.findMany({
      where: {
        userId: this.userId,
        OR: [
          { id: { in: ids } },
          {
            femaleId: { in: femaleIds },
            status: { in: ["MATED", "PREGNANT"] },
          },
          { offspring: { some: { animalId: { in: offspringIds } } } },
        ],
      },
      include: { matings: true, offspring: true },
    });
    return rows.map(restoreCycle);
  }

  retainedHistory({ replacedHealthIds, replacedCycleIds }: ISyncHistory) {
    return {
      health: new HealthHistoryPrismaReader(this.db, replacedHealthIds),
      breeding: new BreedingHistoryPrismaReader(this.db, replacedCycleIds),
    };
  }

  async speciesKeys(
    proposed: readonly { id: string; name: string }[],
  ): Promise<ISpeciesKey[]> {
    // Use the very same ICU comparison as the unique expression index.
    return this.db.$queryRaw<ISpeciesKey[]>`
      SELECT id, species_name_key(name) AS key, false AS proposed
      FROM species WHERE "userId"=${this.userId}
      UNION ALL
      SELECT id, species_name_key(name), true
      FROM jsonb_to_recordset(${JSON.stringify(proposed)}::jsonb) AS p(id text,name text)`;
  }

  async readAnimals(
    ids: string[],
    proposed: readonly AnimalEntity[],
    removedSpecies: string[],
    relatedIds: string[],
  ): Promise<AnimalEntity[]> {
    if (!ids.length && !removedSpecies.length && !relatedIds.length) return [];
    const parents = proposed
      .flatMap((a) => [a.motherId, a.fatherId])
      .filter((id) => id !== null);
    const codes = proposed.map((a) => a.code);
    const crotals = proposed.map((a) => a.crotal).filter((c) => c !== null);
    // Follow existing ancestry from every proposed edge, even through animals
    // not sent in this Push. UNION bounds the walk if a node is shared.
    const rows = await this.db.$queryRaw<Animal[]>`
      WITH RECURSIVE lineage AS (
        SELECT id,"fatherId","motherId" FROM animals
        WHERE "userId"=${this.userId} AND id=ANY(${parents}::text[])
        UNION
        SELECT a.id,a."fatherId",a."motherId" FROM animals a
        JOIN lineage l ON a.id=l."fatherId" OR a.id=l."motherId"
        WHERE a."userId"=${this.userId}
      )
      SELECT a.* FROM animals a WHERE a."userId"=${this.userId} AND (
        a.id IN (SELECT id FROM lineage) OR a.id=ANY(${[...ids, ...relatedIds]}::text[])
        OR a."fatherId"=ANY(${ids}::text[]) OR a."motherId"=ANY(${ids}::text[])
        OR a.code=ANY(${codes}::text[]) OR a.crotal=ANY(${crotals}::text[])
        OR a."speciesId"=ANY(${removedSpecies}::text[]))`;
    return rows.map(AnimalPrismaRepository.toEntity);
  }

  async referencedByHistory(
    ids: string[],
    { deletedHealthIds, replacedCycleIds }: ISyncHistory,
  ): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.db.animal.findMany({
      where: {
        userId: this.userId,
        id: { in: ids },
        OR: [
          { healthRecords: { some: { id: { notIn: deletedHealthIds } } } },
          { productionRecords: { some: {} } },
          { birthLink: { is: { breedingId: { notIn: replacedCycleIds } } } },
          { maleBreedings: { some: { id: { notIn: replacedCycleIds } } } },
          { femaleBreedings: { some: { id: { notIn: replacedCycleIds } } } },
        ],
      },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  async releaseKeys(speciesIds: string[], animalIds: string[]): Promise<void> {
    // Immediate unique indexes cannot swap two keys in place. Only move
    // holders whose keys are claimed elsewhere in the validated final state.
    if (speciesIds.length)
      await this.db.$executeRaw`
      UPDATE species SET name=gen_random_uuid()::text
      WHERE "userId"=${this.userId} AND id=ANY(${speciesIds}::text[])`;
    if (animalIds.length)
      await this.db.$executeRaw`
      UPDATE animals SET code=upper(gen_random_uuid()::text),crotal=NULL
      WHERE "userId"=${this.userId} AND id=ANY(${animalIds}::text[])`;
  }
}
