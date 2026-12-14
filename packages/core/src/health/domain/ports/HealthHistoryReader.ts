export interface IHealthHistoryReader {
  hasDateConflict(
    userId: string,
    animalId: string,
    birthDate: string | null,
    exitDate: string | null,
  ): Promise<boolean>;
}
