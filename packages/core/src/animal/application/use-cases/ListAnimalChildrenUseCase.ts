import {
  isValidPagination,
  withPaginationDefaults,
} from "../../../shared/pagination/Pagination";
import type { IPagination } from "../../../shared/pagination/Pagination";
import { AnimalError } from "../../domain/errors/AnimalError";
import type { IAnimalRepository } from "../../domain/ports/AnimalRepository";
import type { IAnimalPageResult } from "../results/AnimalPageResult";

export interface IListAnimalChildrenInput extends Partial<IPagination> {
  userId: string;
  id: string;
}

export class ListAnimalChildrenUseCase {
  constructor(private readonly animalRepository: IAnimalRepository) {}

  async execute(input: IListAnimalChildrenInput): Promise<IAnimalPageResult> {
    const pagination = withPaginationDefaults(input);
    if (!isValidPagination(pagination)) {
      throw new AnimalError("ANIMAL_INVALID", "La paginación es inválida.");
    }
    if (!(await this.animalRepository.findById(input.userId, input.id)))
      throw new AnimalError("ANIMAL_NOT_FOUND", "Animal no encontrado.");
    return this.animalRepository.list(input.userId, {
      parentId: input.id,
      ...pagination,
    });
  }
}
