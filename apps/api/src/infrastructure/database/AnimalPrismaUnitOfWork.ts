import type {
  IAnimalTransaction,
  IAnimalUnitOfWork,
} from "@ayllugen/core/animal/application/ports/AnimalUnitOfWork";
import type { PrismaClient } from "./prisma/generated/client";
import { AnimalPrismaRepository } from "../../modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { SpeciePrismaReader } from "../../modules/specie/infrastructure/persistence/SpeciePrismaReader";
import { HealthHistoryPrismaReader } from "../../modules/health/infrastructure/persistence/HealthHistoryPrismaReader";
import { withPrismaOwnerTransaction } from "./ownerTransaction";

export class AnimalPrismaUnitOfWork implements IAnimalUnitOfWork {
  constructor(private readonly client: PrismaClient) {}

  async withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IAnimalTransaction) => Promise<T>,
  ): Promise<T> {
    return withPrismaOwnerTransaction(this.client, userId, (transaction) =>
      operation({
        animals: new AnimalPrismaRepository(transaction),
        species: new SpeciePrismaReader(transaction),
        health: new HealthHistoryPrismaReader(transaction),
      }),
    );
  }
}
