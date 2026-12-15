import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import type { MatingMethod } from "../../domain/constants/BreedingConstants";
import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { MatingEntity } from "../../domain/entities/MatingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { changeBreeding } from "../services/changeBreeding";

export interface IAddMatingInput {
  userId: string;
  id: string;
  matingDate: string;
  method?: MatingMethod | null;
  notes?: string | null;
}

export class AddMatingUseCase {
  constructor(
    private readonly unit: IBreedingUnitOfWork,
    private readonly ids: IIdGeneratorPort,
  ) {}
  async execute(input: IAddMatingInput): Promise<BreedingEntity> {
    return changeBreeding(this.unit, input, (cycle, now) => {
      if (cycle.status !== "MATED")
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "El ciclo ya no admite nuevos empadres.",
        );
      const mating = MatingEntity.create({
        id: this.ids.generate(),
        breedingId: cycle.id,
        matingDate: input.matingDate,
        method: input.method ?? null,
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
      });
      return { matings: [...cycle.matings, mating] };
    });
  }
}
