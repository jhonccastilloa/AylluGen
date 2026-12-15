import type { MatingMethod } from "../../domain/constants/BreedingConstants";
import type { BreedingEntity } from "../../domain/entities/BreedingEntity";
import { MatingEntity } from "../../domain/entities/MatingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { changeBreeding } from "../services/changeBreeding";

export interface IUpdateMatingInput {
  userId: string;
  id: string;
  matingId: string;
  matingDate?: string;
  method?: MatingMethod | null;
  notes?: string | null;
}

export class UpdateMatingUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}
  async execute(input: IUpdateMatingInput): Promise<BreedingEntity> {
    return changeBreeding(this.unit, input, (cycle, now) => {
      const old = cycle.matings.find((m) => m.id === input.matingId);
      if (!old)
        throw new BreedingError(
          "BREEDING_MATING_NOT_FOUND",
          "Empadre no encontrado.",
        );
      if (
        input.matingDate === undefined &&
        input.method === undefined &&
        input.notes === undefined
      )
        throw new BreedingError(
          "BREEDING_INVALID",
          "Indica al menos un dato del empadre.",
        );
      const next = MatingEntity.create({
        id: old.id,
        breedingId: cycle.id,
        matingDate: input.matingDate ?? old.matingDate,
        method: input.method === undefined ? old.method : input.method,
        notes: input.notes === undefined ? old.notes : input.notes,
        createdAt: old.createdAt,
        updatedAt: now,
      });
      return { matings: cycle.matings.map((m) => (m === old ? next : m)) };
    });
  }
}
