import type { IPagination } from "../../../shared/pagination/Pagination";
import type { BreedingStatus } from "../constants/BreedingConstants";
import type { BreedingEntity } from "../entities/BreedingEntity";

export interface IBreedingQuery extends IPagination {
  animalId?: string;
  femaleId?: string;
  maleId?: string;
  speciesId?: string;
  status?: BreedingStatus;
  startFrom?: string;
  startTo?: string;
  expectedFrom?: string;
  expectedTo?: string;
  orderBy: "START_DATE_DESC" | "EXPECTED_DELIVERY_ASC";
  activeFemalesOnly: boolean;
  requireExpectedDate: boolean;
}

export interface IBreedingRepository {
  // Load the whole cycle, including its matings and birth links, scoped by owner.
  findById(userId: string, id: string): Promise<BreedingEntity | null>;
  hasOpenCycle(userId: string, femaleId: string): Promise<boolean>;
  hasBirthLink(userId: string, animalId: string): Promise<boolean>;
  // AND filters, inclusive ranges, animalId matches breeders only. Break ties by id ASC.
  list(
    userId: string,
    query: IBreedingQuery,
  ): Promise<{ cycles: BreedingEntity[]; total: number }>;
  create(cycle: BreedingEntity): Promise<BreedingEntity>;
  // Persist only changed rows, preserving child identities and device timestamps.
  update(
    previous: BreedingEntity,
    next: BreedingEntity,
  ): Promise<BreedingEntity>;
  delete(userId: string, id: string): Promise<void>;
}
