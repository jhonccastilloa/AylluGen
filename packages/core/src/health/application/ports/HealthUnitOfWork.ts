import type { IAnimalReader } from "../../../animal/domain/ports/AnimalReader";
import type { IHealthRepository } from "../../domain/ports/HealthRepository";

export interface IHealthTransaction {
  readonly animals: IAnimalReader;
  readonly health: IHealthRepository;
}

export interface IHealthUnitOfWork {
  // Lock the owner BEFORE reads, sharing Animal's write mutex. Both adapters
  // belong to this transaction only. Resolve to commit; reject to roll back.
  withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IHealthTransaction) => Promise<T>,
  ): Promise<T>;
}
