import type {
  PullSyncUseCase,
  PushSyncUseCase,
} from "@ayllugen/core/sync/application/use-cases/index";
import { ok, noContent } from "@presentation/http/HttpResult";
import type { HttpResult } from "@presentation/http/HttpResult";
import type { ISyncPullResponseDto } from "./syncDto";
import { SyncDtoMapper } from "./SyncDtoMapper";
import { syncPullRequestSchema, syncPushRequestSchema } from "./syncSchema";

interface ISyncUseCases {
  pullSyncUseCase: PullSyncUseCase;
  pushSyncUseCase: PushSyncUseCase;
}

export class SyncController {
  constructor(private readonly useCases: ISyncUseCases) {}

  async pull(
    userId: string,
    body: unknown,
  ): Promise<HttpResult<ISyncPullResponseDto>> {
    const { lastPulledAt } = syncPullRequestSchema.parse(body);
    const result = await this.useCases.pullSyncUseCase.execute({
      userId,
      lastPulledAt,
    });
    return ok(SyncDtoMapper.toResponse(result));
  }

  async push(userId: string, body: unknown): Promise<HttpResult<null>> {
    const request = syncPushRequestSchema.parse(body);
    await this.useCases.pushSyncUseCase.execute(
      SyncDtoMapper.toPushInput(userId, request),
    );
    return noContent();
  }
}
