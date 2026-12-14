import type { IAnimalSummary } from "../../../animal/domain/ports/AnimalReader";
import type { IPagination } from "../../../shared/pagination/Pagination";
import type { HealthStatus, HealthType } from "../constants/HealthConstants";
import type { HealthEntity } from "../entities/HealthEntity";

export interface IHealthQuery extends IPagination {
  animalId?: string;
  type?: HealthType;
  status?: HealthStatus;
  scheduledFrom?: string;
  scheduledTo?: string;
  performedFrom?: string;
  performedTo?: string;
  activeAnimalsOnly: boolean;
  orderBy: "CREATED_AT_DESC" | "SCHEDULED_DATE_ASC";
}

export interface IHealthRepository {
  findById(userId: string, id: string): Promise<HealthEntity | null>;
  // Combine all filters with AND; ranges are inclusive and exclude null dates.
  // Order ties by id ASC; total counts all matches before pagination.
  // Fetch the animal projections in bulk, avoiding a query per returned record.
  list(
    userId: string,
    query: IHealthQuery,
  ): Promise<{
    records: { record: HealthEntity; animal: IAnimalSummary }[];
    total: number;
  }>;
  create(record: HealthEntity): Promise<HealthEntity>;
  update(record: HealthEntity): Promise<HealthEntity>;
  delete(userId: string, id: string): Promise<void>;
}
