import type {
  CreateBreedingUseCase,
  UpdateBreedingUseCase,
  DeleteBreedingUseCase,
  GetBreedingUseCase,
  ListBreedingUseCase,
  ListUpcomingDeliveriesUseCase,
  AddMatingUseCase,
  UpdateMatingUseCase,
  ConfirmPregnancyUseCase,
  ConfirmNotPregnantUseCase,
  RecordPregnancyLossUseCase,
  RecordDeliveryUseCase,
  CreateOffspringUseCase,
  LinkOffspringUseCase,
  UnlinkOffspringUseCase,
  EvaluateCrossUseCase,
  GetAnimalInbreedingUseCase,
} from "@ayllugen/core/breeding/application/use-cases/index";
import {
  created,
  ok,
  noContent,
} from "../../../../presentation/http/HttpResult";
import type { HttpResult } from "../../../../presentation/http/HttpResult";
import type {
  IBreedingResponseDto,
  IBreedingPageResponseDto,
  IOffspringResponseDto,
  IAssessmentResponseDto,
} from "./breedingDto";
import { BreedingDtoMapper } from "./BreedingDtoMapper";
import {
  breedingParamsSchema,
  matingParamsSchema,
  offspringParamsSchema,
  inbreedingParamsSchema,
  createBreedingSchema,
  updateBreedingSchema,
  breedingQuerySchema,
  upcomingDeliveriesQuerySchema,
  addMatingSchema,
  updateMatingSchema,
  confirmPregnancySchema,
  outcomeSchema,
  recordDeliverySchema,
  createOffspringSchema,
  linkOffspringSchema,
  evaluateCrossSchema,
} from "./breedingSchema";

interface IBreedingUseCases {
  createBreedingUseCase: CreateBreedingUseCase;
  updateBreedingUseCase: UpdateBreedingUseCase;
  deleteBreedingUseCase: DeleteBreedingUseCase;
  getBreedingUseCase: GetBreedingUseCase;
  listBreedingUseCase: ListBreedingUseCase;
  listUpcomingDeliveriesUseCase: ListUpcomingDeliveriesUseCase;
  addMatingUseCase: AddMatingUseCase;
  updateMatingUseCase: UpdateMatingUseCase;
  confirmPregnancyUseCase: ConfirmPregnancyUseCase;
  confirmNotPregnantUseCase: ConfirmNotPregnantUseCase;
  recordPregnancyLossUseCase: RecordPregnancyLossUseCase;
  recordDeliveryUseCase: RecordDeliveryUseCase;
  createOffspringUseCase: CreateOffspringUseCase;
  linkOffspringUseCase: LinkOffspringUseCase;
  unlinkOffspringUseCase: UnlinkOffspringUseCase;
  evaluateCrossUseCase: EvaluateCrossUseCase;
  getAnimalInbreedingUseCase: GetAnimalInbreedingUseCase;
}

type CycleResponse = Promise<HttpResult<IBreedingResponseDto>>;
function cycleId(params: unknown): string {
  return breedingParamsSchema.parse(params).breedingId;
}

export class BreedingController {
  constructor(private readonly useCases: IBreedingUseCases) {}

