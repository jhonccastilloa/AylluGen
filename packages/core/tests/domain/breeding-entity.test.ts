import { BreedingEntity } from "@ayllugen/core/breeding/domain/entities/BreedingEntity";
import type { IBreedingProps } from "@ayllugen/core/breeding/domain/entities/BreedingEntity";
import { BreedingOffspringEntity } from "@ayllugen/core/breeding/domain/entities/BreedingOffspringEntity";
import { MatingEntity } from "@ayllugen/core/breeding/domain/entities/MatingEntity";
import { BreedingError } from "@ayllugen/core/breeding/domain/errors/BreedingError";

const day = "2024-03-01";
function data() {
  const now = new Date("2024-03-01T00:00:00Z");
  const event = { breedingId: "cycle", createdAt: now, updatedAt: now };
  const matings = [
    MatingEntity.create(
      {
        ...event,
        id: "event",
        method: null,
        matingDate: "2023-10-30",
        notes: null,
      },
      day,
    ),
  ];
  const offspring = [
    BreedingOffspringEntity.create({
      ...event,
      id: "link",
      animalId: "animal",
    }),
  ];
  const props: IBreedingProps = {
    id: "cycle",
    userId: "owner",
    femaleId: "mother",
    maleId: null,
    status: "DELIVERED",
    matings,
    offspring,
    confirmationDate: null,
    confirmationNotes: null,
    expectedDeliveryDate: null,
    outcomeDate: day,
    outcomeNotes: " nota ",
    liveBirths: 2,
    stillbirths: 0,
    createdAt: now,
    updatedAt: now,
  };
  return { props, matings, offspring, now };
}

describe("Breeding entity invariants", () => {
  test("limits trimmed notes to 2000 characters independently for mating, confirmation and outcome", () => {
    const { props, now } = data();
    const max = "a".repeat(2000);
    const over = max + "b";
    const mating = {
      id: "m",
      breedingId: props.id,
      matingDate: "2023-10-30",
      method: null,
      createdAt: now,
      updatedAt: now,
    };
    expect(
      MatingEntity.create({ ...mating, notes: ` ${max} ` }, day).notes,
    ).toBe(max);
    expect(() => MatingEntity.create({ ...mating, notes: over }, day)).toThrow(
      BreedingError,
    );
    const confirmed = {
      ...props,
      confirmationDate: "2024-01-01",
      confirmationNotes: ` ${max} `,
      outcomeNotes: ` ${max} `,
    };
    expect(BreedingEntity.create(confirmed, day)).toMatchObject({
      confirmationNotes: max,
      outcomeNotes: max,
    });
    for (const key of ["confirmationNotes", "outcomeNotes"]) {
      expect(() =>
        BreedingEntity.create({ ...confirmed, [key]: over }, day),
      ).toThrow(BreedingError);
    }
  });

  test("copies collections and timestamps while restore preserves stored values", () => {
    const { props, now, matings, offspring } = data();
    const cycle = BreedingEntity.create(props, day);
    const restored = BreedingEntity.restore(props);
    props.maleId = "changed";
    matings.length = 0;
    offspring.length = 0;
    now.setTime(0);
    expect(cycle.outcomeNotes).toBe("nota");
    expect(restored.outcomeNotes).toBe(" nota ");
    const rebuilt = BreedingEntity.create(restored, day);
    expect(rebuilt.outcomeNotes).toBe("nota");
    expect(MatingEntity.create(rebuilt.matings[0], day).matingDate).toBe(
      "2023-10-30",
    );
    for (const c of [cycle, restored, rebuilt]) {
      expect(c.maleId).toBeNull();
      expect(c.matings).toHaveLength(1);
      expect(c.offspring).toHaveLength(1);
      expect(Object.isFrozen(c.offspring)).toBe(true);
      expect(Object.isFrozen(c.matings)).toBe(true);
      for (const record of [c, c.matings[0], c.offspring[0]]) {
        record.createdAt.setTime(0);
        record.updatedAt.setTime(0);
        expect(record.createdAt).toEqual(new Date(day));
        expect(record.updatedAt).toEqual(new Date(day));
      }
    }
  });
  test.each<Partial<IBreedingProps>>([
    { id: " " },
    { status: "MATED" },
    { outcomeDate: null },
    { outcomeDate: "2024-03-02" },
    { outcomeDate: "2023-02-29" },
    { outcomeDate: "2023-10-30" },
    { confirmationNotes: "orphan" },
    { expectedDeliveryDate: "2024-02-10" },
    { confirmationDate: "2024-02-01", expectedDeliveryDate: "2024-02-01" },
    { confirmationDate: "2023-09-01" },
    { outcomeNotes: "  " },
    { createdAt: new Date(NaN) },
  ])("rejects inconsistent fields %p", (changes) => {
    expect(() =>
      BreedingEntity.create({ ...data().props, ...changes }, day),
    ).toThrow(BreedingError);
  });
  test("rejects duplicated animal IDs even with distinct link IDs", () => {
    const { props, offspring, now } = data();
    offspring.push(
      BreedingOffspringEntity.create({
        id: "other",
        animalId: "animal",
        breedingId: "cycle",
        createdAt: now,
        updatedAt: now,
      }),
    );
    expect(() => BreedingEntity.create(props, day)).toThrow(BreedingError);
  });
});
