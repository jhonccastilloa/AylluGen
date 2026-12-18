import type { SyncTable } from "../../domain/constants/SyncConstants";
import { SyncError } from "../../domain/errors/SyncError";
import type { ISyncReader, ISyncRecord } from "../../domain/ports/SyncReader";

export interface IPullSyncInput {
  userId: string;
  lastPulledAt: number | null;
}

export interface ISyncTableResult {
  updated: ISyncRecord[];
  deleted: string[];
}

export interface IPullSyncResult {
  version: number;
  changes: Record<SyncTable, ISyncTableResult>;
}

const empty = (): ISyncTableResult => ({
  updated: [],
  deleted: [],
});

export class PullSyncUseCase {
  constructor(private readonly syncReader: ISyncReader) {}

  async execute(input: IPullSyncInput): Promise<IPullSyncResult> {
    const since = input.lastPulledAt === null ? 0 : input.lastPulledAt;
    if (!Number.isSafeInteger(since) || since < 0)
      throw new SyncError(
        "SYNC_INVALID_CURSOR",
        "Marca de sincronización inválida.",
      );

    const { version, records } = await this.syncReader.readSnapshot(
      input.userId,
      since,
    );
    if (since > version)
      throw new SyncError(
        "SYNC_CURSOR_AHEAD",
        "La marca de sincronización supera la versión de la cuenta.",
      );

    const changes: IPullSyncResult["changes"] = {
      species: empty(),
      animals: empty(),
      health_records: empty(),
      breedings: empty(),
      matings: empty(),
      breeding_offspring: empty(),
    };
    for (const { table, id, record } of records) {
      // Echoing a creation as an insert can undo a pending local deletion.
      if (record) changes[table].updated.push(record);
      else if (since !== 0) changes[table].deleted.push(id);
    }
    return { version, changes };
  }
}
