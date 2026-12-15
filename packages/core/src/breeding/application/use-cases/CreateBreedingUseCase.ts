import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import type { MatingMethod } from "../../domain/constants/BreedingConstants";
import { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { MatingEntity } from "../../domain/entities/MatingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { BreedingValidator } from "../services/BreedingValidator";

export type ICreateBreedingInput = {
  userId: string;
  femaleId: string;
  maleId?: string | null;
  notes?: string | null;
} & (
  | { status: "MATED"; matingDate: string; method?: MatingMethod | null }
  | {
      status: "PREGNANT";
      confirmationDate: string;
      expectedDeliveryDate?: string | null;
    }
  | {
      status: "DELIVERED";
      deliveryDate: string;
      liveBirths: number;
      stillbirths?: number;
    }
);

export class CreateBreedingUseCase {
  constructor(
    private readonly unit: IBreedingUnitOfWork,
    private readonly ids: IIdGeneratorPort,
  ) {}

  async execute(input: ICreateBreedingInput): Promise<BreedingEntity> {
    const { userId, femaleId, status } = input;
    if (status !== "MATED" && status !== "PREGNANT" && status !== "DELIVERED")
      throw new BreedingError(
        "BREEDING_INVALID_STATE",
        "Estado inicial inválido.",
      );
    const id = this.ids.generate();
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const notes = input.notes ?? null;
    const cycle = BreedingEntity.create(
      {
        id,
        userId,
        femaleId,
        maleId: input.maleId ?? null,
        status,
        confirmationDate: status === "PREGNANT" ? input.confirmationDate : null,
        confirmationNotes: status === "PREGNANT" ? notes : null,
        expectedDeliveryDate:
          status === "PREGNANT" ? (input.expectedDeliveryDate ?? null) : null,
        outcomeDate: status === "DELIVERED" ? input.deliveryDate : null,
        outcomeNotes: status === "DELIVERED" ? notes : null,
        liveBirths: status === "DELIVERED" ? input.liveBirths : null,
        stillbirths: status === "DELIVERED" ? (input.stillbirths ?? 0) : null,
        offspring: [],
        matings:
          status === "MATED"
            ? [
                MatingEntity.create(
                  {
                    id: this.ids.generate(),
                    breedingId: id,
                    matingDate: input.matingDate,
                    method: input.method ?? null,
                    notes,
                    createdAt: now,
                    updatedAt: now,
                  },
                  today,
                ),
              ]
            : [],
        createdAt: now,
        updatedAt: now,
      },
      today,
    );
    return this.unit.withOwnerTransaction(userId, async (stores) => {
      await BreedingValidator.validateCreation(stores, cycle);
      return stores.breeding.create(cycle);
    });
  }
}
