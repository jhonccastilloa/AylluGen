import type {
  BreedingRiskLevel,
  BreedingStatus,
  MatingMethod,
  Relationship,
} from "@ayllugen/core/breeding/domain/constants/BreedingConstants";
import type { IAnimalResponseDto } from "../../../animal/presentation/http/animalDto";

export interface IMatingResponseDto {
  id: string;
  matingDate: string;
  method: MatingMethod | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IOffspringLinkResponseDto {
  id: string;
  animalId: string;
  createdAt: string;
  updatedAt: string;
}

export interface IBreedingResponseDto {
  id: string;
  femaleId: string;
  maleId: string | null;
  status: BreedingStatus;
  isOpen: boolean;
  startDate: string;
  confirmationDate: string | null;
  confirmationNotes: string | null;
  expectedDeliveryDate: string | null;
  outcomeDate: string | null;
  outcomeNotes: string | null;
  liveBirths: number | null;
  stillbirths: number | null;
  totalBirths: number | null;
  matings: IMatingResponseDto[];
  offspring: IOffspringLinkResponseDto[];
  createdAt: string;
  updatedAt: string;
}

export interface IBreedingPageResponseDto {
  cycles: IBreedingResponseDto[];
  total: number;
}

export interface IOffspringResponseDto {
  cycle: IBreedingResponseDto;
  animal: IAnimalResponseDto;
}

export interface IAssessmentResponseDto {
  coi: number | null;
  riskLevel: BreedingRiskLevel;
  relationship: Relationship;
  commonAncestorIds: string[];
  generationsAnalyzed: number;
  incomplete: boolean;
}
