import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import type { IBreedingRepository } from "../../domain/ports/BreedingRepository";
import { BreedingValidator } from "../services/BreedingValidator";

export class GetBreedingUseCase {
  constructor(private readonly breeding: IBreedingRepository) {}
  async execute(userId: string, id: string): Promise<BreedingEntity> {
    return BreedingValidator.requireCycle(this.breeding, userId, id);
  }
}
