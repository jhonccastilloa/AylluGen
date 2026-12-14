import type { IHealthUnitOfWork } from "../ports/HealthUnitOfWork";
import { HealthValidator } from "../services/HealthValidator";

export class DeleteHealthUseCase {
  constructor(private readonly healthUnitOfWork: IHealthUnitOfWork) {}

  async execute(userId: string, id: string): Promise<void> {
    await this.healthUnitOfWork.withOwnerTransaction(
      userId,
      async ({ health }) => {
        await HealthValidator.requireHealth(health, userId, id);
        await health.delete(userId, id);
      },
    );
  }
}
