import type { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import type { IAnimalRepository } from "../../../animal/domain/ports/AnimalRepository";
import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingRepository } from "../../domain/ports/BreedingRepository";
import {
  requireActiveFemale,
  validateParents,
} from "../../domain/services/BreedingRules";
import type { IBreedingTransaction } from "../ports/BreedingUnitOfWork";

export class BreedingValidator {
  static async requireCycle(
    repo: IBreedingRepository,
    userId: string,
    id: string,
  ): Promise<BreedingEntity> {
    const cycle = await repo.findById(userId, id);
    if (!cycle || cycle.userId !== userId || cycle.id !== id)
      throw new BreedingError(
        "BREEDING_NOT_FOUND",
        "Ciclo reproductivo no encontrado.",
      );
    return cycle;
  }
  static async requireAnimal(
    repo: IAnimalRepository,
    userId: string,
    id: string,
  ): Promise<AnimalEntity> {
    const animal = await repo.findById(userId, id);
    if (!animal || animal.userId !== userId || animal.id !== id)
      throw new BreedingError(
        "BREEDING_ANIMAL_NOT_FOUND",
        "Animal no encontrado.",
      );
    return animal;
  }
  static async validateParents(
    { animal }: IBreedingTransaction,
    cycle: BreedingEntity,
  ): Promise<AnimalEntity> {
    const female = await this.requireAnimal(
      animal.animals,
      cycle.userId,
      cycle.femaleId,
    );
    const male =
      cycle.maleId === null
        ? null
        : await this.requireAnimal(animal.animals, cycle.userId, cycle.maleId);
    validateParents(cycle, female, male);
    return female;
  }
  static async validateCreation(
    stores: IBreedingTransaction,
    cycle: BreedingEntity,
  ): Promise<void> {
    const female = await this.validateParents(stores, cycle);
    if (!cycle.isOpen) return;
    requireActiveFemale(female);
    if (await stores.breeding.hasOpenCycle(cycle.userId, cycle.femaleId))
      throw new BreedingError(
        "BREEDING_OPEN_CYCLE",
        "La hembra ya tiene un ciclo abierto.",
      );
  }
}
