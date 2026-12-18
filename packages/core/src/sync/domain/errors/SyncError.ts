import { DomainError } from "../../../shared/errors/DomainError";
import type { DomainErrorKind } from "../../../shared/errors/DomainError";
import type { SyncTable } from "../constants/SyncConstants";

const kindByCode = {
  SYNC_INVALID_CURSOR: "validation",
  SYNC_CURSOR_AHEAD: "conflict",
  SYNC_CONFLICT: "conflict",
  SYNC_ID_UNAVAILABLE: "conflict",
  SYNC_IMMUTABLE_FIELD: "validation",
  SYNC_DUPLICATE_ID: "validation",
  SYNC_INVALID_MATING_CHANGE: "validation",
} satisfies Record<string, DomainErrorKind>;

export type SyncErrorCode = keyof typeof kindByCode;

// Preserve the originating module's public error without including a row payload.
export class SyncRecordError extends DomainError {
  readonly target: { table: SyncTable; id: string };
  constructor(
    { table, id }: { table: SyncTable; id: string },
    error: DomainError,
  ) {
    super(error.code, error.kind, error.message);
    this.target = { table, id };
  }
}

// A nested validation may already have identified a more specific submitted row.
export function failSyncRecord(
  target: SyncRecordError["target"],
  error: unknown,
): never {
  if (error instanceof DomainError && !(error instanceof SyncRecordError))
    throw new SyncRecordError(target, error);
  throw error;
}

export class SyncError extends DomainError {
  constructor(
    public readonly code: SyncErrorCode,
    message: string,
    public readonly target?: { table: SyncTable; id: string },
  ) {
    super(code, kindByCode[code], message);
  }
}
