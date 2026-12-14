import type {
  IHealthTransaction,
  IHealthUnitOfWork,
} from "@ayllugen/core/health/application/ports/HealthUnitOfWork";
import { AnimalMemoryRepository } from "./AnimalMemoryRepository";
import { HealthMemoryRepository } from "./HealthMemoryRepository";

// Staged behavior fake, not evidence of PostgreSQL locking or isolation.
export class HealthMemoryUnitOfWork implements IHealthUnitOfWork {
  constructor(
    private readonly animalRepository: AnimalMemoryRepository,
    private readonly healthRepository: HealthMemoryRepository,
  ) {}

  async withOwnerTransaction<T>(
    userId: string,
    operation: (stores: IHealthTransaction) => Promise<T>,
  ): Promise<T> {
    const animals = new AnimalMemoryRepository(
      new Map(this.animalRepository.animals),
    );
    const health = new HealthMemoryRepository(
      animals.animals,
      new Map(this.healthRepository.records),
    );
    const result = await operation({ animals, health });
    for (const [id, record] of this.healthRepository.records) {
      if (record.userId === userId) this.healthRepository.records.delete(id);
    }
    for (const [id, record] of health.records) {
      if (record.userId === userId)
        this.healthRepository.records.set(id, record);
    }
    return result;
  }
}
