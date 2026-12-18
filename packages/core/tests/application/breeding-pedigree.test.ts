import type { IPedigreeAnimal } from "@ayllugen/core/animal/domain/ports/PedigreeReader";
import {
  EvaluateCrossUseCase,
  GetAnimalInbreedingUseCase,
} from "@ayllugen/core/breeding/application/use-cases/index";

const userId = "owner";
const pair = { userId, maleId: "M", femaleId: "F" };
function node(
  id: string,
  sex: IPedigreeAnimal["sex"],
  fatherId: string | null = null,
  motherId: string | null = null,
): IPedigreeAnimal {
  return { id, sex, userId, speciesId: "s", fatherId, motherId };
}
function assess(...nodes: IPedigreeAnimal[]) {
  return new EvaluateCrossUseCase({ loadPedigree: async () => nodes }).execute(
    pair,
  );
}

function tree(
  id: string,
  sex: IPedigreeAnimal["sex"],
  depth: number,
): IPedigreeAnimal[] {
  if (!depth) return [node(id, sex)];
  return [
    node(id, sex, id + "p", id + "m"),
    ...tree(id + "p", "MALE", depth - 1),
    ...tree(id + "m", "FEMALE", depth - 1),
  ];
}

describe("Pedigree-based estimates", () => {
  test("unknown founders are not proof of zero relationship", async () => {
    await expect(
      assess(node("M", "MALE"), node("F", "FEMALE")),
    ).resolves.toMatchObject({
      coi: null,
      riskLevel: "UNKNOWN",
      relationship: "INSUFFICIENT_DATA",
      generationsAnalyzed: 0,
      incomplete: true,
    });
    await expect(
      assess(...tree("M", "MALE", 1), ...tree("F", "FEMALE", 2)),
    ).resolves.toMatchObject({ coi: null, riskLevel: "UNKNOWN" });
    await expect(
      assess(...tree("M", "MALE", 2), ...tree("F", "FEMALE", 2)),
    ).resolves.toMatchObject({
      coi: 0,
      riskLevel: "LOW",
      relationship: "NONE_DETECTED",
      incomplete: true,
    });
  });

  test("limits both branches to five generations even with deeper rows", async () => {
    const nodes = [...tree("M", "MALE", 6), ...tree("F", "FEMALE", 6)].map(
      (a) => (a.id === "Fppppp" ? { ...a, fatherId: "Mpppppp" } : a),
    );
    const loadPedigree = jest.fn().mockResolvedValue(nodes);
    await expect(
      new EvaluateCrossUseCase({ loadPedigree }).execute(pair),
    ).resolves.toMatchObject({
      coi: 0,
      incomplete: false,
      commonAncestorIds: [],
      generationsAnalyzed: 5,
    });
    expect(loadPedigree).toHaveBeenCalledWith(userId, ["M", "F"], 5);
  });

  test("a fifth-generation ancestor in the proposed pair is beyond the child's five-generation pedigree", async () => {
    const parents = [...tree("M", "MALE", 5), ...tree("F", "FEMALE", 5)].map(
      (animal) =>
        animal.id === "Fpppp" ? { ...animal, fatherId: "Mppppp" } : animal,
    );
    await expect(assess(...parents)).resolves.toMatchObject({
      coi: 1 / 2048,
      riskLevel: "LOW",
      relationship: "SHARED_ANCESTOR",
      commonAncestorIds: ["Mppppp"],
      generationsAnalyzed: 5,
    });
    const individual = new GetAnimalInbreedingUseCase({
      loadPedigree: async () => [...parents, node("C", "FEMALE", "M", "F")],
    });
    await expect(individual.execute(userId, "C")).resolves.toMatchObject({
      coi: 0,
      relationship: "NONE_DETECTED",
      commonAncestorIds: [],
      generationsAnalyzed: 5,
      incomplete: false,
    });
  });

  test("a maternal grandfather is a direct ancestor despite the same COI as half siblings", async () => {
    await expect(
      assess(
        node("M", "MALE"),
        node("D", "FEMALE", "M"),
        node("F", "FEMALE", null, "D"),
      ),
    ).resolves.toMatchObject({
      coi: 0.125,
      riskLevel: "HIGH",
      relationship: "DIRECT_ANCESTOR",
      commonAncestorIds: ["M"],
      incomplete: true,
    });
  });

  test("reports proven parentage despite missing grandparents and never double-counts the parent's ancestors", async () => {
    await expect(
      assess(node("F", "FEMALE", "M"), ...tree("M", "MALE", 2)),
    ).resolves.toMatchObject({
      coi: 0.25,
      riskLevel: "HIGH",
      relationship: "PARENT_OFFSPRING",
      incomplete: true,
    });
  });

  test("a shared parent does not prove half-sibling status if the other one is missing", async () => {
    const father = node("P", "MALE");
    await expect(
      assess(node("M", "MALE", "P"), node("F", "FEMALE", "P"), father),
    ).resolves.toMatchObject({
      coi: 0.125,
      riskLevel: "HIGH",
      relationship: "SHARED_PARENT",
      commonAncestorIds: ["P"],
      incomplete: true,
    });
    await expect(
      assess(
        node("M", "MALE", "P", "A"),
        node("F", "FEMALE", "P", "B"),
        father,
        node("A", "FEMALE"),
        node("B", "FEMALE"),
      ),
    ).resolves.toMatchObject({ coi: 0.125, relationship: "HALF_SIBLINGS" });
  });

  test("full siblings and first cousins have distinct relationships and exact risk thresholds", async () => {
    const grandparents = [node("P", "MALE"), node("D", "FEMALE")];
    const siblings = [
      node("M", "MALE", "P", "D"),
      node("F", "FEMALE", "P", "D"),
      ...grandparents,
    ];
    await expect(assess(...siblings)).resolves.toMatchObject({
      coi: 0.25,
      relationship: "FULL_SIBLINGS",
    });
    await expect(
      assess(
        node("M", "MALE", "A"),
        node("F", "FEMALE", null, "B"),
        node("A", "MALE", "P", "D"),
        node("B", "FEMALE", "P", "D"),
        ...grandparents,
      ),
    ).resolves.toMatchObject({
      coi: 0.0625,
      riskLevel: "MODERATE",
      relationship: "FIRST_COUSINS",
      commonAncestorIds: ["D", "P"],
    });
  });

  test("includes inherited inbreeding once for independent paths through an inbred parent", async () => {
    const family = [
      node("M", "MALE", "S"),
      node("F", "FEMALE", "S"),
      node("S", "MALE", "A", "B"),
      node("A", "MALE", "P", "D"),
      node("B", "FEMALE", "P", "D"),
      node("P", "MALE"),
      node("D", "FEMALE"),
    ];
    await expect(assess(...family)).resolves.toMatchObject({ coi: 0.15625 });
    const individual = new GetAnimalInbreedingUseCase({
      loadPedigree: async () => [...family, node("C", "MALE", "M", "F")],
    });
    await expect(individual.execute(userId, "C")).resolves.toMatchObject({
      coi: 0.15625,
      generationsAnalyzed: 4,
    });
    await expect(individual.execute(userId, "M")).resolves.toMatchObject({
      coi: null,
      riskLevel: "UNKNOWN",
    });
  });

  test("rejects foreign animals, incompatible species and cyclic genealogies", async () => {
    const male = node("M", "MALE");
    const female = node("F", "FEMALE");
    await expect(
      assess(male, { ...female, userId: "another" }),
    ).rejects.toMatchObject({ code: "BREEDING_ANIMAL_NOT_FOUND" });
    await expect(
      assess(male, { ...female, speciesId: "other" }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_ANIMALS" });
    await expect(
      assess({ ...male, fatherId: "M" }, female),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_ANIMALS" });
  });
});
