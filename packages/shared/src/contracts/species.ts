import { z } from "zod";

// Persisted/wire values are checked without transforming them during push or pull.
const speciesNameSchema = z
  .string()
  .refine(
    (value) => value.trim().length >= 2 && value.length <= 80,
    "El nombre debe tener entre 2 y 80 caracteres.",
  );
const speciesDescriptionSchema = z
  .string()
  .nullable()
  .refine(
    (value) => value === null || value.length <= 200,
    "La descripción no puede exceder 200 caracteres.",
  );
export const speciesFieldsSchema = z.object({
  name: speciesNameSchema,
  description: speciesDescriptionSchema,
});
