import { AnimalValidator } from "../../../animal/application/services/AnimalValidator";
import { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import { AnimalError } from "../../../animal/domain/errors/AnimalError";
import { validateAnimalParent } from "../../../animal/domain/services/AnimalRules";
import { DomainError } from "../../../shared/errors/DomainError";
import { SpecieEntity } from "../../../species/domain/entities/SpecieEntity";
import { SpecieError } from "../../../species/domain/errors/SpecieError";
import { SyncRecordError } from "../../domain/errors/SyncError";
import type { ISyncHistory, ISyncLivestock } from "../ports/SyncLivestock";
import type { ISyncKey, SyncWrite } from "../ports/SyncUnitOfWork";
import { isUnchanged } from "./withSyncPush";

type AnimalWrite = Extract<SyncWrite, { table: "animals" }>;
type SpeciesWrite = Extract<SyncWrite, { table: "species" }>;
export type LivestockWrite = SpeciesWrite | AnimalWrite;

function fail(target: ISyncKey, error: unknown): never {
  if (error instanceof DomainError) throw new SyncRecordError(target, error);
  throw error;
}

// Only identifiers held by another changed row may be taken over. Reserve the
// final keys separately so a swap works, but two equal final values do not.
function claims(
  holders: Map<string, string>,
  changed: ReadonlyMap<string, SyncWrite>,
  release: Set<string>,
  duplicate: () => DomainError,
) {
  const assigned = new Set<string>();
  return (write: SyncWrite, value: string | null) => {
    if (value === null) return;
    const holder = holders.get(value);
    if (
      assigned.has(value) ||
      (holder && holder !== write.id && !changed.has(holder))
    )
      fail(write, duplicate());
    assigned.add(value);
    if (holder && holder !== write.id) release.add(holder);
  };
}

// Iterative postorder: include unmodified ancestors when looking for cycles,
// but return only the submitted rows. Reverse the old order for deletions.
function parentFirst(
  graph: ReadonlyMap<string, AnimalEntity>,
  writes: Map<string, AnimalWrite>,
): AnimalWrite[] {
  const result: AnimalWrite[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  for (const start of writes.values()) {
    const stack = [{ id: start.id, exit: false }];
    while (stack.length) {
      const { id, exit } = stack.pop()!;
      if (visited.has(id)) continue;
      if (exit) {
        visiting.delete(id);
        visited.add(id);
        const write = writes.get(id);
        if (write) result.push(write);
        continue;
      }
      const animal = graph.get(id);
      if (!animal) continue;
      if (visiting.has(id))
        fail(
          writes.get(id) ?? start,
          new AnimalError(
            "ANIMAL_LINEAGE_CYCLE",
            "La relación crearía un ciclo genealógico.",
          ),
        );
      visiting.add(id);
      stack.push({ id, exit: true });
      for (const parent of [animal.fatherId, animal.motherId])
        if (parent) stack.push({ id: parent, exit: false });
    }
  }
  return result;
}

function normalize(userId: string, changes: readonly LivestockWrite[]) {
  const species = new Map<string, SpeciesWrite>();
  const animals = new Map<string, AnimalWrite>();
  const proposed = new Map<string, AnimalEntity>();
  const names: { id: string; name: string }[] = [];
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  for (const change of changes) {
    const { id, table, row } = change;
    try {
      if (table === "species") {
        if (!row) {
          species.set(id, change);
          continue;
        }
        const { name, description } = SpecieEntity.create({
          ...row.fields,
          userId,
          id,
        });
        const write = {
          ...change,
          row: { ...row, fields: { name, description } },
        };
        if (isUnchanged(write)) continue;
        species.set(id, write);
        names.push({ id, name });
      } else {
        if (!row) {
          animals.set(id, change);
          continue;
        }
        const animal = AnimalEntity.create(
          { ...row.fields, id, userId, createdAt: now, updatedAt: now },
          today,
        );
        const fields = {
          ...row.fields,
          code: animal.code,
          crotal: animal.crotal,
        };
        const write = { ...change, row: { ...row, fields } };
        if (isUnchanged(write)) continue;
        proposed.set(id, animal);
        animals.set(id, write);
      }
    } catch (error) {
      fail(change, error);
    }
  }

  return { species, animals, proposed, names };
}

async function planSpecies(
  store: ISyncLivestock,
  species: Map<string, SpeciesWrite>,
  names: { id: string; name: string }[],
) {
  const keys = await store.speciesKeys(names);
  const existing = keys.filter((k) => !k.proposed);
  const speciesIds = new Set(existing.map((k) => k.id));
  const releaseSpecies = new Set<string>();
  const claimName = claims(
    new Map(existing.map((k) => [k.key, k.id])),
    species,
    releaseSpecies,
    () =>
      new SpecieError(
        "SPECIE_DUPLICATE",
        "Ya existe una especie con ese nombre.",
      ),
  );
  for (const item of keys)
    if (item.proposed) {
      claimName(species.get(item.id)!, item.key);
      speciesIds.add(item.id);
    }
  const saves: SpeciesWrite[] = [];
  const deletes: SpeciesWrite[] = [];
  for (const write of species.values()) {
    if (write.row) saves.push(write);
    else {
      deletes.push(write);
      speciesIds.delete(write.id);
    }
  }
  return { speciesIds, releaseSpecies: [...releaseSpecies], saves, deletes };
}

function planAnimals(
  stored: AnimalEntity[],
  animals: Map<string, AnimalWrite>,
  proposed: Map<string, AnimalEntity>,
) {
  const before = new Map(stored.map((a) => [a.id, a]));
  const after = new Map(before);
  const restricted = new Set<string>();
  const saves = new Map<string, AnimalWrite>();
  const deletes = new Map<string, AnimalWrite>();
  const releaseAnimals = new Set<string>();
  const claimCode = claims(
    new Map(stored.map((a) => [a.code, a.id])),
    animals,
    releaseAnimals,
    () => new AnimalError("ANIMAL_DUPLICATE_CODE", "El código ya está en uso."),
  );
  const claimCrotal = claims(
    new Map(
      stored.flatMap((a) => (a.crotal ? [[a.crotal, a.id] as const] : [])),
    ),
    animals,
    releaseAnimals,
    () =>
      new AnimalError("ANIMAL_DUPLICATE_CROTAL", "El crotal ya está en uso."),
  );
  for (const [id, write] of animals) {
    const old = before.get(id);
    if (Boolean(old) !== Boolean(write.previous))
      throw new Error("Inconsistent animal tracking");
    const next = proposed.get(id);
    if (
      old &&
      (!next || old.sex !== next.sex || old.speciesId !== next.speciesId)
    )
      restricted.add(id);
    if (!next) {
      after.delete(id);
      deletes.set(id, write);
      continue;
    }
    claimCode(write, next.code);
    claimCrotal(write, next.crotal);
    after.set(id, next);
    saves.set(id, write);
  }

  return {
    before,
    after,
    restricted,
    saves,
    deletes,
    releaseAnimals: [...releaseAnimals],
  };
}

async function validateReferences(
  store: ISyncLivestock,
  animals: Map<string, AnimalWrite>,
  { before, after, restricted }: ReturnType<typeof planAnimals>,
  history: ISyncHistory,
) {
  if (!restricted.size) return;
  const inUse = await store.referencedByHistory([...restricted], history);
  for (const id of restricted)
    if (history.retainedBreedingAnimals.has(id)) inUse.add(id);
  for (const a of after.values()) {
    const old = before.get(a.id);
    for (const parent of [a.fatherId, a.motherId])
      if (
        parent &&
        restricted.has(parent) &&
        (parent === old?.fatherId || parent === old?.motherId)
      )
        inUse.add(parent);
  }
  for (const id of inUse)
    fail(
      animals.get(id)!,
      new AnimalError(
        "ANIMAL_IN_USE",
        "El animal tiene descendientes o registros asociados.",
      ),
    );
}

async function validateFamily(
  history: ReturnType<ISyncLivestock["retainedHistory"]>,
  speciesIds: Set<string>,
  species: Map<string, SpeciesWrite>,
  { before, after, saves }: ReturnType<typeof planAnimals>,
) {
  for (const a of after.values()) {
    const submitted = saves.get(a.id);
    if (!speciesIds.has(a.speciesId)) {
      const removed = species.get(a.speciesId);
      if (removed)
        fail(
          removed,
          new SpecieError(
            "SPECIE_IN_USE",
            "La especie tiene animales asociados.",
          ),
        );
      if (submitted)
        fail(
          submitted,
          new AnimalError("ANIMAL_SPECIES_NOT_FOUND", "Especie no encontrada."),
        );
    }
    for (const [id, sex] of [
      [a.fatherId, "MALE"],
      [a.motherId, "FEMALE"],
    ] as const) {
      if (!id) continue;
      const target = submitted ?? saves.get(id);
      if (!target) continue;
      const parent = after.get(id);
      if (!parent)
        fail(
          target,
          new AnimalError(
            "ANIMAL_PARENT_NOT_FOUND",
            "Progenitor no encontrado.",
          ),
        );
      try {
        validateAnimalParent(a, parent, sex);
      } catch (error) {
        fail(target, error);
      }
    }
    const previous = before.get(a.id);
    if (submitted && previous) {
      try {
        await AnimalValidator.validateHistory(history, previous, a);
      } catch (error) {
        fail(submitted, error);
      }
    }
  }
}

export async function planLivestock(
  store: ISyncLivestock,
  userId: string,
  changes: readonly LivestockWrite[],
  related: ISyncHistory,
) {
  const { species, animals, proposed, names } = normalize(userId, changes);
  const catalog = await planSpecies(store, species, names);
  const stored = await store.readAnimals(
    [...animals.keys()],
    [...proposed.values()],
    catalog.deletes.map((s) => s.id),
    related.animalIds,
  );
  const herd = planAnimals(stored, animals, proposed);
  await validateReferences(store, animals, herd, related);
  await validateFamily(
    store.retainedHistory(related),
    catalog.speciesIds,
    species,
    herd,
  );
  return {
    before: herd.before,
    after: herd.after,
    releaseSpecies: catalog.releaseSpecies,
    releaseAnimals: herd.releaseAnimals,
    saves: [...catalog.saves, ...parentFirst(herd.after, herd.saves)],
    deletes: [
      ...parentFirst(herd.before, herd.deletes).reverse(),
      ...catalog.deletes,
    ],
  };
}
