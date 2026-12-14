import type {
  CreateHealthUseCase,
  UpdateHealthUseCase,
  CompleteHealthUseCase,
  CancelHealthUseCase,
  DeleteHealthUseCase,
  GetHealthUseCase,
  ListHealthUseCase,
  ListUpcomingHealthUseCase,
} from "@ayllugen/core/health/application/use-cases/index";
import {
  created,
  ok,
  noContent,
} from "../../../../presentation/http/HttpResult";
import type { HttpResult } from "../../../../presentation/http/HttpResult";
import type { IHealthResponseDto, IHealthPageResponseDto } from "./healthDto";
import { HealthDtoMapper } from "./HealthDtoMapper";
import {
  healthIdSchema,
  createHealthSchema,
  updateHealthSchema,
  completeHealthSchema,
  cancelHealthSchema,
  healthQuerySchema,
  healthUpcomingQuerySchema,
} from "./healthSchema";

interface IHealthUseCases {
  createHealthUseCase: CreateHealthUseCase;
  updateHealthUseCase: UpdateHealthUseCase;
  completeHealthUseCase: CompleteHealthUseCase;
  cancelHealthUseCase: CancelHealthUseCase;
  deleteHealthUseCase: DeleteHealthUseCase;
  getHealthUseCase: GetHealthUseCase;
  listHealthUseCase: ListHealthUseCase;
  listUpcomingHealthUseCase: ListUpcomingHealthUseCase;
}

export class HealthController {
  constructor(private readonly useCases: IHealthUseCases) {}

  async createHealth(
    userId: string,
    body: unknown,
  ): Promise<HttpResult<IHealthResponseDto>> {
    const input = createHealthSchema.parse(body);
    const result = await this.useCases.createHealthUseCase.execute({
      ...input,
      userId,
    });
    return created(HealthDtoMapper.toResponse(result));
  }

  async updateHealth(
    userId: string,
    id: unknown,
    body: unknown,
  ): Promise<HttpResult<IHealthResponseDto>> {
    const healthId = healthIdSchema.parse(id);
    const input = updateHealthSchema.parse(body);
    const result = await this.useCases.updateHealthUseCase.execute({
      ...input,
      userId,
      id: healthId,
    });
    return ok(HealthDtoMapper.toResponse(result));
  }

  async completeHealth(
    userId: string,
    id: unknown,
    body: unknown,
  ): Promise<HttpResult<IHealthResponseDto>> {
    const healthId = healthIdSchema.parse(id);
    const input = completeHealthSchema.parse(body);
    const result = await this.useCases.completeHealthUseCase.execute({
      ...input,
      userId,
      id: healthId,
    });
    return ok(HealthDtoMapper.toResponse(result));
  }

  async cancelHealth(
    userId: string,
    id: unknown,
    body: unknown,
  ): Promise<HttpResult<IHealthResponseDto>> {
    const healthId = healthIdSchema.parse(id);
    const input = cancelHealthSchema.parse(body);
    const result = await this.useCases.cancelHealthUseCase.execute({
      ...input,
      userId,
      id: healthId,
    });
    return ok(HealthDtoMapper.toResponse(result));
  }

  async getHealth(
    userId: string,
    id: unknown,
  ): Promise<HttpResult<IHealthResponseDto>> {
    const healthId = healthIdSchema.parse(id);
    const result = await this.useCases.getHealthUseCase.execute(
      userId,
      healthId,
    );
    return ok(HealthDtoMapper.toResponse(result));
  }

  async listHealth(
    userId: string,
    query: unknown,
  ): Promise<HttpResult<IHealthPageResponseDto>> {
    const input = healthQuerySchema.parse(query);
    const result = await this.useCases.listHealthUseCase.execute({
      ...input,
      userId,
    });
    return ok(HealthDtoMapper.toPageResponse(result));
  }

  async listUpcoming(
    userId: string,
    query: unknown,
  ): Promise<HttpResult<IHealthPageResponseDto>> {
    const input = healthUpcomingQuerySchema.parse(query);
    const result = await this.useCases.listUpcomingHealthUseCase.execute({
      ...input,
      userId,
    });
    return ok(HealthDtoMapper.toPageResponse(result));
  }

  async deleteHealth(userId: string, id: unknown): Promise<HttpResult<null>> {
    const healthId = healthIdSchema.parse(id);
    await this.useCases.deleteHealthUseCase.execute(userId, healthId);
    return noContent();
  }
}
