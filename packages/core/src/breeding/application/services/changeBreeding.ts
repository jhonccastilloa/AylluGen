import { BreedingEntity } from "../../domain/entities/BreedingEntity";
import type { IBreedingProps } from "../../domain/entities/BreedingEntity";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import { BreedingValidator } from "./BreedingValidator";

type Changes = Partial<
  Omit<IBreedingProps, "id" | "userId" | "femaleId" | "createdAt" | "updatedAt">
>;

// Copy the public values explicitly: spreading an entity does not copy its getters.
export function rebuildCycle(
  previous: BreedingEntity,
  changes: Changes,
  now: Date,
): BreedingEntity {
  return BreedingEntity.create(
    {
      maleId: previous.maleId,
      status: previous.status,
      confirmationDate: previous.confirmationDate,
      confirmationNotes: previous.confirmationNotes,
      expectedDeliveryDate: previous.expectedDeliveryDate,
      outcomeDate: previous.outcomeDate,
      outcomeNotes: previous.outcomeNotes,
      liveBirths: previous.liveBirths,
      stillbirths: previous.stillbirths,
      matings: previous.matings,
      offspring: previous.offspring,
      ...changes,
      id: previous.id,
      userId: previous.userId,
      femaleId: previous.femaleId,
      createdAt: previous.createdAt,
      updatedAt: now,
    },
    now.toISOString().slice(0, 10),
  );
}

// Every action reads the latest aggregate after locking, then validates its new state.
export function changeBreeding(
  unit: IBreedingUnitOfWork,
  input: { userId: string; id: string },
  change: (cycle: BreedingEntity, now: Date) => Changes,
): Promise<BreedingEntity> {
  return unit.withOwnerTransaction(input.userId, async (stores) => {
    const previous = await BreedingValidator.requireCycle(
      stores.breeding,
      input.userId,
      input.id,
    );
    const now = new Date();
    const next = rebuildCycle(previous, change(previous, now), now);
    await BreedingValidator.validateParents(stores, next);
    return stores.breeding.update(previous, next);
  });
}
