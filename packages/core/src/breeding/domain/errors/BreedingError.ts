import { DomainError } from "../../../shared/errors/DomainError";
import type { DomainErrorKind } from "../../../shared/errors/DomainError";

const kindByCode = {
  BREEDING_INVALID: "validation",
  BREEDING_INVALID_DATES: "validation",
  BREEDING_INVALID_ANIMALS: "validation",
  BREEDING_INVALID_BIRTHS: "validation",
  BREEDING_NOT_FOUND: "not_found",
  BREEDING_ANIMAL_NOT_FOUND: "not_found",
  BREEDING_MATING_NOT_FOUND: "not_found",
  BREEDING_OFFSPRING_NOT_FOUND: "not_found",
  BREEDING_INVALID_STATE: "conflict",
  BREEDING_OPEN_CYCLE: "conflict",
  BREEDING_FEMALE_INACTIVE: "conflict",
  BREEDING_LINKED_OFFSPRING: "conflict",
  BREEDING_OFFSPRING_CONFLICT: "conflict",
  BREEDING_CAPACITY_EXCEEDED: "conflict",
} satisfies Record<string, DomainErrorKind>;

export type BreedingErrorCode = keyof typeof kindByCode;

export class BreedingError extends DomainError {
  constructor(
    public readonly code: BreedingErrorCode,
    message: string,
    public readonly matingId?: string,
  ) {
    super(code, kindByCode[code], message);
  }
}
