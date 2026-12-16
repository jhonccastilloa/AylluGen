import type { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import { HEALTH_STATUSES } from "../../../health/domain/constants/HealthConstants";
import { HealthEntity } from "../../../health/domain/entities/HealthEntity";
import { HealthError } from "../../../health/domain/errors/HealthError";
import {
  requireActiveHealthAnimal,
  requireScheduledHealth,
  validateHealthAnimalDates,
} from "../../../health/domain/services/HealthRules";
import { DomainError } from "../../../shared/errors/DomainError";
import { SyncRecordError } from "../../domain/errors/SyncError";
import type { SyncWrite } from "../ports/SyncUnitOfWork";
import { isUnchanged } from "./withSyncPush";

export type HealthWrite = Extract<SyncWrite, { table: "health_records" }>;

export function planHealth(userId: string, changes: readonly HealthWrite[]) {
  const saves: { write: HealthWrite; record: HealthEntity }[] = [];
  const deletes: HealthWrite[] = [];
  const animalIds = new Set<string>();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  for (const change of changes) {
    const { row, id, previous } = change;
    if (!row) {
      deletes.push(change);
      continue;
    }
    try {
      const record = HealthEntity.create(
        { ...row.fields, id, userId, createdAt: now, updatedAt: now },
        today,
      );
      if (previous && previous.fields.status !== record.status) {
        const status = HEALTH_STATUSES.find(
          (s) => s === previous.fields.status,
        );
        if (!status) throw new Error("Invalid stored health status");
        requireScheduledHealth({ status });
      }
      const { title, notes, cancellationReason } = record;
      const fields = { ...row.fields, title, notes, cancellationReason };
      const write = { ...change, row: { ...row, fields } };
      if (isUnchanged(write)) continue;
      animalIds.add(record.animalId);
      saves.push({ write, record });
    } catch (error) {
      if (error instanceof DomainError)
        throw new SyncRecordError(change, error);
      throw error;
    }
  }
  const deletedHealthIds = deletes.map((d) => d.id);
  const replacedHealthIds = [
    ...deletedHealthIds,
    ...saves.filter(({ write }) => write.previous).map(({ write }) => write.id),
  ];
  return {
    saves: saves.map(({ write }) => write),
    deletes,
    animalIds: [...animalIds],
    replacedHealthIds,
    deletedHealthIds,
    validateAnimals(
      before: ReadonlyMap<string, AnimalEntity>,
      after: ReadonlyMap<string, AnimalEntity>,
    ) {
      for (const { write: change, record } of saves) {
        const animal = after.get(record.animalId);
        const prior = before.get(record.animalId);
        try {
          if (!animal)
            throw new HealthError(
              "HEALTH_ANIMAL_NOT_FOUND",
              "Animal no encontrado.",
            );
          validateHealthAnimalDates(record, animal);
          // A new cancellation implies an earlier local scheduling. Completed
          // interventions can also be entered directly as historical facts.
          const scheduling =
            record.status === "SCHEDULED" &&
            record.scheduledDate !== change.previous?.fields.scheduledDate;
          const cancelledLocally =
            !change.previous && record.status === "CANCELLED";
          if (
            (scheduling || cancelledLocally) &&
            prior &&
            prior.status !== "ACTIVE"
          )
            requireActiveHealthAnimal(animal);
        } catch (error) {
          if (error instanceof DomainError)
            throw new SyncRecordError(change, error);
          throw error;
        }
      }
    },
  };
}
