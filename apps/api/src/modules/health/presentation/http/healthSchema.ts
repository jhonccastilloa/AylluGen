import { z } from "@presentation/http/zod";
import { ANIMAL_STATUSES } from "@ayllugen/core/animal/domain/constants/AnimalConstants";
import {
  HEALTH_CANCELLATION_REASON_MAX_LENGTH,
  HEALTH_NOTES_MAX_LENGTH,
  HEALTH_STATUSES,
  HEALTH_TITLE_MAX_LENGTH,
  HEALTH_TYPES,
} from "@ayllugen/core/health/domain/constants/HealthConstants";
import { paginationSchema } from "../../../../presentation/http/paginationSchema";

const typeSchema = z.enum(HEALTH_TYPES);
const statusSchema = z.enum(HEALTH_STATUSES);
const dateSchema = z.iso.date().refine((date) => date >= "0001-01-01", {
  message: "El año debe ser mayor que cero.",
});
const titleSchema = z.string().trim().min(1).max(HEALTH_TITLE_MAX_LENGTH);
const notesSchema = z
  .string()
  .trim()
  .min(1)
  .max(HEALTH_NOTES_MAX_LENGTH)
  .nullable();
const cancellationReasonSchema = z
  .string()
  .trim()
  .min(1)
  .max(HEALTH_CANCELLATION_REASON_MAX_LENGTH)
  .nullable();

export const healthIdSchema = z.uuid();

const createFields = {
  animalId: z.uuid(),
  type: typeSchema,
  title: titleSchema,
  notes: notesSchema.optional(),
};
export const createHealthSchema = z.discriminatedUnion("status", [
  z.object({
    ...createFields,
    status: z.literal("SCHEDULED"),
    scheduledDate: dateSchema,
    performedDate: z.null().optional(),
  }),
  z.object({
    ...createFields,
    status: z.literal("COMPLETED"),
    scheduledDate: dateSchema.nullable().optional(),
    performedDate: dateSchema,
  }),
]);

export const updateHealthSchema = z
  .object({
    type: typeSchema.optional(),
    title: titleSchema.optional(),
    notes: notesSchema.optional(),
    scheduledDate: dateSchema.nullable().optional(),
    performedDate: dateSchema.optional(),
    cancellationReason: cancellationReasonSchema.optional(),
  })
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    { message: "Debe enviar al menos un campo para actualizar." },
  );

export const completeHealthSchema = z.strictObject({
  performedDate: dateSchema,
});
export const cancelHealthSchema = z.strictObject({
  cancellationReason: cancellationReasonSchema.optional(),
});

const healthFilters = paginationSchema.extend({
  animalId: z.uuid().optional(),
  type: typeSchema.optional(),
  scheduledFrom: dateSchema.optional(),
  scheduledTo: dateSchema.optional(),
});
export const healthUpcomingQuerySchema = healthFilters;
export const healthQuerySchema = healthFilters.extend({
  status: z.enum([...HEALTH_STATUSES, "ALL"]).default("ALL"),
  performedFrom: dateSchema.optional(),
  performedTo: dateSchema.optional(),
});

export const healthResponseSchema = z.strictObject({
  id: z.uuid(),
  animalId: z.uuid(),
  animal: z.strictObject({
    id: z.uuid(),
    code: z.string(),
    crotal: z.string().nullable(),
    status: z.enum(ANIMAL_STATUSES),
  }),
  type: typeSchema,
  title: titleSchema,
  status: statusSchema,
  scheduledDate: dateSchema.nullable(),
  performedDate: dateSchema.nullable(),
  notes: notesSchema,
  cancellationReason: cancellationReasonSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const healthPageResponseSchema = z.strictObject({
  records: z.array(healthResponseSchema),
  total: z.number().int().min(0),
});
