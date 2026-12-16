import type {
  AnimalSex,
  AnimalStatus,
} from "@ayllugen/core/animal/domain/constants/AnimalConstants";
import type {
  BreedingStatus,
  MatingMethod,
} from "@ayllugen/core/breeding/domain/constants/BreedingConstants";
import type {
  HealthStatus,
  HealthType,
} from "@ayllugen/core/health/domain/constants/HealthConstants";

export interface ISyncRecordDto {
  id: string;
  created_at: number;
  updated_at: number;
}

export interface ISyncSpecieDto extends ISyncRecordDto {
  name: string;
  description: string | null;
}

export interface ISyncAnimalDto extends ISyncRecordDto {
  code: string;
  crotal: string | null;
  species_id: string;
  sex: AnimalSex;
  birth_date: string | null;
  status: AnimalStatus;
  exit_date: string | null;
  father_id: string | null;
  mother_id: string | null;
}

export interface ISyncHealthDto extends ISyncRecordDto {
  animal_id: string;
  type: HealthType;
  title: string;
  status: HealthStatus;
  scheduled_date: string | null;
  performed_date: string | null;
  notes: string | null;
  cancellation_reason: string | null;
}

export interface ISyncBreedingDto extends ISyncRecordDto {
  female_id: string;
  male_id: string | null;
  status: BreedingStatus;
  confirmation_date: string | null;
  confirmation_notes: string | null;
  expected_delivery_date: string | null;
  outcome_date: string | null;
  outcome_notes: string | null;
  live_births: number | null;
  stillbirths: number | null;
}

export interface ISyncMatingDto extends ISyncRecordDto {
  breeding_id: string;
  mating_date: string;
  method: MatingMethod | null;
  notes: string | null;
}

export interface ISyncOffspringLinkDto extends ISyncRecordDto {
  breeding_id: string;
  animal_id: string;
}

export interface ISyncTableChangesDto<T extends ISyncRecordDto> {
  created: T[];
  updated: T[];
  deleted: string[];
}

export interface ISyncChangesDto {
  species: ISyncTableChangesDto<ISyncSpecieDto>;
  animals: ISyncTableChangesDto<ISyncAnimalDto>;
  health_records: ISyncTableChangesDto<ISyncHealthDto>;
  breedings: ISyncTableChangesDto<ISyncBreedingDto>;
  matings: ISyncTableChangesDto<ISyncMatingDto>;
  breeding_offspring: ISyncTableChangesDto<ISyncOffspringLinkDto>;
}

export interface ISyncPullRequestDto {
  lastPulledAt: number | null;
  schemaVersion: 1;
  migration: null;
}

export interface ISyncPullResponseDto {
  changes: ISyncChangesDto;
  timestamp: number;
}

export interface ISyncPushRequestDto {
  changes: Partial<ISyncChangesDto>;
  lastPulledAt: number;
}
