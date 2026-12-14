import { AnimalError } from "../../domain/errors/AnimalError";
import type { IAnimalUnitOfWork } from "../ports/AnimalUnitOfWork";

export class DeleteAnimalUseCase {
  constructor(private readonly animalUnitOfWork: IAnimalUnitOfWork) {}

  async execute(userId: string, id: string): Promise<void> {
    await this.animalUnitOfWork.withOwnerTransaction(
      userId,
      async ({ animals }) => {
        if (!(await animals.findById(userId, id)))
          throw new AnimalError("ANIMAL_NOT_FOUND", "Animal no encontrado.");
        if (await animals.hasReferences(userId, id))
          throw new AnimalError(
            "ANIMAL_IN_USE",
            "El animal tiene descendientes o registros asociados.",
          );
        await animals.delete(userId, id);
      },
    );
  }
}
