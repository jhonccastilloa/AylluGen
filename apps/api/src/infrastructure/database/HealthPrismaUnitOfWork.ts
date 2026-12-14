import type {
  IHealthTransaction,
  IHealthUnitOfWork,
} from "@ayllugen/core/health/application/ports/HealthUnitOfWork";
import type { PrismaClient } from "./prisma/generated/client";
import { AnimalPrismaRepository } from "../../modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { HealthPrismaRepository } from "../../modules/health/infrastructure/persistence/HealthPrismaRepository";
import { withPrismaOwnerTransaction } from "./ownerTransaction";

export class HealthPrismaUnitOfWork implements IHealthUnitOfWork {
  constructor(private readonly client: PrismaClient) {}

  async withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IHealthTransaction) => Promise<T>,
  ): Promise<T> {
    return withPrismaOwnerTransaction(this.client, userId, (transaction) =>
      operation({
        animals: new AnimalPrismaRepository(transaction),
        health: new HealthPrismaRepository(transaction),
      }),
    );
  }
}
