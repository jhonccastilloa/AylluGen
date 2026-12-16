import type { IAnimalTransaction } from "../../../animal/application/ports/AnimalUnitOfWork";
import type { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import type { BreedingEntity } from "../../../breeding/domain/entities/BreedingEntity";

export interface ISyncHistory {
  animalIds: string[];
  replacedHealthIds: string[];
  deletedHealthIds: string[];
  replacedCycleIds: string[];
  retainedBreedingAnimals: ReadonlySet<string>;
}

export interface ISpeciesKey {
  id: string;
  key: string;
  proposed: boolean;
}

// Scoped to the locked owner. Include current parents and ancestors, direct
// children, identifier holders and animals still using a removed species.
export interface ISyncLivestock {
  // Include competitors for a female's open cycle or an animal's birth link.
  readCycles(
    ids: string[],
    femaleIds: string[],
    offspringIds: string[],
  ): Promise<BreedingEntity[]>;
  speciesKeys(
    proposed: readonly { id: string; name: string }[],
  ): Promise<ISpeciesKey[]>;
  readAnimals(
    ids: string[],
    proposed: readonly AnimalEntity[],
    removedSpecies: string[],
    relatedIds: string[],
  ): Promise<AnimalEntity[]>;
  // A corrected intervention still protects the animal, but its old dates
  // must not invalidate a simultaneous correction to the animal.
  referencedByHistory(
    ids: string[],
    history: ISyncHistory,
  ): Promise<Set<string>>;
  retainedHistory(
    history: ISyncHistory,
  ): Pick<IAnimalTransaction, "health" | "breeding">;
  releaseKeys(speciesIds: string[], animalIds: string[]): Promise<void>;
}
