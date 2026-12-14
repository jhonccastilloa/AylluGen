import type { HealthEntity } from "../../domain/entities/HealthEntity";
import { HealthError } from "../../domain/errors/HealthError";
import type { IHealthRepository } from "../../domain/ports/HealthRepository";
import type {
  IAnimalReader,
  IAnimalSummary,
} from "../../../animal/domain/ports/AnimalReader";
import {
  requireActiveHealthAnimal,
  validateHealthAnimalDates,
} from "../../domain/services/HealthRules";

export class HealthValidator {
  static async requireHealth(
    healthRepository: IHealthRepository,
    userId: string,
    id: string,
  ): Promise<HealthEntity> {
    const record = await healthRepository.findById(userId, id);
    if (!record || record.userId !== userId) {
      throw new HealthError("HEALTH_NOT_FOUND", "Intervención no encontrada.");
    }
    return record;
  }

  static async requireAnimal(
    animalReader: IAnimalReader,
    userId: string,
    id: string,
  ): Promise<IAnimalSummary> {
    const animal = await animalReader.findById(userId, id);
    if (!animal || animal.userId !== userId) {
      throw new HealthError("HEALTH_ANIMAL_NOT_FOUND", "Animal no encontrado.");
    }
    return animal;
  }

  static async validateCreation(
    animalReader: IAnimalReader,
    record: HealthEntity,
  ): Promise<IAnimalSummary> {
    const animal = await HealthValidator.validateCommonRules(
      animalReader,
      record,
    );
    if (record.status === "SCHEDULED") requireActiveHealthAnimal(animal);
    return animal;
  }

  static async validateUpdate(
    animalReader: IAnimalReader,
    previous: HealthEntity,
    next: HealthEntity,
  ): Promise<IAnimalSummary> {
    const animal = await HealthValidator.validateCommonRules(
      animalReader,
      next,
    );
    if (
      next.status === "SCHEDULED" &&
      next.scheduledDate !== previous.scheduledDate
    ) {
      requireActiveHealthAnimal(animal);
    }
    return animal;
  }

  private static async validateCommonRules(
    animalReader: IAnimalReader,
    record: HealthEntity,
  ): Promise<IAnimalSummary> {
    const animal = await HealthValidator.requireAnimal(
      animalReader,
      record.userId,
      record.animalId,
    );
    validateHealthAnimalDates(record, animal);
    return animal;
  }
}
