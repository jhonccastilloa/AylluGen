import { HealthEntity } from "../../domain/entities/HealthEntity";
import type { IHealthUnitOfWork } from "../ports/HealthUnitOfWork";
import { requireScheduledHealth } from "../../domain/services/HealthRules";
import type { IHealthResult } from "../results/HealthResult";
import { HealthValidator } from "../services/HealthValidator";

export interface ICompleteHealthInput {
  userId: string;
  id: string;
  performedDate: string;
}

export class CompleteHealthUseCase {
  constructor(private readonly healthUnitOfWork: IHealthUnitOfWork) {}

  async execute(input: ICompleteHealthInput): Promise<IHealthResult> {
    return this.healthUnitOfWork.withOwnerTransaction(
      input.userId,
      async ({ animals, health }) => {
        const previous = await HealthValidator.requireHealth(
          health,
          input.userId,
          input.id,
        );
        requireScheduledHealth(previous);
        const now = new Date();
        const record = HealthEntity.create(
          {
            id: previous.id,
            userId: previous.userId,
            animalId: previous.animalId,
            type: previous.type,
            title: previous.title,
            status: "COMPLETED",
            scheduledDate: previous.scheduledDate,
            performedDate: input.performedDate,
            notes: previous.notes,
            cancellationReason: null,
            createdAt: previous.createdAt,
            updatedAt: now,
          },
          now.toISOString().slice(0, 10),
        );
        const animal = await HealthValidator.validateUpdate(
          animals,
          previous,
          record,
        );
        return { record: await health.update(record), animal };
      },
    );
  }
}
