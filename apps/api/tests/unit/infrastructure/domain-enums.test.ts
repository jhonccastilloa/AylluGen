import {
  ANIMAL_SEXES,
  ANIMAL_STATUSES,
} from "@ayllugen/core/animal/domain/constants/AnimalConstants";
import {
  HEALTH_STATUSES,
  HEALTH_TYPES,
} from "@ayllugen/core/health/domain/constants/HealthConstants";
import {
  BREEDING_STATUSES,
  MATING_METHODS,
} from "@ayllugen/core/breeding/domain/constants/BreedingConstants";
import {
  AnimalStatus,
  BreedingStatus,
  MatingMethod,
  HealthStatus,
  HealthType,
  Sex,
} from "../../../src/infrastructure/database/prisma/generated/enums";

describe("Domain values and generated Prisma enums", () => {
  test.each([
    {
      name: "BreedingStatus",
      domain: BREEDING_STATUSES,
      prisma: BreedingStatus,
    },
    { name: "MatingMethod", domain: MATING_METHODS, prisma: MatingMethod },
    { name: "Sex", domain: ANIMAL_SEXES, prisma: Sex },
    { name: "AnimalStatus", domain: ANIMAL_STATUSES, prisma: AnimalStatus },
    { name: "HealthType", domain: HEALTH_TYPES, prisma: HealthType },
    { name: "HealthStatus", domain: HEALTH_STATUSES, prisma: HealthStatus },
  ])("$name accepts the same values in both layers", ({ domain, prisma }) => {
    expect([...domain].sort()).toEqual(Object.values(prisma).sort());
  });
});
