export interface ISpecieReader {
  exists(userId: string, speciesId: string): Promise<boolean>;
}
