import type { IAnimalTransaction } from "../../../animal/application/ports/AnimalUnitOfWork";
import { AnimalValidator } from "../../../animal/application/services/AnimalValidator";
import { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import { rebuildCycle } from "./changeBreeding";
import { BreedingOffspringEntity } from "../../domain/entities/BreedingOffspringEntity";
import { BreedingError } from "../../domain/errors/BreedingError";
import { requireDeliverySlot } from "../../domain/services/BreedingRules";
import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import type { IOffspringResult } from "../results/OffspringResult";
import { BreedingValidator } from "./BreedingValidator";

export interface IBirthData {
  speciesId: string;
  motherId: string;
  fatherId: string | null;
  birthDate: string;
}

export async function completeOffspring(
  stores: IAnimalTransaction,
  previous: AnimalEntity,
  birth: IBirthData,
  now: Date,
): Promise<AnimalEntity> {
  if (
    previous.speciesId !== birth.speciesId ||
    (previous.birthDate !== null && previous.birthDate !== birth.birthDate) ||
    (previous.motherId !== null && previous.motherId !== birth.motherId) ||
    (previous.fatherId !== null && previous.fatherId !== birth.fatherId)
  ) {
    throw new BreedingError(
      "BREEDING_OFFSPRING_CONFLICT",
      "La especie, los progenitores o el nacimiento contradicen el parto.",
    );
  }
  if (
    previous.birthDate === birth.birthDate &&
    previous.motherId === birth.motherId &&
    previous.fatherId === birth.fatherId
  )
    return previous;
  const next = AnimalEntity.create({
    ...birth,
    id: previous.id,
    userId: previous.userId,
    code: previous.code,
    crotal: previous.crotal,
    sex: previous.sex,
    status: previous.status,
    exitDate: previous.exitDate,
    createdAt: previous.createdAt,
    updatedAt: now,
  });
  await AnimalValidator.validateUpdate(stores, previous, next);
  return stores.animals.update(next);
}

export function registerOffspring(
  unit: IBreedingUnitOfWork,
  ids: IIdGeneratorPort,
  input: { userId: string; id: string },
  register: (
    stores: IAnimalTransaction,
    birth: IBirthData,
    now: Date,
  ) => Promise<AnimalEntity>,
  existingId?: string,
): Promise<IOffspringResult> {
  return unit.withOwnerTransaction(input.userId, async (stores) => {
    const cycle = await BreedingValidator.requireCycle(
      stores.breeding,
      input.userId,
      input.id,
    );
    requireDeliverySlot(cycle);
    const mother = await BreedingValidator.validateParents(stores, cycle);
    if (
      existingId !== undefined &&
      (await stores.breeding.hasBirthLink(input.userId, existingId))
    )
      throw new BreedingError(
        "BREEDING_LINKED_OFFSPRING",
        "La cría ya está vinculada a un parto.",
      );
    const now = new Date();
    const animal = await register(
      stores.animal,
      {
        speciesId: mother.speciesId,
        motherId: mother.id,
        fatherId: cycle.maleId,
        birthDate: cycle.outcomeDate!,
      },
      now,
    );
    const link = BreedingOffspringEntity.create({
      id: ids.generate(),
      breedingId: cycle.id,
      animalId: animal.id,
      createdAt: now,
      updatedAt: now,
    });
    const next = rebuildCycle(
      cycle,
      { offspring: [...cycle.offspring, link] },
      now,
    );
    return { animal, cycle: await stores.breeding.update(cycle, next) };
  });
}
