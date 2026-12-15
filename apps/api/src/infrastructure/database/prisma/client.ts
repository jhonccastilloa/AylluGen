import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";
import type { Prisma } from "./generated/client";
import { config } from "../../../shared/constants/config";

const adapter = new PrismaPg({
  connectionString: config.databaseUrl,
  max: 10,
  connectionTimeoutMillis: 5_000,
});
const prisma = new PrismaClient({
  adapter,
  // Query/error logging can include private record values. Use service metadata.
  log: ["warn"],
});

export { prisma };

export type PrismaTransaction = Prisma.TransactionClient;
