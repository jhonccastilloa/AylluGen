import type { IAnimalReader } from "../../../animal/domain/ports/AnimalReader";
import { withPaginationDefaults } from "../../../shared/pagination/Pagination";
import type { IPagination } from "../../../shared/pagination/Pagination";
import type {
  HealthStatus,
  HealthType,
} from "../../domain/constants/HealthConstants";
import type {
  IHealthQuery,
  IHealthRepository,
} from "../../domain/ports/HealthRepository";
import type { IHealthPageResult } from "../results/HealthPageResult";
import { HealthQueryValidator } from "../services/HealthQueryValidator";
import { HealthValidator } from "../services/HealthValidator";

export interface IListHealthInput extends Partial<IPagination> {
  userId: string;
  animalId?: string;
  type?: HealthType;
  status?: HealthStatus | "ALL";
  scheduledFrom?: string;
  scheduledTo?: string;
  performedFrom?: string;
  performedTo?: string;
}

export class ListHealthUseCase {
  constructor(
    private readonly healthRepository: IHealthRepository,
    private readonly animalReader: IAnimalReader,
  ) {}

  async execute(input: IListHealthInput): Promise<IHealthPageResult> {
    const query: IHealthQuery = {
      animalId: input.animalId,
      type: input.type,
      status: input.status === "ALL" ? undefined : input.status,
      scheduledFrom: input.scheduledFrom,
      scheduledTo: input.scheduledTo,
      performedFrom: input.performedFrom,
      performedTo: input.performedTo,
      activeAnimalsOnly: false,
      orderBy: "CREATED_AT_DESC",
      ...withPaginationDefaults(input),
    };
    HealthQueryValidator.validate(query);
    if (input.animalId !== undefined) {
      await HealthValidator.requireAnimal(
        this.animalReader,
        input.userId,
        input.animalId,
      );
    }
    return this.healthRepository.list(input.userId, query);
  }
}