  async createBreeding(userId: string, body: unknown): CycleResponse {
    const cycle = await this.useCases.createBreedingUseCase.execute({
      ...createBreedingSchema.parse(body),
      userId,
    });
    return created(BreedingDtoMapper.toResponse(cycle));
  }
  async getBreeding(userId: string, params: unknown): CycleResponse {
    const cycle = await this.useCases.getBreedingUseCase.execute(
      userId,
      cycleId(params),
    );
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async updateBreeding(
    userId: string,
    params: unknown,
    body: unknown,
  ): CycleResponse {
    const cycle = await this.useCases.updateBreedingUseCase.execute({
      ...updateBreedingSchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async deleteBreeding(
    userId: string,
    params: unknown,
  ): Promise<HttpResult<null>> {
    await this.useCases.deleteBreedingUseCase.execute(userId, cycleId(params));
    return noContent();
  }
  async listBreeding(
    userId: string,
    query: unknown,
  ): Promise<HttpResult<IBreedingPageResponseDto>> {
    const page = await this.useCases.listBreedingUseCase.execute({
      ...breedingQuerySchema.parse(query),
      userId,
    });
    return ok(BreedingDtoMapper.toPageResponse(page));
  }
  async listUpcoming(
    userId: string,
    query: unknown,
  ): Promise<HttpResult<IBreedingPageResponseDto>> {
    const page = await this.useCases.listUpcomingDeliveriesUseCase.execute({
      ...upcomingDeliveriesQuerySchema.parse(query),
      userId,
    });
    return ok(BreedingDtoMapper.toPageResponse(page));
  }
  async addMating(
    userId: string,
    params: unknown,
    body: unknown,
  ): CycleResponse {
    const cycle = await this.useCases.addMatingUseCase.execute({
      ...addMatingSchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return created(BreedingDtoMapper.toResponse(cycle));
  }
  async updateMating(
    userId: string,
    params: unknown,
    body: unknown,
  ): CycleResponse {
    const { breedingId, matingId } = matingParamsSchema.parse(params);
    const cycle = await this.useCases.updateMatingUseCase.execute({
      ...updateMatingSchema.parse(body),
      userId,
      id: breedingId,
      matingId,
    });
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async confirmPregnancy(
    userId: string,
    params: unknown,
    body: unknown,
  ): CycleResponse {
    const cycle = await this.useCases.confirmPregnancyUseCase.execute({
      ...confirmPregnancySchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async confirmNotPregnant(
    userId: string,
    params: unknown,
    body: unknown,
  ): CycleResponse {
    const cycle = await this.useCases.confirmNotPregnantUseCase.execute({
      ...outcomeSchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async recordLoss(
    userId: string,
    params: unknown,
    body: unknown,
  ): CycleResponse {
    const cycle = await this.useCases.recordPregnancyLossUseCase.execute({
      ...outcomeSchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async recordDelivery(
    userId: string,
    params: unknown,
    body: unknown,
  ): CycleResponse {
    const cycle = await this.useCases.recordDeliveryUseCase.execute({
      ...recordDeliverySchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async createOffspring(
    userId: string,
    params: unknown,
    body: unknown,
  ): Promise<HttpResult<IOffspringResponseDto>> {
    const result = await this.useCases.createOffspringUseCase.execute({
      ...createOffspringSchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return created(BreedingDtoMapper.toOffspringResponse(result));
  }
  async linkOffspring(
    userId: string,
    params: unknown,
    body: unknown,
  ): Promise<HttpResult<IOffspringResponseDto>> {
    const result = await this.useCases.linkOffspringUseCase.execute({
      ...linkOffspringSchema.parse(body),
      userId,
      id: cycleId(params),
    });
    return created(BreedingDtoMapper.toOffspringResponse(result));
  }
  async unlinkOffspring(userId: string, params: unknown): CycleResponse {
    const { breedingId, linkId } = offspringParamsSchema.parse(params);
    const cycle = await this.useCases.unlinkOffspringUseCase.execute({
      userId,
      id: breedingId,
      linkId,
    });
    return ok(BreedingDtoMapper.toResponse(cycle));
  }
  async evaluateCross(
    userId: string,
    body: unknown,
  ): Promise<HttpResult<IAssessmentResponseDto>> {
    const result = await this.useCases.evaluateCrossUseCase.execute({
      ...evaluateCrossSchema.parse(body),
      userId,
    });
    return ok(BreedingDtoMapper.toAssessmentResponse(result));
  }
  async getAnimalInbreeding(
    userId: string,
    params: unknown,
  ): Promise<HttpResult<IAssessmentResponseDto>> {
    const { animalId } = inbreedingParamsSchema.parse(params);
    const result = await this.useCases.getAnimalInbreedingUseCase.execute(
      userId,
      animalId,
    );
    return ok(BreedingDtoMapper.toAssessmentResponse(result));
  }
}
