import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { changeBreeding } from "../services/changeBreeding";

export interface IConfirmNotPregnantInput {
  userId: string;
  id: string;
  outcomeDate: string;
  notes?: string | null;
}

export class ConfirmNotPregnantUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(input: IConfirmNotPregnantInput): Promise<BreedingEntity> {
    return changeBreeding(this.unit, input, (cycle) => {
      if (cycle.status !== "MATED")
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "Solo se puede descartar una gestación pendiente.",
        );
      return {
        status: "NOT_PREGNANT",
        outcomeDate: input.outcomeDate,
        outcomeNotes: input.notes ?? null,
      };
    });
  }
}
