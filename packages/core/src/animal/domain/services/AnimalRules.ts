import type { AnimalSex } from "../constants/AnimalConstants";
import type { AnimalEntity } from "../entities/AnimalEntity";
import { AnimalError } from "../errors/AnimalError";

export function requiresReferenceCheck(
  previous: AnimalEntity,
  next: AnimalEntity,
): boolean {
  return previous.sex !== next.sex || previous.speciesId !== next.speciesId;
}

export function validateAnimalParent(
  child: AnimalEntity,
  parent: AnimalEntity,
  sex: AnimalSex,
): void {
  if (
    parent.id === child.id ||
    parent.userId !== child.userId ||
    parent.speciesId !== child.speciesId ||
    parent.sex !== sex
  ) {
    throw new AnimalError(
      "ANIMAL_INVALID_PARENT",
      "El progenitor debe pertenecer al usuario y tener especie y sexo compatibles.",
    );
  }
  if (
    parent.birthDate !== null &&
    child.birthDate !== null &&
    parent.birthDate >= child.birthDate
  ) {
    throw new AnimalError(
      "ANIMAL_INVALID_DATES",
      "Los padres deben haber nacido antes que la cría.",
    );
  }
}
