import { z } from "@presentation/http/zod";
import {
  BREEDING_STATUSES,
  BREEDING_NOTES_MAX_LENGTH,
  MATING_METHODS,
  MAX_BIRTH_COUNT,
  BREEDING_RISK_LEVELS,
  PEDIGREE_MAX_GENERATIONS,
  PEDIGREE_RELATIONSHIPS,
} from "@ayllugen/core/breeding/domain/constants/BreedingConstants";
import { paginationSchema } from "../../../../presentation/http/paginationSchema";
import {
  animalResponseSchema,
  createAnimalSchema,
} from "../../../animal/presentation/http/animalSchema";

const id = z.uuid();
const date = z.iso.date().refine((value) => value >= "0001-01-01", {
  message: "El año debe ser mayor que cero.",
});
const notes = z
  .string()
  .trim()
  .min(1)
  .max(BREEDING_NOTES_MAX_LENGTH)
  .nullable();
const births = z.number().int().min(0).max(MAX_BIRTH_COUNT);
const method = z.enum(MATING_METHODS).nullable();
const timestamps = { createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const breedingParamsSchema = z.object({ breedingId: id });
export const matingParamsSchema = breedingParamsSchema.extend({ matingId: id });
export const offspringParamsSchema = breedingParamsSchema.extend({
  linkId: id,
});
export const inbreedingParamsSchema = z.object({ animalId: id });

const parents = { femaleId: id, maleId: id.nullable().optional() };
const mating = {
  matingDate: date,
  method: method.optional(),
  notes: notes.optional(),
};
const pregnancy = {
  confirmationDate: date,
  expectedDeliveryDate: date.nullable().optional(),
  notes: notes.optional(),
};
const delivery = {
  deliveryDate: date,
  liveBirths: births,
  stillbirths: births.optional(),
  notes: notes.optional(),
};

export const createBreedingSchema = z.discriminatedUnion("status", [
  z.object({ ...parents, status: z.literal("MATED"), ...mating }),
  z.object({ ...parents, status: z.literal("PREGNANT"), ...pregnancy }),
  z.object({ ...parents, status: z.literal("DELIVERED"), ...delivery }),
]);

const hasChanges = (input: object) =>
  Object.values(input).some((value) => value !== undefined);
const emptyMessage = { message: "Debe enviar al menos un campo editable." };
export const updateBreedingSchema = z
  .object({
    maleId: id.nullable(),
    confirmationDate: date,
    confirmationNotes: notes,
    expectedDeliveryDate: date.nullable(),
    outcomeDate: date,
    outcomeNotes: notes,
    liveBirths: births,
    stillbirths: births,
  })
  .partial()
  .refine(hasChanges, emptyMessage)
  .meta({ minProperties: 1 });

export const addMatingSchema = z.object(mating);
export const updateMatingSchema = addMatingSchema
  .partial()
  .refine(hasChanges, emptyMessage)
  .meta({ minProperties: 1 });
export const confirmPregnancySchema = z.strictObject(pregnancy);
export const outcomeSchema = z.strictObject({
  outcomeDate: date,
  notes: notes.optional(),
});
export const recordDeliverySchema = z.strictObject(delivery);
export const createOffspringSchema = createAnimalSchema.pick({
  code: true,
  sex: true,
  crotal: true,
});
export const linkOffspringSchema = z.strictObject({ animalId: id });
export const evaluateCrossSchema = z.strictObject({ maleId: id, femaleId: id });

export const breedingQuerySchema = paginationSchema.extend({
  animalId: id.optional(),
  femaleId: id.optional(),
  maleId: id.optional(),
  speciesId: id.optional(),
  status: z.enum([...BREEDING_STATUSES, "ALL"]).default("ALL"),
  startFrom: date.optional(),
  startTo: date.optional(),
});
export const upcomingDeliveriesQuerySchema = paginationSchema.extend({
  speciesId: id.optional(),
  expectedFrom: date.optional(),
  expectedTo: date.optional(),
});

export const breedingResponseSchema = z.strictObject({
  id,
  femaleId: id,
  maleId: id.nullable(),
  status: z.enum(BREEDING_STATUSES),
  isOpen: z.boolean(),
  startDate: date,
  confirmationDate: date.nullable(),
  confirmationNotes: notes,
  expectedDeliveryDate: date.nullable(),
  outcomeDate: date
    .nullable()
    .describe("Fecha del resultado; en DELIVERED es la fecha del parto."),
  outcomeNotes: notes,
  liveBirths: births.nullable(),
  stillbirths: births.nullable(),
  totalBirths: z.number().int().min(0).nullable(),
  matings: z.array(
    z.strictObject({ id, matingDate: date, method, notes, ...timestamps }),
  ),
  offspring: z.array(
    z.strictObject({
      id: id.describe("UUID del vínculo para desvincular la cría"),
      animalId: id,
      ...timestamps,
    }),
  ),
  ...timestamps,
});
export const breedingPageResponseSchema = z.strictObject({
  cycles: z.array(breedingResponseSchema),
  total: z.number().int().min(0),
});
export const offspringResponseSchema = z.strictObject({
  cycle: breedingResponseSchema,
  animal: animalResponseSchema,
});
export const assessmentResponseSchema = z.strictObject({
  coi: z
    .number()
    .min(0)
    .max(1)
    .nullable()
    .describe("Fracción de 0 a 1; null indica datos insuficientes."),
  riskLevel: z.enum(BREEDING_RISK_LEVELS),
  relationship: z.enum(PEDIGREE_RELATIONSHIPS),
  commonAncestorIds: z.array(id),
  generationsAnalyzed: z.number().int().min(0).max(PEDIGREE_MAX_GENERATIONS),
  incomplete: z
    .boolean()
    .describe("Faltan antecedentes en alguna rama analizada."),
});
