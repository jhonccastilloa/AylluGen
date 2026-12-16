import type { AnimalSex } from "../../domain/constants/AnimalConstants";
import type { AnimalEntity } from "../../domain/entities/AnimalEntity";
import { AnimalError } from "../../domain/errors/AnimalError";
import type { IAnimalTransaction } from "../ports/AnimalUnitOfWork";
import { validateAnimalParent } from "../../domain/services/AnimalRules";

export class AnimalValidator {
  static async validateCreation(
    stores: IAnimalTransaction,
    animal: AnimalEntity,
  ): Promise<void> {
    // A new server-generated ID cannot have existing children or be an ancestor.
    await AnimalValidator.validateCommonRules(stores, animal);
  }

  static async validateUpdate(
    stores: IAnimalTransaction,
    previousAnimal: AnimalEntity,
    nextAnimal: AnimalEntity,
  ): Promise<void> {
    if (
      (nextAnimal.sex !== previousAnimal.sex ||
        nextAnimal.speciesId !== previousAnimal.speciesId) &&
      (await stores.animals.hasReferences(nextAnimal.userId, nextAnimal.id))
    ) {
      throw new AnimalError(
        "ANIMAL_IN_USE",
        "No se puede cambiar especie o sexo de un animal con descendientes o historial.",
      );
    }

    await AnimalValidator.validateCommonRules(stores, nextAnimal);
    await AnimalValidator.validateHistory(stores, previousAnimal, nextAnimal);
    await AnimalValidator.validateLineage(stores, previousAnimal, nextAnimal);
  }

  static async validateHistory(
    stores: Pick<IAnimalTransaction, "health" | "breeding">,
    previousAnimal: AnimalEntity,
    nextAnimal: AnimalEntity,
  ): Promise<void> {
    const birthChanged = nextAnimal.birthDate !== previousAnimal.birthDate;
    if (
      birthChanged ||
      nextAnimal.motherId !== previousAnimal.motherId ||
      nextAnimal.fatherId !== previousAnimal.fatherId
    ) {
      const birth = await stores.breeding.findBirth(
        nextAnimal.userId,
        nextAnimal.id,
      );
      if (
        birth &&
        (nextAnimal.motherId !== birth.motherId ||
          nextAnimal.fatherId !== birth.fatherId ||
          nextAnimal.birthDate !== birth.birthDate)
      ) {
        throw new AnimalError(
          "ANIMAL_IN_USE",
          "La fecha de nacimiento y los progenitores deben coincidir con el parto vinculado.",
        );
      }
    }
    const datesChanged =
      birthChanged || nextAnimal.exitDate !== previousAnimal.exitDate;
    if (
      datesChanged &&
      (await stores.health.hasDateConflict(
        nextAnimal.userId,
        nextAnimal.id,
        nextAnimal.birthDate,
        nextAnimal.exitDate,
      ))
    ) {
      throw new AnimalError(
        "ANIMAL_INVALID_DATES",
        "El nacimiento o la salida contradicen las fechas del historial sanitario.",
      );
    }

    if (
      datesChanged &&
      (await stores.breeding.hasDateConflict(
        nextAnimal.userId,
        nextAnimal.id,
        nextAnimal.birthDate,
        nextAnimal.exitDate,
      ))
    ) {
      throw new AnimalError(
        "ANIMAL_INVALID_DATES",
        "El nacimiento o la salida contradicen el historial reproductivo.",
      );
    }
  }

  private static async validateLineage(
    stores: IAnimalTransaction,
    previousAnimal: AnimalEntity,
    nextAnimal: AnimalEntity,
  ): Promise<void> {
    const parents: [string | null, string | null][] = [
      [previousAnimal.fatherId, nextAnimal.fatherId],
      [previousAnimal.motherId, nextAnimal.motherId],
    ];
    for (const [previousId, nextId] of parents) {
      if (nextId === null || nextId === previousId) continue;
      if (
        await stores.animals.hasAncestor(
          nextAnimal.userId,
          nextId,
          nextAnimal.id,
        )
      ) {
        throw new AnimalError(
          "ANIMAL_LINEAGE_CYCLE",
          "La relación crearía un ciclo genealógico.",
        );
      }
    }

    if (
      nextAnimal.birthDate !== null &&
      nextAnimal.birthDate !== previousAnimal.birthDate &&
      (await stores.animals.hasChildrenBornOnOrBefore(
        nextAnimal.userId,
        nextAnimal.id,
        nextAnimal.birthDate,
      ))
    ) {
      throw new AnimalError(
        "ANIMAL_INVALID_DATES",
        "El animal debe haber nacido antes que sus hijos.",
      );
    }
  }

  private static async validateCommonRules(
    { animals, species }: IAnimalTransaction,
    animal: AnimalEntity,
  ): Promise<void> {
    if (!(await species.exists(animal.userId, animal.speciesId))) {
      throw new AnimalError(
        "ANIMAL_SPECIES_NOT_FOUND",
        "Especie no encontrada.",
      );
    }
    const sameCode = await animals.findByCode(animal.userId, animal.code);
    if (sameCode && sameCode.id !== animal.id) {
      throw new AnimalError(
        "ANIMAL_DUPLICATE_CODE",
        "El código ya está en uso.",
      );
    }
    if (animal.crotal !== null) {
      const sameCrotal = await animals.findByCrotal(
        animal.userId,
        animal.crotal,
      );
      if (sameCrotal && sameCrotal.id !== animal.id) {
        throw new AnimalError(
          "ANIMAL_DUPLICATE_CROTAL",
          "El crotal ya está en uso.",
        );
      }
    }
    const parents: [string | null, AnimalSex][] = [
      [animal.fatherId, "MALE"],
      [animal.motherId, "FEMALE"],
    ];
    for (const [id, sex] of parents) {
      if (id === null) continue;
      const parent = await animals.findById(animal.userId, id);
      if (!parent)
        throw new AnimalError(
          "ANIMAL_PARENT_NOT_FOUND",
          "Progenitor no encontrado.",
        );
      validateAnimalParent(animal, parent, sex);
    }
  }
}
