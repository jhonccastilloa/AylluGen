import type { PrismaTransaction } from "./prisma/client";
import type { PrismaClient } from "./prisma/generated/client";

// Species, Animal, Health, Breeding and the database triggers lock the same owner row.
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
