import type { SyncTable } from "../constants/SyncConstants";

export interface ISyncRecord {
  id: string;
  clientCreatedAt: number;
  clientUpdatedAt: number;
  fields: Readonly<Record<string, unknown>>;
}

export interface ISyncSnapshot {
  version: number;
  records: readonly {
    table: SyncTable;
    createdVersion: number;
    record: ISyncRecord | null;
    id: string;
  }[];
}

export interface ISyncReader {
  // Read the owner clock and all changes in (since, version] in one snapshot.
  readSnapshot(userId: string, since: number): Promise<ISyncSnapshot>;
}
