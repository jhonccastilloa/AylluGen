import { z } from "@presentation/http/zod";

export const userResponseSchema = z.strictObject({
  id: z.uuid(),
  dni: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
