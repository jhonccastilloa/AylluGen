export const ANIMAL_SEXES = ["MALE", "FEMALE"] as const;
export type AnimalSex = (typeof ANIMAL_SEXES)[number];

export const ANIMAL_STATUSES = ["ACTIVE", "SOLD", "DECEASED"] as const;
export type AnimalStatus = (typeof ANIMAL_STATUSES)[number];

export const ANIMAL_IDENTIFIER_MAX_LENGTH = 50;
