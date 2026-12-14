import type { IHealthResult } from "@ayllugen/core/health/application/results/HealthResult";
import type { IHealthPageResult } from "@ayllugen/core/health/application/results/HealthPageResult";
import type { IHealthResponseDto, IHealthPageResponseDto } from "./healthDto";

export class HealthDtoMapper {
  static toResponse(result: IHealthResult): IHealthResponseDto {
    const { record, animal } = result;
    return {
      id: record.id,
      animalId: record.animalId,
      animal: {
        id: animal.id,
        code: animal.code,
        crotal: animal.crotal,
        status: animal.status,
      },
      type: record.type,
      title: record.title,
      status: record.status,
      scheduledDate: record.scheduledDate,
      performedDate: record.performedDate,
      notes: record.notes,
      cancellationReason: record.cancellationReason,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  static toPageResponse(result: IHealthPageResult): IHealthPageResponseDto {
    return {
      records: result.records.map(HealthDtoMapper.toResponse),
      total: result.total,
    };
  }
}
