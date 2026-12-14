import { z } from "zod";

// Legacy contract: Sync still reads shape.type. Retire this schema when that
// consumer migrates; the active HTTP flow uses presentation/http/healthSchema.
export const healthRecordCreateSchema = z.object({
  animalId: z.uuid(),
  type: z.enum([
    "VACCINATION",
    "DEWORMING",
    "SHEARING",
    "CHECKUP",
    "TREATMENT",
  ]),
  date: z.iso.datetime(),
  notes: z.string().optional(),
  nextDueDate: z.iso.datetime().optional(),
  completed: z.boolean().optional().default(true),
});
