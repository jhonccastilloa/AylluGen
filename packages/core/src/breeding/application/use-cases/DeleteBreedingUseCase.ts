import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { BreedingValidator } from "../services/BreedingValidator";

export class DeleteBreedingUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(userId: string, id: string): Promise<void> {
    return this.unit.withOwnerTransaction(userId, async ({ breeding }) => {
      const cycle = await BreedingValidator.requireCycle(breeding, userId, id);
      if (cycle.offspring.length)
        throw new BreedingError(
          "BREEDING_LINKED_OFFSPRING",
          "Desvincula las crías antes de eliminar el ciclo.",
        );
      await breeding.delete(userId, id);
    });
  }
}
