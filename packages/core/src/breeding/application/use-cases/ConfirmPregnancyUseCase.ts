import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { changeBreeding } from "../services/changeBreeding";

export interface IConfirmPregnancyInput {
  userId: string;
  id: string;
  confirmationDate: string;
  expectedDeliveryDate?: string | null;
  notes?: string | null;
}

export class ConfirmPregnancyUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(input: IConfirmPregnancyInput): Promise<BreedingEntity> {
    return changeBreeding(this.unit, input, (cycle) => {
      if (cycle.status !== "MATED")
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "Solo se puede confirmar una gestación pendiente.",
        );
      return {
        status: "PREGNANT",
        confirmationDate: input.confirmationDate,
        expectedDeliveryDate: input.expectedDeliveryDate ?? null,
        confirmationNotes: input.notes ?? null,
      };
    });
  }
}
