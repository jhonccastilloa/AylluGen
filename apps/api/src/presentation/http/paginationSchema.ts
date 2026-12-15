import { z } from "./zod";
import {
  DEFAULT_LIMIT,
  DEFAULT_OFFSET,
  MAX_LIMIT,
  MAX_OFFSET,
  MIN_LIMIT,
  MIN_OFFSET,
} from "@ayllugen/core/shared/pagination/Pagination";

// Only convert decimal digits. Leave empty strings, repeated values and
// other input shapes for Zod to reject instead of coercing them to numbers.
function queryInteger(value: unknown): unknown {
  return typeof value === "string" && /^\d+$/.test(value)
    ? Number(value)
    : value;
}

export const paginationSchema = z.strictObject({
  limit: z.preprocess(
    queryInteger,
    z.number().int().min(MIN_LIMIT).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  ),
  offset: z.preprocess(
    queryInteger,
    z.number().int().min(MIN_OFFSET).max(MAX_OFFSET).default(DEFAULT_OFFSET),
  ),
});
