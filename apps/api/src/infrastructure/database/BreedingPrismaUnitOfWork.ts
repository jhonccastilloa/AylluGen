import type {
  IBreedingTransaction,
  IBreedingUnitOfWork,
} from "@ayllugen/core/breeding/application/ports/BreedingUnitOfWork";
import { BreedingPrismaRepository } from "../../modules/breeding/infrastructure/persistence/BreedingPrismaRepository";
import { buildAnimalTransaction } from "./AnimalPrismaUnitOfWork";
import { withPrismaOwnerTransaction } from "./ownerTransaction";
import type { PrismaClient } from "./prisma/generated/client";

export class BreedingPrismaUnitOfWork implements IBreedingUnitOfWork {
  constructor(private readonly client: PrismaClient) {}

  async withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IBreedingTransaction) => Promise<T>,
  ): Promise<T> {
    return withPrismaOwnerTransaction(this.client, userId, (transaction) =>
      operation({
        breeding: new BreedingPrismaRepository(transaction),
        animal: buildAnimalTransaction(transaction),
      }),
    );
  }
}
