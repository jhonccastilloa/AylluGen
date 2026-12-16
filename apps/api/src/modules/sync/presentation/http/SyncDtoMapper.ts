import type {
  IPullSyncResult,
  ISyncTableResult,
} from "@ayllugen/core/sync/application/use-cases/PullSyncUseCase";
import type { ISyncRecord } from "@ayllugen/core/sync/domain/ports/SyncReader";
import type { SyncChange } from "@ayllugen/core/sync/application/ports/SyncUnitOfWork";
import type { ISyncPushInput } from "@ayllugen/core/sync/application/services/withSyncPush";
import type {
  ISyncPullResponseDto,
  ISyncPushRequestDto,
  ISyncRecordDto,
  ISyncTableChangesDto,
} from "./syncDto";
import { syncPullResponseSchema } from "./syncSchema";

function project(
  changes: ISyncTableResult,
  fields: (data: ISyncRecord["fields"]) => Record<string, unknown>,
) {
  const row = (record: ISyncRecord) => ({
    id: record.id,
    created_at: record.clientCreatedAt,
    updated_at: record.clientUpdatedAt,
    ...fields(record.fields),
  });
  return {
    created: changes.created.map(row),
    updated: changes.updated.map(row),
    deleted: changes.deleted,
  };
}

export class SyncDtoMapper {
  static toPushInput(
    userId: string,
    { changes, lastPulledAt }: ISyncPushRequestDto,
  ): ISyncPushInput {
    const entries: SyncChange[] = [];
    function collect<T extends ISyncRecordDto>(
      table: SyncChange["table"],
      group: ISyncTableChangesDto<T> | undefined,
      project: (item: T) => SyncChange,
    ) {
      if (!group) return;
      for (const value of group.created) entries.push(project(value));
      for (const value of group.updated) entries.push(project(value));
      for (const id of group.deleted) entries.push({ table, id, row: null });
    }
    const row = <T>(record: ISyncRecordDto, fields: T) => ({
      clientCreatedAt: record.created_at,
      clientUpdatedAt: record.updated_at,
      fields,
    });
    collect("species", changes.species, (s) => ({
      table: "species",
      id: s.id,
      row: row(s, { name: s.name, description: s.description }),
    }));
    collect("animals", changes.animals, (a) => ({
      table: "animals",
      id: a.id,
      row: row(a, {
        code: a.code,
        crotal: a.crotal,
        sex: a.sex,
        speciesId: a.species_id,
        birthDate: a.birth_date,
        status: a.status,
        exitDate: a.exit_date,
        fatherId: a.father_id,
        motherId: a.mother_id,
      }),
    }));
    collect("health_records", changes.health_records, (h) => ({
      table: "health_records",
      id: h.id,
      row: row(h, {
        animalId: h.animal_id,
        type: h.type,
        title: h.title,
        status: h.status,
        scheduledDate: h.scheduled_date,
        performedDate: h.performed_date,
        notes: h.notes,
        cancellationReason: h.cancellation_reason,
      }),
    }));
    collect("breedings", changes.breedings, (b) => ({
      table: "breedings",
      id: b.id,
      row: row(b, {
        femaleId: b.female_id,
        maleId: b.male_id,
        status: b.status,
        confirmationDate: b.confirmation_date,
        confirmationNotes: b.confirmation_notes,
        expectedDeliveryDate: b.expected_delivery_date,
        outcomeDate: b.outcome_date,
        outcomeNotes: b.outcome_notes,
        liveBirths: b.live_births,
        stillbirths: b.stillbirths,
      }),
    }));
    collect("matings", changes.matings, (m) => ({
      table: "matings",
      id: m.id,
      row: row(m, {
        breedingId: m.breeding_id,
        matingDate: m.mating_date,
        method: m.method,
        notes: m.notes,
      }),
    }));
    collect("breeding_offspring", changes.breeding_offspring, (o) => ({
      table: "breeding_offspring",
      id: o.id,
      row: row(o, { breedingId: o.breeding_id, animalId: o.animal_id }),
    }));
    return { userId, lastPulledAt, changes: entries };
  }

  static toResponse({
    changes,
    version,
  }: IPullSyncResult): ISyncPullResponseDto {
    const result = syncPullResponseSchema.safeParse({
      timestamp: version,
      changes: {
        species: project(changes.species, (s) => ({
          name: s.name,
          description: s.description,
        })),
        animals: project(changes.animals, (a) => ({
          code: a.code,
          crotal: a.crotal,
          species_id: a.speciesId,
          sex: a.sex,
          birth_date: a.birthDate,
          status: a.status,
          exit_date: a.exitDate,
          father_id: a.fatherId,
          mother_id: a.motherId,
        })),
        health_records: project(changes.health_records, (h) => ({
          animal_id: h.animalId,
          type: h.type,
          title: h.title,
          status: h.status,
          scheduled_date: h.scheduledDate,
          performed_date: h.performedDate,
          notes: h.notes,
          cancellation_reason: h.cancellationReason,
        })),
        breedings: project(changes.breedings, (b) => ({
          female_id: b.femaleId,
          male_id: b.maleId,
          status: b.status,
          confirmation_date: b.confirmationDate,
          confirmation_notes: b.confirmationNotes,
          expected_delivery_date: b.expectedDeliveryDate,
          outcome_date: b.outcomeDate,
          outcome_notes: b.outcomeNotes,
          live_births: b.liveBirths,
          stillbirths: b.stillbirths,
        })),
        matings: project(changes.matings, (m) => ({
          breeding_id: m.breedingId,
          mating_date: m.matingDate,
          method: m.method,
          notes: m.notes,
        })),
        breeding_offspring: project(changes.breeding_offspring, (o) => ({
          breeding_id: o.breedingId,
          animal_id: o.animalId,
        })),
      },
    });
    // A broken server snapshot is not a client validation error. Never advance
    // the checkpoint with a partial response or disclose the affected row.
    if (!result.success) throw new Error("Invalid sync response");
    return result.data;
  }
}
