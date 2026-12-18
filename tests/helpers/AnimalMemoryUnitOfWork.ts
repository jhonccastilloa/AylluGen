import type {
  IAnimalTransaction,
  IAnimalUnitOfWork,
} from "@ayllugen/core/animal/application/ports/AnimalUnitOfWork";
import { AnimalMemoryRepository } from "./AnimalMemoryRepository";

// Stage changes for the owner; this fake does not simulate PostgreSQL locks.
export class AnimalMemoryUnitOfWork implements IAnimalUnitOfWork {
  readonly species = new Map<string, string>();
  breeding: IAnimalTransaction["breeding"] = {
    findBirth: async () => null,
    hasDateConflict: async () => false,
  };

  constructor(private readonly animalRepository: AnimalMemoryRepository) {}

  async withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IAnimalTransaction) => Promise<T>,
  ): Promise<T> {
    const animals = new AnimalMemoryRepository(
      new Map(this.animalRepository.animals),
    );
    for (const id of this.animalRepository.referenced)
      animals.referenced.add(id);
    for (const [id, record] of this.animalRepository.healthRecords)
      animals.healthRecords.set(id, record);
    const result = await operation({
      animals,
      breeding: this.breeding,
      species: { exists: async (owner, id) => this.species.get(id) === owner },
      health: {
        hasDateConflict: async (owner, id, birthDate, exitDate) =>
          [...animals.healthRecords.values()].some(
            (record) =>
              record.userId === owner &&
              record.animalId === id &&
              ((birthDate !== null &&
                ((record.scheduledDate !== null &&
                  record.scheduledDate < birthDate) ||
                  (record.performedDate !== null &&
                    record.performedDate < birthDate))) ||
                (exitDate !== null &&
                  record.performedDate !== null &&
                  record.performedDate > exitDate)),
          ),
      },
    });
    for (const [id, animal] of this.animalRepository.animals) {
      if (animal.userId === userId) this.animalRepository.animals.delete(id);
    }
    for (const [id, animal] of animals.animals) {
      if (animal.userId === userId)
        this.animalRepository.animals.set(id, animal);
    }
    return result;
  }
}
