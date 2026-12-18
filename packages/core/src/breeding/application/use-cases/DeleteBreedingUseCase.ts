import { requireNoLinkedOffspring } from "../../domain/services/BreedingRules";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { BreedingValidator } from "../services/BreedingValidator";

export class DeleteBreedingUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(userId: string, id: string): Promise<void> {
    return this.unit.withOwnerTransaction(userId, async ({ breeding }) => {
      const cycle = await BreedingValidator.requireCycle(breeding, userId, id);
      requireNoLinkedOffspring(cycle.offspring.length);
      await breeding.delete(userId, id);
    });
  }
}
