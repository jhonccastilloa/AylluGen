import type { AnimalSex } from "../constants/AnimalConstants";

export interface IPedigreeAnimal {
  readonly id: string;
  readonly userId: string;
  readonly sex: AnimalSex;
  readonly speciesId: string;
  readonly fatherId: string | null;
  readonly motherId: string | null;
}

export interface IPedigreeReader {
  // Include the roots and their known ancestors up to the requested depth in one snapshot.
  loadPedigree(
    userId: string,
    roots: readonly string[],
    generations: number,
  ): Promise<readonly IPedigreeAnimal[]>;
}
