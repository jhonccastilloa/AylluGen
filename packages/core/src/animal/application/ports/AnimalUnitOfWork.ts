import type { IBreedingHistoryReader } from "../../../breeding/domain/ports/BreedingHistoryReader";
import type { IHealthHistoryReader } from "../../../health/domain/ports/HealthHistoryReader";
import type { ISpecieReader } from "../../../species/domain/ports/SpecieReader";
import type { IAnimalRepository } from "../../domain/ports/AnimalRepository";

export interface IAnimalTransaction {
  readonly animals: IAnimalRepository;
  readonly species: ISpecieReader;
  readonly health: IHealthHistoryReader;
  readonly breeding: IBreedingHistoryReader;
}

export interface IAnimalUnitOfWork {
  // Acquire the same owner lock as Species, Health and Breeding before any reads. All ports
  // share this transaction only; a rejected callback rolls back the operation.
  withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IAnimalTransaction) => Promise<T>,
  ): Promise<T>;
}
