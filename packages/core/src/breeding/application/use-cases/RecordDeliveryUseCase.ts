import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { changeBreeding } from "../services/changeBreeding";

export interface IRecordDeliveryInput {
  userId: string;
  id: string;
  deliveryDate: string;
  liveBirths: number;
  stillbirths?: number;
  notes?: string | null;
}

export class RecordDeliveryUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(input: IRecordDeliveryInput): Promise<BreedingEntity> {
    return changeBreeding(this.unit, input, (cycle) => {
      if (!cycle.isOpen)
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "El ciclo ya está cerrado.",
        );
      return {
        status: "DELIVERED",
        outcomeDate: input.deliveryDate,
        outcomeNotes: input.notes ?? null,
        liveBirths: input.liveBirths,
        stillbirths: input.stillbirths ?? 0,
      };
    });
  }
}
