import type { BreedingEntity } from "@ayllugen/core/breeding/domain/entities/BreedingEntity";
import type { IBreedingPageResult } from "@ayllugen/core/breeding/application/results/BreedingPageResult";
import type { IOffspringResult } from "@ayllugen/core/breeding/application/results/OffspringResult";
import type { IPedigreeAssessment } from "@ayllugen/core/breeding/domain/services/Pedigree";
import { AnimalDtoMapper } from "../../../animal/presentation/http/AnimalDtoMapper";
import type {
  IBreedingResponseDto,
  IBreedingPageResponseDto,
  IOffspringResponseDto,
  IAssessmentResponseDto,
} from "./breedingDto";

export class BreedingDtoMapper {
  static toResponse(cycle: BreedingEntity): IBreedingResponseDto {
    return {
      id: cycle.id,
      femaleId: cycle.femaleId,
      maleId: cycle.maleId,
      status: cycle.status,
      isOpen: cycle.isOpen,
      startDate: cycle.startDate,
      confirmationDate: cycle.confirmationDate,
      confirmationNotes: cycle.confirmationNotes,
      expectedDeliveryDate: cycle.expectedDeliveryDate,
      outcomeDate: cycle.outcomeDate,
      outcomeNotes: cycle.outcomeNotes,
      liveBirths: cycle.liveBirths,
      stillbirths: cycle.stillbirths,
      totalBirths: cycle.totalBirths,
      matings: cycle.matings.map((mating) => ({
        id: mating.id,
        matingDate: mating.matingDate,
        method: mating.method,
        notes: mating.notes,
        createdAt: mating.createdAt.toISOString(),
        updatedAt: mating.updatedAt.toISOString(),
      })),
      offspring: cycle.offspring.map((link) => ({
        id: link.id,
        animalId: link.animalId,
        createdAt: link.createdAt.toISOString(),
        updatedAt: link.updatedAt.toISOString(),
      })),
      createdAt: cycle.createdAt.toISOString(),
      updatedAt: cycle.updatedAt.toISOString(),
    };
  }

  static toPageResponse(page: IBreedingPageResult): IBreedingPageResponseDto {
    return {
      cycles: page.cycles.map(BreedingDtoMapper.toResponse),
      total: page.total,
    };
  }
  static toOffspringResponse(result: IOffspringResult): IOffspringResponseDto {
    return {
      cycle: BreedingDtoMapper.toResponse(result.cycle),
      animal: AnimalDtoMapper.toResponse(result.animal),
    };
  }
  static toAssessmentResponse(
    result: IPedigreeAssessment,
  ): IAssessmentResponseDto {
    return {
      coi: result.coi,
      riskLevel: result.riskLevel,
      relationship: result.relationship,
      commonAncestorIds: [...result.commonAncestorIds],
      generationsAnalyzed: result.generationsAnalyzed,
      incomplete: result.incomplete,
    };
  }
}
