export const BREEDING_STATUSES = [
  "MATED",
  "PREGNANT",
  "NOT_PREGNANT",
  "PREGNANCY_LOSS",
  "DELIVERED",
] as const;
export type BreedingStatus = (typeof BREEDING_STATUSES)[number];

export const MATING_METHODS = ["NATURAL", "ARTIFICIAL_INSEMINATION"] as const;
export type MatingMethod = (typeof MATING_METHODS)[number];

export const MAX_BIRTH_COUNT = 2_147_483_647;
export const BREEDING_NOTES_MAX_LENGTH = 2000;

export const BREEDING_RISK_LEVELS = [
  "UNKNOWN",
  "LOW",
  "MODERATE",
  "HIGH",
] as const;
export type BreedingRiskLevel = (typeof BREEDING_RISK_LEVELS)[number];
export const PEDIGREE_RELATIONSHIPS = [
  "PARENT_OFFSPRING",
  "DIRECT_ANCESTOR",
  "FULL_SIBLINGS",
  "HALF_SIBLINGS",
  "SHARED_PARENT",
  "FIRST_COUSINS",
  "SHARED_ANCESTOR",
  "NONE_DETECTED",
  "INSUFFICIENT_DATA",
] as const;
export type Relationship = (typeof PEDIGREE_RELATIONSHIPS)[number];
export const PEDIGREE_MAX_GENERATIONS = 5;
export const PEDIGREE_MIN_COMPLETE_GENERATIONS = 2;
export const MODERATE_COI = 0.0625;
export const HIGH_COI = 0.125;
