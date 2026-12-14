import type { IHealthHistoryReader } from "../../../health/domain/ports/HealthHistoryReader";
import type { ISpecieReader } from "../../../species/domain/ports/SpecieReader";
import type { IAnimalRepository } from "../../domain/ports/AnimalRepository";

export interface IAnimalTransaction {
  readonly animals: IAnimalRepository;
  readonly species: ISpecieReader;
  readonly health: IHealthHistoryReader;
}

export interface IAnimalUnitOfWork {
  // Acquire the same owner lock as Health before any reads. All three ports
  // share this transaction only; a rejected callback rolls back the operation.
  withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IAnimalTransaction) => Promise<T>,
  ): Promise<T>;
}
