import type { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import type { BreedingEntity } from "../../domain/entities/BreedingEntity";

export interface IOffspringResult {
  cycle: BreedingEntity;
  animal: AnimalEntity;
}
