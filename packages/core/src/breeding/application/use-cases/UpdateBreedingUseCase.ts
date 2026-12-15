import type {
  BreedingEntity,
  IBreedingProps,
} from "../../domain/entities/BreedingEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { BreedingValidator } from "../services/BreedingValidator";
import { rebuildCycle } from "../services/changeBreeding";
import { completeOffspring } from "../services/OffspringRegistration";

export interface IUpdateBreedingInput {
  userId: string;
  id: string;
  maleId?: string | null;
  confirmationDate?: string;
  confirmationNotes?: string | null;
  expectedDeliveryDate?: string | null;
  outcomeDate?: string;
  outcomeNotes?: string | null;
  liveBirths?: number;
  stillbirths?: number;
}

export class UpdateBreedingUseCase {
  constructor(private readonly unit: IBreedingUnitOfWork) {}

  async execute(input: IUpdateBreedingInput): Promise<BreedingEntity> {
    return this.unit.withOwnerTransaction(input.userId, async (stores) => {
      const cycle = await BreedingValidator.requireCycle(
        stores.breeding,
        input.userId,
        input.id,
      );
      const now = new Date();
      const next = rebuildCycle(cycle, this.corrections(cycle, input), now);
      const mother = await BreedingValidator.validateParents(stores, next);
      // Animal's inverse checks must see the corrected sire. A failure rolls back the entire litter.
      const saved = await stores.breeding.update(cycle, next);
      if (
        cycle.maleId === null &&
        next.maleId !== null &&
        next.status === "DELIVERED"
      ) {
        const birth = {
          motherId: mother.id,
          speciesId: mother.speciesId,
          fatherId: next.maleId,
          birthDate: next.outcomeDate!,
        };
        for (const link of next.offspring) {
          const animal = await BreedingValidator.requireAnimal(
            stores.animal.animals,
            next.userId,
            link.animalId,
          );
          await completeOffspring(stores.animal, animal, birth, now);
        }
      }
      return saved;
    });
  }

  private corrections(
    cycle: BreedingEntity,
    input: IUpdateBreedingInput,
  ): Partial<IBreedingProps> {
    const changes: Partial<IBreedingProps> = {};
    if (input.maleId !== undefined) {
      if (
        cycle.offspring.length &&
        cycle.maleId !== null &&
        input.maleId !== cycle.maleId
      )
        throw new BreedingError(
          "BREEDING_OFFSPRING_CONFLICT",
          "El macho registrado es el padre de las crías vinculadas.",
        );
      changes.maleId = input.maleId;
    }
    if (
      input.confirmationDate !== undefined ||
      input.confirmationNotes !== undefined
    ) {
      if (cycle.confirmationDate === null)
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "No hay confirmación que corregir.",
        );
      if (input.confirmationDate !== undefined)
        changes.confirmationDate = input.confirmationDate;
      if (input.confirmationNotes !== undefined)
        changes.confirmationNotes = input.confirmationNotes;
    }
    if (input.expectedDeliveryDate !== undefined) {
      if (cycle.status !== "PREGNANT")
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "Solo se puede editar la estimación durante la gestación.",
        );
      changes.expectedDeliveryDate = input.expectedDeliveryDate;
    }
    if (input.outcomeDate !== undefined || input.outcomeNotes !== undefined) {
      if (cycle.isOpen)
        throw new BreedingError(
          "BREEDING_INVALID_STATE",
          "El ciclo aún no tiene resultado.",
        );
      if (input.outcomeDate !== undefined) {
        if (input.outcomeDate !== cycle.outcomeDate && cycle.offspring.length)
          throw new BreedingError(
            "BREEDING_LINKED_OFFSPRING",
            "Desvincula las crías antes de corregir la fecha del parto.",
          );
        changes.outcomeDate = input.outcomeDate;
      }
      if (input.outcomeNotes !== undefined)
        changes.outcomeNotes = input.outcomeNotes;
    }
    if (input.liveBirths !== undefined) changes.liveBirths = input.liveBirths;
    if (input.stillbirths !== undefined)
      changes.stillbirths = input.stillbirths;
    if (!Object.keys(changes).length)
      throw new BreedingError(
        "BREEDING_INVALID",
        "Indica al menos un dato editable del ciclo.",
      );
    return changes;
  }
}
