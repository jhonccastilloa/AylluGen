import type { IPagination } from "../../../shared/pagination/Pagination";
import type { AnimalSex, AnimalStatus } from "../constants/AnimalConstants";
import type { AnimalEntity } from "../entities/AnimalEntity";

export interface IAnimalQuery extends IPagination {
  speciesId?: string;
  sex?: AnimalSex;
  status?: AnimalStatus;
  search?: string;
  parentId?: string;
}

export interface IAnimalRepository {
  findById(userId: string, id: string): Promise<AnimalEntity | null>;
  findByCode(userId: string, code: string): Promise<AnimalEntity | null>;
  findByCrotal(userId: string, crotal: string): Promise<AnimalEntity | null>;
  hasReferences(userId: string, id: string): Promise<boolean>;
  hasAncestor(userId: string, id: string, ancestorId: string): Promise<boolean>;
  hasChildrenBornOnOrBefore(
    userId: string,
    id: string,
    date: string,
  ): Promise<boolean>;
  list(
    userId: string,
    query: IAnimalQuery,
  ): Promise<{ animals: AnimalEntity[]; total: number }>;
  create(animal: AnimalEntity): Promise<AnimalEntity>;
  update(animal: AnimalEntity): Promise<AnimalEntity>;
  delete(userId: string, id: string): Promise<void>;
}
