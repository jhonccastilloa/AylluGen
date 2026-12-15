import type { IPedigreeAnimal } from "../../../animal/domain/ports/PedigreeReader";
import {
  HIGH_COI,
  MODERATE_COI,
  PEDIGREE_MAX_GENERATIONS,
  PEDIGREE_MIN_COMPLETE_GENERATIONS,
} from "../constants/BreedingConstants";
import type {
  BreedingRiskLevel,
  Relationship,
} from "../constants/BreedingConstants";
import { BreedingError } from "../errors/BreedingError";

export type { Relationship } from "../constants/BreedingConstants";

export interface IPedigreeAssessment {
  // Unit interval, not a percentage. Null means that no reliable estimate is available.
  coi: number | null;
  riskLevel: BreedingRiskLevel;
  relationship: Relationship;
  commonAncestorIds: string[];
  generationsAnalyzed: number;
  incomplete: boolean;
}

interface ILineage {
  paths: Map<string, string[][]>;
  depth: number;
  complete: number;
}

function risk(coi: number | null): BreedingRiskLevel {
  if (coi === null) return "UNKNOWN";
  if (coi >= HIGH_COI) return "HIGH";
  return coi >= MODERATE_COI ? "MODERATE" : "LOW";
}

function relationship(
  left: IPedigreeAnimal,
  right: IPedigreeAnimal,
  a: ILineage,
  b: ILineage,
  common: string[],
): Relationship {
  const parents = [left.fatherId, left.motherId];
  const others = [right.fatherId, right.motherId];
  if (parents.includes(right.id) || others.includes(left.id))
    return "PARENT_OFFSPRING";
  if (a.paths.has(right.id) || b.paths.has(left.id)) return "DIRECT_ANCESTOR";
  const shared = parents.filter((id) => id !== null && others.includes(id));
  if (shared.length === 2) return "FULL_SIBLINGS";
  if (shared.length === 1)
    return parents.includes(null) || others.includes(null)
      ? "SHARED_PARENT"
      : "HALF_SIBLINGS";
  if (
    common.some(
      (id) =>
        a.paths.get(id)?.some((p) => p.length === 2) &&
        b.paths.get(id)?.some((p) => p.length === 2),
    )
  )
    return "FIRST_COUSINS";
  return "SHARED_ANCESTOR";
}

// Paths contain the nodes before the ancestor, including the root. The empty
// path lets an animal itself contribute when it is an ancestor of its mate.
export class Pedigree {
  private readonly nodes: ReadonlyMap<string, IPedigreeAnimal>;

  constructor(userId: string, animals: readonly IPedigreeAnimal[]) {
    this.nodes = new Map(
      animals.filter((a) => a.userId === userId).map((a) => [a.id, a]),
    );
  }

  private require(id: string): IPedigreeAnimal {
    const animal = this.nodes.get(id);
    if (!animal)
      throw new BreedingError(
        "BREEDING_ANIMAL_NOT_FOUND",
        "Animal no encontrado.",
      );
    return animal;
  }

  private lineage(root: IPedigreeAnimal, limit: number): ILineage {
    const paths = new Map<string, string[][]>();
    let depth = 0;
    let complete = limit;
    const visit = (node: IPedigreeAnimal, path: string[]) => {
      if (path.includes(node.id))
        throw new BreedingError(
          "BREEDING_INVALID_ANIMALS",
          "La genealogía contiene un ciclo.",
        );
      const routes = paths.get(node.id) ?? [];
      routes.push(path);
      paths.set(node.id, routes);
      depth = Math.max(depth, path.length);
      if (path.length === limit) return;
      for (const [id, sex] of [
        [node.fatherId, "MALE"],
        [node.motherId, "FEMALE"],
      ] as const) {
        if (id === null) {
          complete = Math.min(complete, path.length);
          continue;
        }
        const parent = this.require(id);
        if (parent.speciesId !== node.speciesId || parent.sex !== sex)
          throw new BreedingError(
            "BREEDING_INVALID_ANIMALS",
            "Progenitor incompatible en la genealogía.",
          );
        visit(parent, [...path, node.id]);
      }
    };
    visit(root, []);
    return { paths, depth, complete };
  }

  private coefficient(a: ILineage, b: ILineage, limit: number): number {
    let total = 0;
    for (const [id, left] of a.paths) {
      const right = b.paths.get(id);
      if (!right) continue;
      const ancestor = this.require(id);
      for (const p of left)
        for (const q of right) {
          // Wright's path method: the two branches may intersect only at this ancestor.
          if (p.some((node) => q.includes(node))) continue;
          const remaining = limit - Math.max(p.length, q.length);
          let inherited = 0;
          if (remaining > 0 && ancestor.fatherId && ancestor.motherId) {
            const sire = this.lineage(
              this.require(ancestor.fatherId),
              remaining - 1,
            );
            const dam = this.lineage(
              this.require(ancestor.motherId),
              remaining - 1,
            );
            inherited = this.coefficient(sire, dam, remaining - 1);
          }
          total += (1 + inherited) * 0.5 ** (p.length + q.length + 1);
        }
    }
    return total;
  }

  private assess(
    maleId: string,
    femaleId: string,
    limit: number,
  ): IPedigreeAssessment {
    const male = this.require(maleId);
    const female = this.require(femaleId);
    if (
      male.sex !== "MALE" ||
      female.sex !== "FEMALE" ||
      male.speciesId !== female.speciesId
    )
      throw new BreedingError(
        "BREEDING_INVALID_ANIMALS",
        "El cruce requiere un macho y una hembra de la misma especie.",
      );
    const a = this.lineage(male, limit);
    const b = this.lineage(female, limit);
    const commonAncestorIds = [...a.paths.keys()]
      .filter((id) => b.paths.has(id))
      .sort();
    const complete = Math.min(a.complete, b.complete);
    const insufficient =
      !commonAncestorIds.length && complete < PEDIGREE_MIN_COMPLETE_GENERATIONS;
    const coi = insufficient ? null : this.coefficient(a, b, limit);
    return {
      coi,
      riskLevel: risk(coi),
      commonAncestorIds,
      generationsAnalyzed: Math.max(a.depth, b.depth),
      incomplete: complete < limit,
      relationship: insufficient
        ? "INSUFFICIENT_DATA"
        : commonAncestorIds.length
          ? relationship(male, female, a, b, commonAncestorIds)
          : "NONE_DETECTED",
    };
  }

  evaluateCross(maleId: string, femaleId: string): IPedigreeAssessment {
    return this.assess(maleId, femaleId, PEDIGREE_MAX_GENERATIONS);
  }

  evaluateIndividual(id: string): IPedigreeAssessment {
    const animal = this.require(id);
    if (!animal.fatherId || !animal.motherId)
      return {
        coi: null,
        riskLevel: "UNKNOWN",
        relationship: "INSUFFICIENT_DATA",
        commonAncestorIds: [],
        generationsAnalyzed: this.lineage(animal, PEDIGREE_MAX_GENERATIONS)
          .depth,
        incomplete: true,
      };
    const result = this.assess(
      animal.fatherId,
      animal.motherId,
      PEDIGREE_MAX_GENERATIONS - 1,
    );
    return { ...result, generationsAnalyzed: result.generationsAnalyzed + 1 };
  }
}
