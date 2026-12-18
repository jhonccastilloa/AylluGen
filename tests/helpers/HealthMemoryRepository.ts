import type { HealthEntity } from "@ayllugen/core/health/domain/entities/HealthEntity";
import type { IAnimalSummary } from "@ayllugen/core/animal/domain/ports/AnimalReader";
import type {
  IHealthQuery,
  IHealthRepository,
} from "@ayllugen/core/health/domain/ports/HealthRepository";
import type { IHealthPageResult } from "@ayllugen/core/health/application/results/HealthPageResult";

export class HealthMemoryRepository implements IHealthRepository {
  constructor(
    readonly animals: ReadonlyMap<string, IAnimalSummary>,
    readonly records = new Map<string, HealthEntity>(),
  ) {}

  async findById(userId: string, id: string): Promise<HealthEntity | null> {
    const record = this.records.get(id);
    return record?.userId === userId ? record : null;
  }

  async list(userId: string, query: IHealthQuery): Promise<IHealthPageResult> {
    const inRange = (
      date: string | null,
      from?: string,
      to?: string,
    ): boolean =>
      (from === undefined || (date !== null && date >= from)) &&
      (to === undefined || (date !== null && date <= to));
    const found = [...this.records.values()]
      .filter((record) => {
        const animal = this.animals.get(record.animalId);
        return (
          record.userId === userId &&
          animal?.userId === userId &&
          (query.animalId === undefined ||
            record.animalId === query.animalId) &&
          (query.type === undefined || record.type === query.type) &&
          (query.status === undefined || record.status === query.status) &&
          (!query.activeAnimalsOnly || animal.status === "ACTIVE") &&
          inRange(
            record.scheduledDate,
            query.scheduledFrom,
            query.scheduledTo,
          ) &&
          inRange(record.performedDate, query.performedFrom, query.performedTo)
        );
      })
      .sort((left, right) => {
        const order =
          query.orderBy === "CREATED_AT_DESC"
            ? right.createdAt.getTime() - left.createdAt.getTime()
            : (left.scheduledDate ?? "").localeCompare(
                right.scheduledDate ?? "",
              );
        return order || left.id.localeCompare(right.id);
      });
    return {
      records: found
        .slice(query.offset, query.offset + query.limit)
        .map((record) => ({
          record,
          animal: this.animals.get(record.animalId)!,
        })),
      total: found.length,
    };
  }

  async create(record: HealthEntity): Promise<HealthEntity> {
    this.records.set(record.id, record);
    return record;
  }

  async update(record: HealthEntity): Promise<HealthEntity> {
    this.records.set(record.id, record);
    return record;
  }

  async delete(userId: string, id: string): Promise<void> {
    if (await this.findById(userId, id)) this.records.delete(id);
  }
}
