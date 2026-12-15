import type {
  IAnimalTransaction,
  IAnimalUnitOfWork,
} from "@ayllugen/core/animal/application/ports/AnimalUnitOfWork";
import type { PrismaClient } from "./prisma/generated/client";
import type { PrismaTransaction } from "./prisma/client";
import { AnimalPrismaRepository } from "../../modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { SpeciePrismaReader } from "../../modules/specie/infrastructure/persistence/SpeciePrismaReader";
import { HealthHistoryPrismaReader } from "../../modules/health/infrastructure/persistence/HealthHistoryPrismaReader";
import { BreedingHistoryPrismaReader } from "../../modules/breeding/infrastructure/persistence/BreedingHistoryPrismaReader";
import { withPrismaOwnerTransaction } from "./ownerTransaction";

export function buildAnimalTransaction(
  transaction: PrismaTransaction,
): IAnimalTransaction {
  return {
    animals: new AnimalPrismaRepository(transaction),
    species: new SpeciePrismaReader(transaction),
    health: new HealthHistoryPrismaReader(transaction),
    breeding: new BreedingHistoryPrismaReader(transaction),
  };
}

export class AnimalPrismaUnitOfWork implements IAnimalUnitOfWork {
  constructor(private readonly client: PrismaClient) {}

  async withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IAnimalTransaction) => Promise<T>,
  ): Promise<T> {
    return withPrismaOwnerTransaction(this.client, userId, (transaction) =>
      operation(buildAnimalTransaction(transaction)),
    );
  }
}
