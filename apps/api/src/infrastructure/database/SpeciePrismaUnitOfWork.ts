import type {
  ISpecieTransaction,
  ISpecieUnitOfWork,
} from "@ayllugen/core/species/application/ports/SpecieUnitOfWork";
import { SpeciePrismaRepository } from "../../modules/specie/infrastructure/persistence/SpeciePrismaRepository";
import { withPrismaOwnerTransaction } from "./ownerTransaction";
import type { PrismaClient } from "./prisma/generated/client";

export class SpeciePrismaUnitOfWork implements ISpecieUnitOfWork {
  constructor(private readonly client: PrismaClient) {}

  withOwnerTransaction<T>(
    userId: string,
    operation: (stores: ISpecieTransaction) => Promise<T>,
  ): Promise<T> {
    return withPrismaOwnerTransaction(this.client, userId, (transaction) =>
      operation({ species: new SpeciePrismaRepository(transaction) }),
    );
  }
}
