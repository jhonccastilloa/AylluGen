import type { IPedigreeReader } from "../../../animal/domain/ports/PedigreeReader";
import { PEDIGREE_MAX_GENERATIONS } from "../../domain/constants/BreedingConstants";
import { Pedigree } from "../../domain/services/Pedigree";
import type { IPedigreeAssessment } from "../../domain/services/Pedigree";

export interface IEvaluateCrossInput {
  userId: string;
  maleId: string;
  femaleId: string;
}

export class EvaluateCrossUseCase {
  constructor(private readonly pedigree: IPedigreeReader) {}
  async execute({
    userId,
    maleId,
    femaleId,
  }: IEvaluateCrossInput): Promise<IPedigreeAssessment> {
    const rows = await this.pedigree.loadPedigree(
      userId,
      [maleId, femaleId],
      PEDIGREE_MAX_GENERATIONS,
    );
    return new Pedigree(userId, rows).evaluateCross(maleId, femaleId);
  }
}
