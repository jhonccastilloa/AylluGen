import type { HealthType } from "../../domain/constants/HealthConstants";
import type { IAnimalReader } from "../../../animal/domain/ports/AnimalReader";
import { withPaginationDefaults } from "../../../shared/pagination/Pagination";
import type { IPagination } from "../../../shared/pagination/Pagination";
import type {
  IHealthQuery,
  IHealthRepository,
} from "../../domain/ports/HealthRepository";
import type { IHealthPageResult } from "../results/HealthPageResult";
import { HealthQueryValidator } from "../services/HealthQueryValidator";
import { HealthValidator } from "../services/HealthValidator";

export interface IListUpcomingHealthInput extends Partial<IPagination> {
  userId: string;
  animalId?: string;
  type?: HealthType;
  scheduledFrom?: string;
  scheduledTo?: string;
}

export class ListUpcomingHealthUseCase {
  constructor(
    private readonly healthRepository: IHealthRepository,
    private readonly animalReader: IAnimalReader,
  ) {}

  async execute(input: IListUpcomingHealthInput): Promise<IHealthPageResult> {
    let scheduledTo = input.scheduledTo;
    if (input.scheduledFrom === undefined && scheduledTo === undefined) {
      const end = new Date();
      end.setUTCDate(end.getUTCDate() + 30);
      scheduledTo = end.toISOString().slice(0, 10);
    }
    const query: IHealthQuery = {
      animalId: input.animalId,
      type: input.type,
      status: "SCHEDULED",
      scheduledFrom: input.scheduledFrom,
      scheduledTo,
      activeAnimalsOnly: true,
      orderBy: "SCHEDULED_DATE_ASC",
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
