import { isValidPagination } from "../../../shared/pagination/Pagination";
import {
  HEALTH_STATUSES,
  HEALTH_TYPES,
} from "../../domain/constants/HealthConstants";
import { HealthError } from "../../domain/errors/HealthError";
import type { IHealthQuery } from "../../domain/ports/HealthRepository";
import { validateHealthDate } from "../../domain/services/HealthDate";

export class HealthQueryValidator {
  static validate(query: IHealthQuery): void {
    if (
      !isValidPagination(query) ||
      (query.animalId !== undefined && !query.animalId.trim()) ||
      (query.type !== undefined && !HEALTH_TYPES.includes(query.type)) ||
      (query.status !== undefined && !HEALTH_STATUSES.includes(query.status))
    ) {
      throw new HealthError(
        "HEALTH_INVALID",
        "Los filtros o la paginación son inválidos.",
      );
    }
    for (const [from, to] of [
      [query.scheduledFrom, query.scheduledTo],
      [query.performedFrom, query.performedTo],
    ]) {
      if (from !== undefined) validateHealthDate(from);
      if (to !== undefined) validateHealthDate(to);
      if (from !== undefined && to !== undefined && from > to) {
        throw new HealthError(
          "HEALTH_INVALID_DATES",
          "El inicio del intervalo no puede ser posterior al final.",
        );
      }
    }
  }
}
