import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { changeBreeding } from "../services/changeBreeding";

export interface IRecordPregnancyLossInput {
  userId: string;
  id: string;
  outcomeDate: string;
  notes?: string | null;
}

export class RecordPregnancyLossUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(input: IRecordPregnancyLossInput): Promise<BreedingEntity> {
    return changeBreeding(this.unit, input, (cycle) => {
      if (!cycle.isOpen)
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "El ciclo ya está cerrado.",
        );
      return {
        status: "PREGNANCY_LOSS",
        outcomeDate: input.outcomeDate,
        outcomeNotes: input.notes ?? null,
      };
    });
  }
}
