import type { HealthEntity } from "../../domain/entities/HealthEntity";
import type { IAnimalSummary } from "../../../animal/domain/ports/AnimalReader";

export interface IHealthResult {
  record: HealthEntity;
  animal: IAnimalSummary;
}
