import { AnimalEntity } from "@ayllugen/core/animal/domain/entities/AnimalEntity";
import type { IAnimalSummary } from "@ayllugen/core/animal/domain/ports/AnimalReader";

// Accepts entities as well as plain summaries without spreading private props.
export function animalFixture(
  animal: IAnimalSummary,
  changes: Partial<IAnimalSummary> = {},
): AnimalEntity {
  return AnimalEntity.restore({
    id: animal.id,
    userId: animal.userId,
    code: animal.code,
    crotal: animal.crotal,
    status: animal.status,
    birthDate: animal.birthDate,
    exitDate: animal.exitDate,
    speciesId: "species",
    sex: "FEMALE",
    fatherId: null,
    motherId: null,
    createdAt: new Date("2020-01-01T00:00:00Z"),
    updatedAt: new Date("2020-01-01T00:00:00Z"),
    ...changes,
  });
}
