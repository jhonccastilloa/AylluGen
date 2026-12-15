import type { BreedingEntity } from "../../domain/entities/BreedingEntity";

export interface IBreedingPageResult {
  cycles: BreedingEntity[];
  total: number;
}
