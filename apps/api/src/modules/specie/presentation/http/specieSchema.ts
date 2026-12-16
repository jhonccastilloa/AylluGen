import { z } from "@presentation/http/zod";

export const createSpecieSchema = z.object({
  name: z
    .string()
    .describe(
      "De 2 a 80 caracteres tras recortar los extremos. Único por cuenta sin distinguir mayúsculas. Conserva la escritura original.",
    ),
  description: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Hasta 200 caracteres tras recortar los extremos. null o texto en blanco limpia la descripción.",
    ),
});

export const updateSpecieSchema = createSpecieSchema
  .partial()
  .refine(
    (input) => input.name !== undefined || input.description !== undefined,
    { message: "Debes enviar al menos un campo para actualizar la especie." },
  )
  .meta({ minProperties: 1 });

export const specieIdSchema = z.uuid();

export const specieResponseSchema = z.strictObject({
  id: specieIdSchema,
  name: z.string(),
  description: z.string().nullable(),
});
