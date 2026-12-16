import type { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import { rebuildCycle } from "../../../breeding/application/services/changeBreeding";
import { BreedingEntity } from "../../../breeding/domain/entities/BreedingEntity";
import { BreedingOffspringEntity } from "../../../breeding/domain/entities/BreedingOffspringEntity";
import { MatingEntity } from "../../../breeding/domain/entities/MatingEntity";
import { BreedingError } from "../../../breeding/domain/errors/BreedingError";
import {
  requireAcceptsMating,
  requireActiveFemale,
  validateCycleProgress,
  validateLinkedDeliveryCorrection,
  validateParents,
} from "../../../breeding/domain/services/BreedingRules";
import { DomainError } from "../../../shared/errors/DomainError";
import { SyncRecordError } from "../../domain/errors/SyncError";
import type { ISyncLivestock } from "../ports/SyncLivestock";
import type { ISyncKey, SyncWrite } from "../ports/SyncUnitOfWork";
import { isUnchanged } from "./withSyncPush";

type CycleWrite = Extract<SyncWrite, { table: "breedings" }>;
type MatingWrite = Extract<SyncWrite, { table: "matings" }>;
type LinkWrite = Extract<SyncWrite, { table: "breeding_offspring" }>;
export type BreedingWrite = CycleWrite | MatingWrite | LinkWrite;

interface CycleChanges {
  cycle?: CycleWrite;
  matings: MatingWrite[];
  links: LinkWrite[];
}

function at<T>(target: ISyncKey, action: () => T): T {
  try {
    return action();
  } catch (error) {
    if (error instanceof DomainError && !(error instanceof SyncRecordError))
      throw new SyncRecordError(target, error);
    throw error;
  }
}

function groupChanges(changes: readonly BreedingWrite[]) {
  const groups = new Map<string, CycleChanges>();
  const females = new Set<string>();
  const offspring = new Set<string>();
  for (const write of changes) {
    const id =
      write.table === "breedings"
        ? write.id
        : (write.row?.fields.breedingId ?? write.previous?.fields.breedingId);
    if (typeof id !== "string") throw new Error("Missing breeding reference");
    const group: CycleChanges = groups.get(id) ?? { matings: [], links: [] };
    if (write.table === "breedings") {
      group.cycle = write;
      if (write.row) females.add(write.row.fields.femaleId);
    } else if (write.table === "matings") group.matings.push(write);
    else {
      group.links.push(write);
      if (write.row) offspring.add(write.row.fields.animalId);
    }
    groups.set(id, group);
  }
  return { groups, females: [...females], offspring: [...offspring] };
}

function mergeMatings(
  old: BreedingEntity | undefined,
  writes: MatingWrite[],
  now: Date,
  children: BreedingWrite[],
) {
  const matings = new Map(old?.matings.map((m) => [m.id, m]));
  for (const mating of writes)
    at(mating, () => {
      if (!mating.row) throw new Error("Standalone mating deletion");
      if (old && !mating.previous) requireAcceptsMating(old);
      const event = MatingEntity.create(
        { ...mating.row.fields, id: mating.id, createdAt: now, updatedAt: now },
        now.toISOString().slice(0, 10),
      );
      matings.set(mating.id, event);
      const fields = { ...mating.row.fields, notes: event.notes };
      const normalized = { ...mating, row: { ...mating.row, fields } };
      if (!isUnchanged(normalized)) children.push(normalized);
    });
  return [...matings.values()];
}

function mergeLinks(
  old: BreedingEntity | undefined,
  writes: LinkWrite[],
  now: Date,
  linked: Set<string>,
  children: BreedingWrite[],
) {
  const links = new Map(old?.offspring.map((l) => [l.id, l]));
  for (const link of writes)
    if (!link.row && !links.delete(link.id))
      throw new Error("Inconsistent offspring tracking");
  const retained = [...links.values()];
  for (const link of writes) {
    const row = link.row;
    if (!row) continue;
    at(link, () => {
      if (!link.previous && linked.has(row.fields.animalId))
        throw new BreedingError(
          "BREEDING_LINKED_OFFSPRING",
          "La cría ya está vinculada a un parto.",
        );
      linked.add(row.fields.animalId);
      links.set(
        link.id,
        BreedingOffspringEntity.create({
          ...row.fields,
          id: link.id,
          createdAt: now,
          updatedAt: now,
        }),
      );
      children.push(link);
    });
  }
  return { retained, offspring: [...links.values()] };
}

function validateAnimals(
  cycle: BreedingEntity,
  previous: BreedingEntity | undefined,
  group: CycleChanges,
  before: ReadonlyMap<string, AnimalEntity>,
  after: ReadonlyMap<string, AnimalEntity>,
) {
  const animal = (id: string) => {
    const value = after.get(id);
    if (!value)
      throw new BreedingError(
        "BREEDING_ANIMAL_NOT_FOUND",
        "Animal no encontrado.",
      );
    return value;
  };
  const female = animal(cycle.femaleId);
  const male = cycle.maleId === null ? null : animal(cycle.maleId);
  validateParents(cycle, female, male);
  // Only a direct historical delivery needs no prior open cycle.
  const direct =
    cycle.status === "DELIVERED" &&
    !cycle.confirmationDate &&
    !cycle.matings.length;
  const prior = before.get(female.id);
  if (!previous && !direct && prior && prior.status !== "ACTIVE")
    requireActiveFemale(female);
  const links = new Map(group.links.map((link) => [link.id, link]));
  for (const link of cycle.offspring) {
    // Never infer or silently overwrite an animal that was not submitted.
    at(
      links.get(link.id) ?? group.cycle ?? group.matings[0] ?? group.links[0],
      () => {
        const kid = animal(link.animalId);
        if (
          kid.speciesId !== female.speciesId ||
          kid.birthDate !== cycle.outcomeDate ||
          kid.motherId !== cycle.femaleId ||
          kid.fatherId !== cycle.maleId
        )
          throw new BreedingError(
            "BREEDING_OFFSPRING_CONFLICT",
            "La ficha de la cría debe coincidir con la especie, los progenitores y la fecha del parto.",
          );
      },
    );
  }
}

export async function planBreeding(
  store: ISyncLivestock,
  userId: string,
  changes: readonly BreedingWrite[],
) {
  const { groups, females, offspring } = groupChanges(changes);
  const stored = await store.readCycles([...groups.keys()], females, offspring);
  const previous = new Map(stored.map((c) => [c.id, c]));
  const open = new Set<string>();
  const linked = new Set<string>();
  const retainedBreedingAnimals = new Set<string>();
  const animalIds = new Set<string>();
  const checks: {
    cycle: BreedingEntity;
    group: CycleChanges;
    target: ISyncKey;
  }[] = [];
  const unlinks: LinkWrite[] = [];
  const deletes: CycleWrite[] = [];
  const closed: CycleWrite[] = [];
  const active: CycleWrite[] = [];
  const children: BreedingWrite[] = [];
  const now = new Date();
  const today = now.toISOString().slice(0, 10);

  // Reserve only the assignments that survive this Push, regardless of order.
  for (const cycle of stored) {
    const group = groups.get(cycle.id);
    if (cycle.isOpen && !group?.cycle) open.add(cycle.femaleId);
    const removed = new Set(
      group?.links.filter((l) => !l.row).map((l) => l.id),
    );
    for (const link of cycle.offspring)
      if (!removed.has(link.id)) linked.add(link.animalId);
  }
  for (const [id, group] of groups) {
    const old = previous.get(id);
    const write = group.cycle;
    const target = write ?? group.matings[0] ?? group.links[0];
    at(target, () => {
      if (!old && !write?.row)
        throw new BreedingError(
          "BREEDING_NOT_FOUND",
          "Ciclo reproductivo no encontrado.",
        );
      if (write && Boolean(write.previous) !== Boolean(old))
        throw new Error("Inconsistent cycle tracking");
      const { retained, offspring } = mergeLinks(
        old,
        group.links,
        now,
        linked,
        children,
      );
      for (const link of group.links) if (!link.row) unlinks.push(link);
      if (write && !write.row) {
        if (offspring.length)
          throw new BreedingError(
            "BREEDING_LINKED_OFFSPRING",
            "Desvincula las crías antes de eliminar el ciclo.",
          );
        deletes.push(write);
        return;
      }
      for (const link of retained) retainedBreedingAnimals.add(link.animalId);
      const nested = {
        matings: mergeMatings(old, group.matings, now, children),
        offspring,
      };
      const cycle = write?.row
        ? BreedingEntity.create(
            {
              ...write.row.fields,
              ...nested,
              id,
              userId,
              createdAt: now,
              updatedAt: now,
            },
            today,
          )
        : rebuildCycle(old!, nested, now);
      if (old) {
        validateCycleProgress(old, cycle);
        if (retained.length)
          validateLinkedDeliveryCorrection(
            old,
            cycle.maleId,
            cycle.outcomeDate ?? undefined,
          );
        retainedBreedingAnimals.add(old.femaleId);
        if (old.maleId && old.maleId === cycle.maleId)
          retainedBreedingAnimals.add(old.maleId);
      }
      if (write?.row) {
        if (cycle.isOpen) {
          if (open.has(cycle.femaleId))
            throw new BreedingError(
              "BREEDING_OPEN_CYCLE",
              "La hembra ya tiene un ciclo abierto.",
            );
          open.add(cycle.femaleId);
        }
        const { confirmationNotes, outcomeNotes } = cycle;
        const normalized = {
          ...write,
          row: {
            ...write.row,
            fields: { ...write.row.fields, confirmationNotes, outcomeNotes },
          },
        };
        if (!isUnchanged(normalized))
          (cycle.isOpen ? active : closed).push(normalized);
      }
      animalIds.add(cycle.femaleId);
      if (cycle.maleId) animalIds.add(cycle.maleId);
      for (const link of cycle.offspring) animalIds.add(link.animalId);
      checks.push({ cycle, group, target });
    });
  }
  return {
    animalIds: [...animalIds],
    replacedCycleIds: [...groups.keys()],
    retainedBreedingAnimals,
    openingFemales: new Set(
      active.flatMap((write) =>
        !write.previous && write.row ? [write.row.fields.femaleId] : [],
      ),
    ),
    deletes: [...unlinks, ...deletes],
    saves: [...closed, ...active, ...children],
    validateAnimals(
      before: ReadonlyMap<string, AnimalEntity>,
      after: ReadonlyMap<string, AnimalEntity>,
    ) {
      for (const { cycle, group, target } of checks)
        at(target, () =>
          validateAnimals(cycle, previous.get(cycle.id), group, before, after),
        );
    },
  };
}
