import { z } from "zod";

// Only the inactive Watermelon contract consumes these legacy fields via .shape.
export const breedingCreateSchema = z.object({
  projectedCOI: z.number().min(0).max(1),
  riskLevel: z.enum(["GREEN", "YELLOW", "RED"]),
});
