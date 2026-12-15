export interface ILinkedBirth {
  readonly motherId: string;
  readonly fatherId: string | null;
  readonly birthDate: string;
}

// Inverse checks for Animal corrections. Reads use the current owner transaction.
export interface IBreedingHistoryReader {
  findBirth(userId: string, animalId: string): Promise<ILinkedBirth | null>;
  hasDateConflict(
    userId: string,
    animalId: string,
    birthDate: string | null,
    exitDate: string | null,
  ): Promise<boolean>;
}
