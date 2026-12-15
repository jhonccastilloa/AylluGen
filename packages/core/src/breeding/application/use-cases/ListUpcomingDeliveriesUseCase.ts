import type { IPagination } from "../../../shared/pagination/Pagination";
import { withPaginationDefaults } from "../../../shared/pagination/Pagination";
import type {
  IBreedingQuery,
  IBreedingRepository,
} from "../../domain/ports/BreedingRepository";
import type { IBreedingPageResult } from "../results/BreedingPageResult";
import { BreedingQueryValidator } from "../services/BreedingQueryValidator";

export interface IListUpcomingDeliveriesInput extends Partial<IPagination> {
  userId: string;
  speciesId?: string;
  expectedFrom?: string;
  expectedTo?: string;
}
export class ListUpcomingDeliveriesUseCase {
  constructor(private readonly breeding: IBreedingRepository) {}
  async execute(
    input: IListUpcomingDeliveriesInput,
  ): Promise<IBreedingPageResult> {
    const query: IBreedingQuery = {
      ...withPaginationDefaults(input),
      speciesId: input.speciesId,
      status: "PREGNANT",
      expectedFrom: input.expectedFrom,
      expectedTo: input.expectedTo,
      orderBy: "EXPECTED_DELIVERY_ASC",
      activeFemalesOnly: true,
      requireExpectedDate: true,
    };
    BreedingQueryValidator.validate(query);
    return this.breeding.list(input.userId, query);
  }
}
