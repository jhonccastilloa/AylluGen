export const HEALTH_TYPES = [
  "VACCINATION",
  "DEWORMING",
  "CHECKUP",
  "TREATMENT",
  "SHEARING",
] as const;
export type HealthType = (typeof HEALTH_TYPES)[number];

export const HEALTH_STATUSES = ["SCHEDULED", "COMPLETED", "CANCELLED"] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export const HEALTH_TITLE_MAX_LENGTH = 150;
export const HEALTH_NOTES_MAX_LENGTH = 2000;
export const HEALTH_CANCELLATION_REASON_MAX_LENGTH = 500;
