import type { PrismaTransaction } from "./prisma/client";
import type { PrismaClient } from "./prisma/generated/client";

// Shared write mutex for Animal, Health, Breeding and the technical sync triggers.
export async function withPrismaOwnerTransaction<T>(
  client: PrismaClient,
  userId: string,
  operation: (transaction: PrismaTransaction) => Promise<T>,
): Promise<T> {
  return client.$transaction(
    async (transaction) => {
      const owners = await transaction.$queryRaw<{ userId: string }[]>`
        SELECT "userId" FROM sync_clocks WHERE "userId" = ${userId} FOR UPDATE`;
      if (owners.length !== 1)
        throw new Error("Owner transaction lock is unavailable.");
      return operation(transaction);
    },
    { isolationLevel: "ReadCommitted" },
  );
}
