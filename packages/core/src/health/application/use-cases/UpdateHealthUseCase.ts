import { HealthEntity } from "../../domain/entities/HealthEntity";
import type { HealthType } from "../../domain/constants/HealthConstants";
import { HealthError } from "../../domain/errors/HealthError";
import type { IHealthUnitOfWork } from "../ports/HealthUnitOfWork";
import type { IHealthResult } from "../results/HealthResult";
import { HealthValidator } from "../services/HealthValidator";

export interface IUpdateHealthInput {
  userId: string;
  id: string;
  type?: HealthType;
  title?: string;
  scheduledDate?: string | null;
  performedDate?: string;
  notes?: string | null;
  cancellationReason?: string | null;
}

export class UpdateHealthUseCase {
  constructor(private readonly healthUnitOfWork: IHealthUnitOfWork) {}

  async execute(input: IUpdateHealthInput): Promise<IHealthResult> {
    return this.healthUnitOfWork.withOwnerTransaction(
      input.userId,
      async ({ animals, health }) => {
        const previous = await HealthValidator.requireHealth(
          health,
          input.userId,
          input.id,
        );
        if (
          ![
            input.type,
            input.title,
            input.scheduledDate,
            input.performedDate,
            input.notes,
            input.cancellationReason,
          ].some((value) => value !== undefined) ||
          (input.performedDate !== undefined &&
            previous.status !== "COMPLETED") ||
          (input.cancellationReason !== undefined &&
            previous.status !== "CANCELLED")
        ) {
          throw new HealthError(
            "HEALTH_INVALID",
            "Debe enviar campos editables para el estado actual de la intervención.",
          );
        }
        const now = new Date();
        const record = HealthEntity.create(
          {
            id: previous.id,
            userId: previous.userId,
            animalId: previous.animalId,
            type: input.type === undefined ? previous.type : input.type,
            title: input.title === undefined ? previous.title : input.title,
            status: previous.status,
            scheduledDate:
              input.scheduledDate === undefined
                ? previous.scheduledDate
                : input.scheduledDate,
            performedDate:
              input.performedDate === undefined
                ? previous.performedDate
                : input.performedDate,
            notes: input.notes === undefined ? previous.notes : input.notes,
            cancellationReason:
              input.cancellationReason === undefined
                ? previous.cancellationReason
                : input.cancellationReason,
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
