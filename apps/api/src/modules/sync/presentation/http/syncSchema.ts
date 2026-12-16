import { z } from "@presentation/http/zod";
import { speciesFieldsSchema } from "@ayllugen/shared/contracts/species";
import {
  ANIMAL_IDENTIFIER_MAX_LENGTH,
  ANIMAL_SEXES,
  ANIMAL_STATUSES,
} from "@ayllugen/core/animal/domain/constants/AnimalConstants";
import {
  BREEDING_NOTES_MAX_LENGTH,
  BREEDING_STATUSES,
  MATING_METHODS,
  MAX_BIRTH_COUNT,
} from "@ayllugen/core/breeding/domain/constants/BreedingConstants";
import {
  HEALTH_CANCELLATION_REASON_MAX_LENGTH,
  HEALTH_NOTES_MAX_LENGTH,
  HEALTH_STATUSES,
  HEALTH_TITLE_MAX_LENGTH,
  HEALTH_TYPES,
} from "@ayllugen/core/health/domain/constants/HealthConstants";
import type {
  ISyncPullRequestDto,
  ISyncPullResponseDto,
  ISyncPushRequestDto,
  ISyncRecordDto,
} from "./syncDto";

// The original species catalog assigned GUIDs without RFC version bits.
const id = z.guid();
const date = z.iso.date().refine((value) => value >= "0001-01-01");
const deviceTime = z.int().min(-62_135_596_800_000).max(253_402_300_799_999);
const record = { id, created_at: deviceTime, updated_at: deviceTime };
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => value.trim().length > 0);
const identifier = text(ANIMAL_IDENTIFIER_MAX_LENGTH);
const breedingNotes = text(BREEDING_NOTES_MAX_LENGTH).nullable();
const births = z.int().min(0).max(MAX_BIRTH_COUNT).nullable();

const species = z.strictObject({ ...record, ...speciesFieldsSchema.shape });
const animal = z.strictObject({
  ...record,
  code: identifier,
  crotal: identifier.nullable(),
  species_id: id,
  sex: z.enum(ANIMAL_SEXES),
  birth_date: date.nullable(),
  status: z.enum(ANIMAL_STATUSES),
  exit_date: date.nullable(),
  father_id: id.nullable(),
  mother_id: id.nullable(),
});
const health = z.strictObject({
  ...record,
  animal_id: id,
  type: z.enum(HEALTH_TYPES),
  title: text(HEALTH_TITLE_MAX_LENGTH),
  status: z.enum(HEALTH_STATUSES),
  scheduled_date: date.nullable(),
  performed_date: date.nullable(),
  notes: text(HEALTH_NOTES_MAX_LENGTH).nullable(),
  cancellation_reason: text(HEALTH_CANCELLATION_REASON_MAX_LENGTH).nullable(),
});
const breeding = z.strictObject({
  ...record,
  female_id: id,
  male_id: id.nullable(),
  status: z.enum(BREEDING_STATUSES),
  confirmation_date: date.nullable(),
  confirmation_notes: breedingNotes,
  expected_delivery_date: date.nullable(),
  outcome_date: date.nullable(),
  outcome_notes: breedingNotes,
  live_births: births,
  stillbirths: births,
});
const mating = z.strictObject({
  ...record,
  breeding_id: id,
  mating_date: date,
  method: z.enum(MATING_METHODS).nullable(),
  notes: breedingNotes,
});
const offspringLink = z.strictObject({
  ...record,
  breeding_id: id,
  animal_id: id,
});

// WatermelonDB may send local bookkeeping fields. Never persist or echo them.
function withoutLocalMetadata(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const { _status, _changed, ...fields } = value as Record<string, unknown>;
  return fields;
}

function tableChanges<T extends ISyncRecordDto>(
  schema: z.ZodType<T>,
  push: boolean,
) {
  const rows = z.array(
    push ? z.preprocess(withoutLocalMetadata, schema) : schema,
  );
  return z
    .strictObject({ created: rows, updated: rows, deleted: z.array(id) })
    .superRefine((changes, ctx) => {
      const seen = new Set<string>();
      for (const group of ["created", "updated", "deleted"] as const) {
        changes[group].forEach((item, index) => {
          const key = typeof item === "string" ? item : item.id;
          if (seen.has(key))
            ctx.addIssue({
              code: "custom",
              path: [group, index],
              message: "ID repetido en la misma colección.",
            });
          seen.add(key);
        });
      }
    });
}

function changesSchema(push: boolean) {
  return z.strictObject({
    species: tableChanges(species, push),
    animals: tableChanges(animal, push),
    health_records: tableChanges(health, push),
    breedings: tableChanges(breeding, push),
    matings: tableChanges(mating, push),
    breeding_offspring: tableChanges(offspringLink, push),
  });
}

const version = z.int().positive();

export const syncPullRequestSchema = z.strictObject({
  lastPulledAt: z.int().nonnegative().nullable(),
  schemaVersion: z.literal(1),
  // OpenAPI 3.0 has no null type. Restrict the nullable value to null alone.
  migration: z.null().openapi({ enum: [null] }),
}) satisfies z.ZodType<ISyncPullRequestDto>;

export const syncPullResponseSchema = z.strictObject({
  changes: changesSchema(false),
  timestamp: version,
}) satisfies z.ZodType<ISyncPullResponseDto>;

export const syncPushRequestSchema = z.strictObject({
  changes: changesSchema(true).partial(),
  lastPulledAt: version,
}) satisfies z.ZodType<ISyncPushRequestDto>;
