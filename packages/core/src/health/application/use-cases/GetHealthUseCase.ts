import type { IHealthRepository } from "../../domain/ports/HealthRepository";
import type { IAnimalReader } from "../../../animal/domain/ports/AnimalReader";
import type { IHealthResult } from "../results/HealthResult";
import { HealthValidator } from "../services/HealthValidator";

export class GetHealthUseCase {
  constructor(
    private readonly healthRepository: IHealthRepository,
    private readonly animalReader: IAnimalReader,
  ) {}

  async execute(userId: string, id: string): Promise<IHealthResult> {
    const record = await HealthValidator.requireHealth(
      this.healthRepository,
      userId,
      id,
    );
    const animal = await HealthValidator.requireAnimal(
      this.animalReader,
      userId,
      record.animalId,
    );
    return { record, animal };
  }
}
