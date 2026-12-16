import type {
  ISyncTransaction,
  ISyncUnitOfWork,
} from "@ayllugen/core/sync/application/ports/SyncUnitOfWork";
import { SyncPrismaTransaction } from "../../modules/sync/infrastructure/persistence/SyncPrismaTransaction";
import { withPrismaOwnerTransaction } from "./ownerTransaction";
import type { PrismaClient } from "./prisma/generated/client";

export class SyncPrismaUnitOfWork implements ISyncUnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  withOwnerTransaction<T>(
    userId: string,
    operation: (tx: ISyncTransaction) => Promise<T>,
  ): Promise<T> {
    // One offline history may contain thousands of writes and deferred checks.
    return withPrismaOwnerTransaction(
      this.db,
      userId,
      (tx, version) =>
        operation(new SyncPrismaTransaction(tx, userId, version)),
      { timeout: 30_000 },
    );
  }
}
