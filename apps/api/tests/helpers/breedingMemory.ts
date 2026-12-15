import type { IBreedingUnitOfWork } from "@ayllugen/core/breeding/application/ports/BreedingUnitOfWork";
import type { BreedingEntity } from "@ayllugen/core/breeding/domain/entities/BreedingEntity";
import type { IBreedingRepository } from "@ayllugen/core/breeding/domain/ports/BreedingRepository";
import { AnimalMemoryRepository } from "./AnimalMemoryRepository";
import { AnimalMemoryUnitOfWork } from "./AnimalMemoryUnitOfWork";

// The list double captures normalized filters. SQL ordering and joins have their own integration tests.
export function breedingMemory() {
  const animals = new AnimalMemoryRepository();
  const animalUnit = new AnimalMemoryUnitOfWork(animals);
  let cycles = new Map<string, BreedingEntity>();
  const list = jest.fn().mockResolvedValue({ cycles: [], total: 0 });
  const write = jest.fn();
  const owned = (owner: string) =>
    [...cycles.values()].filter((c) => c.userId === owner);
  const linked = (owner: string, id: string) =>
    owned(owner).find((c) => c.offspring.some((o) => o.animalId === id));
  animalUnit.breeding.findBirth = async (owner, id) => {
    const c = linked(owner, id);
    return c
      ? { motherId: c.femaleId, fatherId: c.maleId, birthDate: c.outcomeDate! }
      : null;
  };
  const breeding: IBreedingRepository = {
    list,
    findById: async (owner, id) =>
      owned(owner).find((c) => c.id === id) ?? null,
    hasOpenCycle: async (owner, id) =>
      owned(owner).some((c) => c.femaleId === id && c.isOpen),
    hasBirthLink: async (owner, id) => !!linked(owner, id),
    async create(c) {
      cycles.set(c.id, c);
      return c;
    },
    async update(old, next) {
      if (cycles.get(old.id) !== old)
        throw new Error("Stale cycle in test transaction");
      cycles.set(next.id, next);
      write();
      return next;
    },
    async delete(owner, id) {
      if (cycles.get(id)?.userId === owner) cycles.delete(id);
    },
  };
  const unit: IBreedingUnitOfWork = {
    async withOwnerTransaction(owner, run) {
      const previous = new Map(cycles);
      try {
        return await animalUnit.withOwnerTransaction(owner, (animal) =>
          run({ breeding, animal }),
        );
      } catch (error) {
        cycles = previous;
        throw error;
      }
    },
  };
  return { animals, animalUnit, unit, breeding, write, list };
}
