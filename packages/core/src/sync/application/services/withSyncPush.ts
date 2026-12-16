import { SyncError } from "../../domain/errors/SyncError";
import type {
  ISyncKey,
  ISyncTransaction,
  ISyncUnitOfWork,
  SyncChange,
  SyncWrite,
} from "../ports/SyncUnitOfWork";

export interface ISyncPushInput {
  userId: string;
  lastPulledAt: number;
  changes: readonly SyncChange[];
}

const key = ({ table, id }: ISyncKey) => `${table}:${id}`;

function checkIdentity({ table, id, row, previous }: SyncWrite): void {
  if (!row || !previous) return;
  const before = previous.fields;
  if (
    row.clientCreatedAt !== previous.clientCreatedAt ||
    (table === "health_records" && row.fields.animalId !== before.animalId) ||
    (table === "breedings" && row.fields.femaleId !== before.femaleId) ||
    (table === "matings" && row.fields.breedingId !== before.breedingId) ||
    (table === "breeding_offspring" &&
      (row.fields.breedingId !== before.breedingId ||
        row.fields.animalId !== before.animalId))
  )
    throw new SyncError(
      "SYNC_IMMUTABLE_FIELD",
      "No se puede cambiar la identidad, la asociación o la fecha de creación del registro.",
      { table, id },
    );
}

// Compare only projected fields: audit timestamps and versions belong to the server.
export function isUnchanged({ row, previous }: SyncWrite): boolean {
  return (
    !!row &&
    !!previous &&
    row.clientCreatedAt === previous.clientCreatedAt &&
    row.clientUpdatedAt === previous.clientUpdatedAt &&
    Object.entries(row.fields).every(
      ([name, value]) => previous.fields[name] === value,
    )
  );
}

// The caller must validate the combined business state and order writes inside
// this callback. Never expose a preflight result to a separate transaction.
export async function withSyncPush(
  unit: ISyncUnitOfWork,
  { userId, lastPulledAt, changes }: ISyncPushInput,
  apply: (tx: ISyncTransaction, changes: readonly SyncWrite[]) => Promise<void>,
): Promise<void> {
  if (!Number.isSafeInteger(lastPulledAt) || lastPulledAt < 1)
    throw new SyncError(
      "SYNC_INVALID_CURSOR",
      "Marca de sincronización inválida.",
    );
  const keys: ISyncKey[] = [];
  const seen = new Set<string>();
  const deletedCycles = new Set<string>();
  for (const { table, id, row } of changes) {
    const target = { table, id };
    if (seen.has(key(target)))
      throw new SyncError(
        "SYNC_DUPLICATE_ID",
        "ID repetido en la misma colección.",
        target,
      );
    seen.add(key(target));
    keys.push(target);
    if (table === "breedings" && !row) deletedCycles.add(id);
  }
  await unit.withOwnerTransaction(userId, async (tx) => {
    if (lastPulledAt > tx.version)
      throw new SyncError(
        "SYNC_CURSOR_AHEAD",
        "La marca de sincronización supera la versión de la cuenta.",
      );
    if (!keys.length) return;
    const targets = await tx.readTargets(keys, [...deletedCycles]);
    const current = new Map(targets.map((target) => [key(target), target]));
    // Version checks precede no-op detection, even after a lost response.
    for (const target of targets) {
      if (!target.available || target.version <= lastPulledAt) continue;
      if (!target.record) continue; // A repeated delete is successful even with an older cursor.
      const { table, id } = target;
      throw new SyncError(
        "SYNC_CONFLICT",
        "El registro cambió después de la descarga. Vuelve a sincronizar.",
        { table, id },
      );
    }
    const plan: SyncWrite[] = [];
    for (const change of changes) {
      const { table, id, row } = change;
      const target = current.get(key(change));
      if (target && (!target.available || !target.record)) {
        if (!row) continue;
        if (target.available && target.version > lastPulledAt)
          throw new SyncError(
            "SYNC_CONFLICT",
            "El registro se eliminó después de la descarga. Vuelve a sincronizar.",
            { table, id },
          );
        throw new SyncError(
          "SYNC_ID_UNAVAILABLE",
          "No se puede utilizar esta identidad.",
          { table, id },
        );
      }
      const previous = target?.record ?? null;
      if (!row && !previous) continue;
      const write = { ...change, previous };
      checkIdentity(write);
      if (change.table === "matings") {
        const cycle =
          change.row?.fields.breedingId ?? previous?.fields.breedingId;
        if (typeof cycle !== "string")
          throw new Error("Invalid mating snapshot");
        if (!change.row && deletedCycles.has(cycle)) continue; // ON DELETE CASCADE
        if (!change.row || deletedCycles.has(cycle))
          throw new SyncError(
            "SYNC_INVALID_MATING_CHANGE",
            "El empadre solo se elimina junto con su ciclo y no puede guardarse sin él.",
            { table, id },
          );
      }
      if (!isUnchanged(write)) plan.push(write);
    }
    if (plan.length) await apply(tx, plan);
  });
}
