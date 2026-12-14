import {
  isValidPagination,
  withPaginationDefaults,
} from "../../../shared/pagination/Pagination";
import type { IPagination } from "../../../shared/pagination/Pagination";
import type {
  AnimalSex,
  AnimalStatus,
} from "../../domain/constants/AnimalConstants";
import type { IAnimalRepository } from "../../domain/ports/AnimalRepository";
import { AnimalError } from "../../domain/errors/AnimalError";
import type { IAnimalPageResult } from "../results/AnimalPageResult";

export interface IListAnimalInput extends Partial<IPagination> {
  userId: string;
  speciesId?: string;
  sex?: AnimalSex;
  status?: AnimalStatus | "ALL";
  search?: string;
}

export class ListAnimalUseCase {
  constructor(private readonly animalRepository: IAnimalRepository) {}

  async execute(input: IListAnimalInput): Promise<IAnimalPageResult> {
    const pagination = withPaginationDefaults(input);
    if (!isValidPagination(pagination)) {
      throw new AnimalError("ANIMAL_INVALID", "La paginación es inválida.");
    }
    return this.animalRepository.list(input.userId, {
      speciesId: input.speciesId,
      sex: input.sex,
      status: input.status === "ALL" ? undefined : (input.status ?? "ACTIVE"),
      search: input.search?.trim(),
      ...pagination,
    });
  }
}
