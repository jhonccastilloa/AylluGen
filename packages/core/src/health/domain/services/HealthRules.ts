import type { HealthEntity } from "../entities/HealthEntity";
import { HealthError } from "../errors/HealthError";
import type { IAnimalSummary } from "../../../animal/domain/ports/AnimalReader";

export function validateHealthAnimalDates(
  record: HealthEntity,
  animal: IAnimalSummary,
): void {
  if (
    (animal.birthDate !== null &&
      ((record.scheduledDate !== null &&
        record.scheduledDate < animal.birthDate) ||
        (record.performedDate !== null &&
          record.performedDate < animal.birthDate))) ||
    (animal.exitDate !== null &&
      record.performedDate !== null &&
      record.performedDate > animal.exitDate)
  ) {
    throw new HealthError(
      "HEALTH_INVALID_DATES",
      "Las fechas de la intervención contradicen el nacimiento o la salida del animal.",
    );
  }
}

export function isHealthScheduling(
  record: HealthEntity,
  previousDate: string | null = null,
): boolean {
  return record.status === "SCHEDULED" && record.scheduledDate !== previousDate;
}

export function requireActiveHealthAnimal(animal: IAnimalSummary): void {
  if (animal.status !== "ACTIVE") {
    throw new HealthError(
      "HEALTH_ANIMAL_INACTIVE",
      "Solo se pueden programar o reprogramar intervenciones para animales activos.",
    );
  }
}

export function requireScheduledHealth(
  record: Pick<HealthEntity, "status">,
): void {
  if (record.status !== "SCHEDULED") {
    throw new HealthError(
      "HEALTH_INVALID_STATE",
      "La intervención ya no está programada.",
    );
  }
}
