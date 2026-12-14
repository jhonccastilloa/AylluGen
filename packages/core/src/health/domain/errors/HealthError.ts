import { DomainError } from "../../../shared/errors/DomainError";
import type { DomainErrorKind } from "../../../shared/errors/DomainError";

export type HealthErrorCode =
  | "HEALTH_INVALID"
  | "HEALTH_INVALID_DATES"
  | "HEALTH_NOT_FOUND"
  | "HEALTH_ANIMAL_NOT_FOUND"
  | "HEALTH_INVALID_STATE"
  | "HEALTH_ANIMAL_INACTIVE";

const kindByCode = {
  HEALTH_INVALID: "validation",
  HEALTH_INVALID_DATES: "validation",
  HEALTH_NOT_FOUND: "not_found",
  HEALTH_ANIMAL_NOT_FOUND: "not_found",
  HEALTH_INVALID_STATE: "conflict",
  HEALTH_ANIMAL_INACTIVE: "conflict",
} satisfies Record<HealthErrorCode, DomainErrorKind>;

export class HealthError extends DomainError {
  constructor(
    public readonly code: HealthErrorCode,
    message: string,
  ) {
    super(code, kindByCode[code], message);
  }
}
