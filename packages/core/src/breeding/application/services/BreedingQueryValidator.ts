import { isCalendarDate } from "../../../shared/dates/isCalendarDate";
import { isValidPagination } from "../../../shared/pagination/Pagination";
import { BREEDING_STATUSES } from "../../domain/constants/BreedingConstants";
import { BreedingError } from "../../domain/errors/BreedingError";
import type { IBreedingQuery } from "../../domain/ports/BreedingRepository";

export class BreedingQueryValidator {
  static validate(query: IBreedingQuery): void {
    if (
      !isValidPagination(query) ||
      (query.status !== undefined &&
        !BREEDING_STATUSES.includes(query.status)) ||
      [query.animalId, query.femaleId, query.maleId, query.speciesId].some(
        (id) => id !== undefined && !id.trim(),
      )
    ) {
      throw new BreedingError(
        "BREEDING_INVALID",
        "Filtros o paginación inválidos.",
      );
    }
    for (const [from, to] of [
      [query.startFrom, query.startTo],
      [query.expectedFrom, query.expectedTo],
    ]) {
      if (
        (from !== undefined && !isCalendarDate(from)) ||
        (to !== undefined && !isCalendarDate(to)) ||
        (from && to && from > to)
      )
        throw new BreedingError(
          "BREEDING_INVALID_DATES",
          "Rango de fechas inválido.",
        );
    }
  }
}
