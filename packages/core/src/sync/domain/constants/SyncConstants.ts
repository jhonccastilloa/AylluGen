export const SYNC_TABLES = [
  "species",
  "animals",
  "health_records",
  "breedings",
  "matings",
  "breeding_offspring",
] as const;

export type SyncTable = (typeof SYNC_TABLES)[number];
