import { isCalendarDate } from "../../../shared/dates/isCalendarDate";
import { HealthError } from "../errors/HealthError";

export function validateHealthDate(date: string): void {
  if (!isCalendarDate(date)) {
    throw new HealthError(
      "HEALTH_INVALID_DATES",
      "Las fechas deben ser fechas de calendario válidas (YYYY-MM-DD).",
    );
  }
}
