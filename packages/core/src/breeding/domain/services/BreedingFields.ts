import { isCalendarDate } from "../../../shared/dates/isCalendarDate";
import { BREEDING_NOTES_MAX_LENGTH } from "../constants/BreedingConstants";
import { BreedingError } from "../errors/BreedingError";

export interface IBreedingRecord {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

export function validateRecord(
  record: IBreedingRecord,
  ...ids: string[]
): void {
  if (
    [record.id, ...ids].some((id) => typeof id !== "string" || !id.trim()) ||
    [record.createdAt, record.updatedAt].some(
      (date) => !(date instanceof Date) || !Number.isFinite(date.getTime()),
    )
  ) {
    throw new BreedingError(
      "BREEDING_INVALID",
      "Identificadores o marcas de tiempo inválidos.",
    );
  }
}

export function validateEventDate(date: string, today: string): void {
  if (!isCalendarDate(date) || date > today)
    throw new BreedingError(
      "BREEDING_INVALID_DATES",
      "La fecha del evento debe ser válida y no futura.",
    );
}

export function normalizeNotes(value: string | null): string | null {
  if (value === null) return null;
  const notes = typeof value === "string" ? value.trim() : "";
  if (!notes || notes.length > BREEDING_NOTES_MAX_LENGTH)
    throw new BreedingError(
      "BREEDING_INVALID",
      `Las observaciones deben tener entre 1 y ${BREEDING_NOTES_MAX_LENGTH} caracteres.`,
    );
  return notes;
}
