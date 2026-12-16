import { SpecieError } from "../../domain/errors/SpecieError";
import type { ISpecieUnitOfWork } from "../ports/SpecieUnitOfWork";
import { SpecieValidator } from "../services/SpecieValidator";

export class DeleteSpecieUseCase {
  constructor(private readonly unitOfWork: ISpecieUnitOfWork) {}
  async execute(userId: string, specieId: string): Promise<void> {
    return this.unitOfWork.withOwnerTransaction(userId, async ({ species }) => {
      await SpecieValidator.requireSpecie(species, userId, specieId);
      if (await species.hasAnimals(userId, specieId))
        throw new SpecieError(
          "SPECIE_IN_USE",
          "La especie tiene animales asociados.",
        );
      await species.delete(userId, specieId);
    });
  }
}
