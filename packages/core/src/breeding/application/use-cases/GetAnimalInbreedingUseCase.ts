import type { IPedigreeReader } from "../../../animal/domain/ports/PedigreeReader";
import { PEDIGREE_MAX_GENERATIONS } from "../../domain/constants/BreedingConstants";
import { Pedigree } from "../../domain/services/Pedigree";
import type { IPedigreeAssessment } from "../../domain/services/Pedigree";

export class GetAnimalInbreedingUseCase {
  constructor(private readonly pedigree: IPedigreeReader) {}
  async execute(
    userId: string,
    animalId: string,
  ): Promise<IPedigreeAssessment> {
    const rows = await this.pedigree.loadPedigree(
      userId,
      [animalId],
      PEDIGREE_MAX_GENERATIONS,
    );
    return new Pedigree(userId, rows).evaluateIndividual(animalId);
  }
}
