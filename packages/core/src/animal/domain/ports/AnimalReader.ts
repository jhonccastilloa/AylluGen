import type { AnimalStatus } from "../constants/AnimalConstants";

// Current animal data needed by collaborating modules, without write access.
export interface IAnimalSummary {
  readonly id: string;
  readonly userId: string;
  readonly code: string;
  readonly crotal: string | null;
  readonly status: AnimalStatus;
  readonly birthDate: string | null;
  readonly exitDate: string | null;
}

export interface IAnimalReader {
  findById(userId: string, id: string): Promise<IAnimalSummary | null>;
}
