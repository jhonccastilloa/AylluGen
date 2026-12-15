import type { IAnimalReader } from "../../../animal/domain/ports/AnimalReader";
import type { IPagination } from "../../../shared/pagination/Pagination";
import { withPaginationDefaults } from "../../../shared/pagination/Pagination";
import type { BreedingStatus } from "../../domain/constants/BreedingConstants";
import { BreedingError } from "../../domain/errors/BreedingError";
import type {
  IBreedingQuery,
  IBreedingRepository,
} from "../../domain/ports/BreedingRepository";
import type { IBreedingPageResult } from "../results/BreedingPageResult";
import { BreedingQueryValidator } from "../services/BreedingQueryValidator";

export interface IListBreedingInput extends Partial<IPagination> {
  userId: string;
  animalId?: string;
  femaleId?: string;
  maleId?: string;
  speciesId?: string;
  status?: BreedingStatus | "ALL";
  startFrom?: string;
  startTo?: string;
}

export class ListBreedingUseCase {
  constructor(
    private readonly breeding: IBreedingRepository,
    private readonly animals: IAnimalReader,
  ) {}
  async execute(input: IListBreedingInput): Promise<IBreedingPageResult> {
    const query: IBreedingQuery = {
      ...withPaginationDefaults(input),
      animalId: input.animalId,
      femaleId: input.femaleId,
      maleId: input.maleId,
      speciesId: input.speciesId,
      status: input.status === "ALL" ? undefined : input.status,
      startFrom: input.startFrom,
      startTo: input.startTo,
      orderBy: "START_DATE_DESC",
      activeFemalesOnly: false,
      requireExpectedDate: false,
    };
    BreedingQueryValidator.validate(query);
    for (const id of new Set([input.animalId, input.femaleId, input.maleId])) {
      if (id === undefined) continue;
      const animal = await this.animals.findById(input.userId, id);
      if (!animal || animal.userId !== input.userId || animal.id !== id)
        throw new BreedingError(
          "BREEDING_ANIMAL_NOT_FOUND",
          "Animal no encontrado.",
        );
    }
    return this.breeding.list(input.userId, query);
  }
}
