import { z } from "@presentation/http/zod";
import {
  ANIMAL_IDENTIFIER_MAX_LENGTH,
  ANIMAL_SEXES,
  ANIMAL_STATUSES,
} from "@ayllugen/core/animal/domain/constants/AnimalConstants";
import { paginationSchema } from "../../../../presentation/http/paginationSchema";

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(ANIMAL_IDENTIFIER_MAX_LENGTH);
const sexSchema = z.enum(ANIMAL_SEXES);
const statusSchema = z.enum(ANIMAL_STATUSES);
const dateSchema = z.iso.date().nullable();

export const animalIdSchema = z.uuid();
export const createAnimalSchema = z.object({
  code: identifierSchema,
  crotal: identifierSchema.nullable().optional(),
  speciesId: z.uuid(),
  sex: sexSchema,
  birthDate: dateSchema.optional(),
  fatherId: z.uuid().nullable().optional(),
  motherId: z.uuid().nullable().optional(),
  status: statusSchema.optional(),
  exitDate: dateSchema.optional(),
});
export const updateAnimalSchema = createAnimalSchema
  .partial()
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    { message: "Debe enviar al menos un campo para actualizar." },
  );
export const animalQuerySchema = paginationSchema.extend({
  speciesId: z.uuid().optional(),
  sex: sexSchema.optional(),
  status: z.enum([...ANIMAL_STATUSES, "ALL"]).default("ACTIVE"),
  search: z.string().trim().max(ANIMAL_IDENTIFIER_MAX_LENGTH).optional(),
});

export const animalResponseSchema = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  crotal: z.string().nullable(),
  speciesId: z.uuid(),
  sex: sexSchema,
  birthDate: dateSchema,
  fatherId: z.uuid().nullable(),
  motherId: z.uuid().nullable(),
  isFounder: z.boolean(),
  status: statusSchema,
  exitDate: dateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const animalDetailResponseSchema = animalResponseSchema.extend({
  father: animalResponseSchema.nullable(),
  mother: animalResponseSchema.nullable(),
});
export const animalPageResponseSchema = z.strictObject({
  animals: z.array(animalResponseSchema),
  total: z.number().int().min(0),
});
