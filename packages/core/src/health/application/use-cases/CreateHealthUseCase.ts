import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import { HealthEntity } from "../../domain/entities/HealthEntity";
import type { HealthType } from "../../domain/constants/HealthConstants";
import { HealthError } from "../../domain/errors/HealthError";
import type { IHealthUnitOfWork } from "../ports/HealthUnitOfWork";
import type { IHealthResult } from "../results/HealthResult";
import { HealthValidator } from "../services/HealthValidator";

export interface ICreateHealthInput {
  userId: string;
  animalId: string;
  type: HealthType;
  title: string;
  status: "SCHEDULED" | "COMPLETED";
  scheduledDate?: string | null;
  performedDate?: string | null;
  notes?: string | null;
}

export class CreateHealthUseCase {
  constructor(
    private readonly healthUnitOfWork: IHealthUnitOfWork,
    private readonly idGenerator: IIdGeneratorPort,
  ) {}

  async execute(input: ICreateHealthInput): Promise<IHealthResult> {
    return this.healthUnitOfWork.withOwnerTransaction(
      input.userId,
      async ({ animals, health }) => {
        if (input.status !== "SCHEDULED" && input.status !== "COMPLETED") {
          throw new HealthError(
            "HEALTH_INVALID",
            "Solo se pueden crear intervenciones programadas o realizadas.",
          );
        }
        const now = new Date();
        const record = HealthEntity.create(
          {
            id: this.idGenerator.generate(),
            userId: input.userId,
            animalId: input.animalId,
            type: input.type,
            title: input.title,
            status: input.status,
            scheduledDate: input.scheduledDate ?? null,
            performedDate: input.performedDate ?? null,
            notes: input.notes ?? null,
            cancellationReason: null,
            createdAt: now,
            updatedAt: now,
          },
          now.toISOString().slice(0, 10),
        );
        const animal = await HealthValidator.validateCreation(animals, record);
        return { record: await health.create(record), animal };
      },
    );
  }
}
