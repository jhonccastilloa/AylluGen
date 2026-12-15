import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import type { IOffspringResult } from "../results/OffspringResult";
import { BreedingValidator } from "../services/BreedingValidator";
import {
  completeOffspring,
  registerOffspring,
} from "../services/OffspringRegistration";

export interface ILinkOffspringInput {
  userId: string;
  id: string;
  animalId: string;
}

export class LinkOffspringUseCase {
  constructor(
    private readonly unit: IBreedingUnitOfWork,
    private readonly ids: IIdGeneratorPort,
  ) {}
  async execute(input: ILinkOffspringInput): Promise<IOffspringResult> {
    return registerOffspring(
      this.unit,
      this.ids,
      input,
      async (stores, birth, now) => {
        const previous = await BreedingValidator.requireAnimal(
          stores.animals,
          input.userId,
          input.animalId,
        );
        return completeOffspring(stores, previous, birth, now);
      },
      input.animalId,
    );
  }
}
