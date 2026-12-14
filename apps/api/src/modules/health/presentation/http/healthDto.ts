import type { AnimalStatus } from "@ayllugen/core/animal/domain/constants/AnimalConstants";
import type {
  HealthStatus,
  HealthType,
} from "@ayllugen/core/health/domain/constants/HealthConstants";

export interface IHealthResponseDto {
  id: string;
  animalId: string;
  animal: {
    id: string;
    code: string;
    crotal: string | null;
    status: AnimalStatus;
  };
  type: HealthType;
  title: string;
  status: HealthStatus;
  scheduledDate: string | null;
  performedDate: string | null;
  notes: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IHealthPageResponseDto {
  records: IHealthResponseDto[];
  total: number;
}
