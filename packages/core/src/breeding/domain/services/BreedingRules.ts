import type { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import { isCalendarDate } from "../../../shared/dates/isCalendarDate";
import { MAX_BIRTH_COUNT } from "../constants/BreedingConstants";
import type {
  BreedingEntity,
  IBreedingProps,
} from "../entities/BreedingEntity";
import { BreedingError } from "../errors/BreedingError";
import type { ILinkedBirth } from "../ports/BreedingHistoryReader";
import { validateEventDate } from "./BreedingFields";

export function validateCycleState(c: IBreedingProps): void {
  const confirmed = c.confirmationDate !== null;
  const closed = c.status !== "MATED" && c.status !== "PREGNANT";
  if (
    (c.status === "PREGNANT" && !confirmed) ||
    ((c.status === "MATED" || c.status === "NOT_PREGNANT") && confirmed) ||
    (!confirmed &&
      (c.confirmationNotes !== null || c.expectedDeliveryDate !== null)) ||
    (!confirmed && c.status !== "DELIVERED" && !c.matings.length) ||
    closed !== (c.outcomeDate !== null) ||
    (!closed && c.outcomeNotes !== null)
  ) {
    throw new BreedingError(
      "BREEDING_INVALID_STATE",
      "Los eventos no corresponden al estado del ciclo.",
    );
  }
  if (
    c.matings.some((m) => m.breedingId !== c.id) ||
    c.offspring.some(
      (o) =>
        o.breedingId !== c.id ||
        o.animalId === c.maleId ||
        o.animalId === c.femaleId,
    ) ||
    new Set(c.matings.map((m) => m.id)).size !== c.matings.length ||
    new Set(c.offspring.map((o) => o.id)).size !== c.offspring.length ||
    new Set(c.offspring.map((o) => o.animalId)).size !== c.offspring.length
  ) {
    throw new BreedingError(
      "BREEDING_INVALID",
      "El ciclo contiene referencias inválidas o duplicadas.",
    );
  }
  if (c.status !== "DELIVERED") {
    if (c.liveBirths !== null || c.stillbirths !== null || c.offspring.length)
      throw new BreedingError(
        "BREEDING_INVALID_STATE",
        "Solo un parto admite crías.",
      );
    return;
  }
  if (
    c.liveBirths === null ||
    c.stillbirths === null ||
    [c.liveBirths, c.stillbirths].some(
      (n) => !Number.isInteger(n) || n < 0 || n > MAX_BIRTH_COUNT,
    ) ||
    c.liveBirths + c.stillbirths === 0
  ) {
    throw new BreedingError(
      "BREEDING_INVALID_BIRTHS",
      "Se requieren cantidades enteras no negativas y al menos un nacimiento.",
    );
  }
  if (c.offspring.length > c.liveBirths)
    throw new BreedingError(
      "BREEDING_CAPACITY_EXCEEDED",
      "Las crías vinculadas superan los nacimientos vivos.",
    );
}

export function validateCycleDates(c: IBreedingProps, today: string): void {
  const { confirmationDate, expectedDeliveryDate, outcomeDate } = c;
  if (confirmationDate !== null) validateEventDate(confirmationDate, today);
  if (outcomeDate !== null) validateEventDate(outcomeDate, today);
  if (
    expectedDeliveryDate !== null &&
    (!isCalendarDate(expectedDeliveryDate) ||
      confirmationDate === null ||
      expectedDeliveryDate <= confirmationDate)
  ) {
    throw new BreedingError(
      "BREEDING_INVALID_DATES",
      "La fecha estimada debe ser posterior a la confirmación.",
    );
  }
  if (confirmationDate && outcomeDate && outcomeDate < confirmationDate)
    throw new BreedingError(
      "BREEDING_INVALID_DATES",
      "El resultado no puede preceder a la confirmación.",
    );
  for (const { id, matingDate } of c.matings) {
    validateEventDate(matingDate, today);
    if (
      (confirmationDate && matingDate > confirmationDate) ||
      (outcomeDate && matingDate > outcomeDate) ||
      (c.status === "DELIVERED" && matingDate === outcomeDate)
    )
      throw new BreedingError(
        "BREEDING_INVALID_DATES",
        "La fecha de empadre contradice la confirmación o el resultado.",
        id,
      );
  }
}

export function requireActiveFemale(female: AnimalEntity): void {
  if (female.status !== "ACTIVE")
    throw new BreedingError(
      "BREEDING_FEMALE_INACTIVE",
      "Solo se puede iniciar un ciclo abierto con una hembra activa.",
    );
}

export function requireAcceptsMating(cycle: BreedingEntity): void {
  if (cycle.status !== "MATED")
    throw new BreedingError(
      "BREEDING_INVALID_STATE",
      "El ciclo ya no admite nuevos empadres.",
    );
}

// Several events may have occurred since the previous state. Corrections do
// not erase a confirmation, add one after closure or reopen a closed cycle.
export function validateCycleProgress(
  previous: BreedingEntity,
  next: BreedingEntity,
): void {
  if (
    (!previous.isOpen &&
      (previous.status !== next.status ||
        previous.expectedDeliveryDate !== next.expectedDeliveryDate)) ||
    (previous.status !== "MATED" &&
      (previous.confirmationDate === null) !== (next.confirmationDate === null))
  )
    throw new BreedingError(
      "BREEDING_INVALID_STATE",
      "La corrección contradice las etapas ya registradas del ciclo.",
    );
}

export function validateLinkedDeliveryCorrection(
  cycle: BreedingEntity,
  maleId: string | null | undefined,
  outcomeDate: string | undefined,
): void {
  if (maleId !== undefined && cycle.maleId !== null && cycle.maleId !== maleId)
    throw new BreedingError(
      "BREEDING_OFFSPRING_CONFLICT",
      "El macho registrado es el padre de las crías vinculadas.",
    );
  if (outcomeDate !== undefined && cycle.outcomeDate !== outcomeDate)
    throw new BreedingError(
      "BREEDING_LINKED_OFFSPRING",
      "Desvincula las crías antes de corregir la fecha del parto.",
    );
}

export function validateParents(
  c: BreedingEntity,
  female: AnimalEntity,
  male: AnimalEntity | null,
): void {
  if (
    female.sex !== "FEMALE" ||
    (male && (male.sex !== "MALE" || male.speciesId !== female.speciesId))
  )
    throw new BreedingError(
      "BREEDING_INVALID_ANIMALS",
      "Los reproductores deben tener sexo compatible y pertenecer a la misma especie.",
    );
  const end = c.outcomeDate ?? c.confirmationDate;
  const outsideFemaleDates = c.matings.find(
    (m) =>
      (female.birthDate && m.matingDate < female.birthDate) ||
      (female.exitDate && m.matingDate > female.exitDate),
  );
  if (
    outsideFemaleDates ||
    (!c.matings.length && female.birthDate && c.startDate < female.birthDate) ||
    (female.exitDate && end && end > female.exitDate)
  )
    throw new BreedingError(
      "BREEDING_INVALID_DATES",
      "El ciclo contradice las fechas de la hembra.",
      outsideFemaleDates?.id,
    );
  if (
    c.status === "DELIVERED" &&
    [female.birthDate, male?.birthDate].some(
      (date) => date && date >= c.outcomeDate!,
    )
  )
    throw new BreedingError(
      "BREEDING_INVALID_DATES",
      "Los progenitores deben haber nacido antes del parto.",
    );
  if (
    male?.birthDate &&
    c.confirmationDate &&
    c.confirmationDate < male.birthDate
  )
    throw new BreedingError(
      "BREEDING_INVALID_DATES",
      "La confirmación de gestación no puede preceder al nacimiento del macho.",
    );
  const outsideMaleDates =
    male &&
    c.matings.find(
      (m) =>
        (male.birthDate && m.matingDate < male.birthDate) ||
        (m.method === "NATURAL" &&
          male.exitDate &&
          m.matingDate > male.exitDate),
    );
  if (outsideMaleDates)
    throw new BreedingError(
      "BREEDING_INVALID_DATES",
      "El empadre contradice las fechas del macho.",
      outsideMaleDates.id,
    );
}

export function requireNoLinkedOffspring(count: number): void {
  if (count > 0)
    throw new BreedingError(
      "BREEDING_LINKED_OFFSPRING",
      "Desvincula las crías antes de eliminar el ciclo.",
    );
}

export interface IBirthData extends ILinkedBirth {
  speciesId: string;
}

// Linking may fill missing data, but a synchronized final record must already match.
export function compareOffspringBirth(kid: AnimalEntity, birth: IBirthData) {
  if (kid.speciesId !== birth.speciesId) return "conflict";
  let incomplete = false;
  for (const field of ["birthDate", "motherId", "fatherId"] as const) {
    if (kid[field] === birth[field]) continue;
    if (kid[field] !== null) return "conflict";
    incomplete = true;
  }
  return incomplete ? "incomplete" : "match";
}

export function requireDeliverySlot(c: BreedingEntity): void {
  if (c.status !== "DELIVERED")
    throw new BreedingError(
      "BREEDING_INVALID_STATE",
      "Debe registrar el parto antes de vincular crías.",
    );
  if (c.liveBirths === null || c.offspring.length >= c.liveBirths)
    throw new BreedingError(
      "BREEDING_CAPACITY_EXCEEDED",
      "No quedan nacimientos vivos por vincular.",
    );
}
