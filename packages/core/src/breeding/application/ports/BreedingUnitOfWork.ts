import type { IAnimalTransaction } from "../../../animal/application/ports/AnimalUnitOfWork";
import type { IBreedingRepository } from "../../domain/ports/BreedingRepository";

export interface IBreedingTransaction {
  readonly breeding: IBreedingRepository;
  readonly animal: IAnimalTransaction;
}

export interface IBreedingUnitOfWork {
  // Lock the owner before reads. Animal and Breeding share one transaction;
  // a failed link must also roll back any changes made to the animal.
  withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IBreedingTransaction) => Promise<T>,
  ): Promise<T>;
}
