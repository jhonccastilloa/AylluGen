import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { changeBreeding } from "../services/changeBreeding";

export interface IUnlinkOffspringInput {
  userId: string;
  id: string;
  linkId: string;
}

export class UnlinkOffspringUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(input: IUnlinkOffspringInput): Promise<BreedingEntity> {
    return changeBreeding(this.unit, input, (cycle) => {
      const offspring = cycle.offspring.filter(
        (link) => link.id !== input.linkId,
      );
      if (offspring.length === cycle.offspring.length)
        throw new BreedingError(
          "BREEDING_OFFSPRING_NOT_FOUND",
          "Vínculo de nacimiento no encontrado.",
        );
      return { offspring };
    });
  }
}
