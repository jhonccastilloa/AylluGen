import type { ISpecieRepository } from "../../domain/ports/SpecieRepository";

export interface ISpecieTransaction {
  readonly species: ISpecieRepository;
}

export interface ISpecieUnitOfWork {
  withOwnerTransaction<T>(
    userId: string,
    operation: (stores: ISpecieTransaction) => Promise<T>,
  ): Promise<T>;
}
