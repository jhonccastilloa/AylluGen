import type { ISyncUnitOfWork } from "../ports/SyncUnitOfWork";
import type { ISyncPushInput } from "../services/withSyncPush";
import { withSyncPush } from "../services/withSyncPush";
import { planLivestock } from "../services/planLivestock";
import type { LivestockWrite } from "../services/planLivestock";
import { planHealth } from "../services/planHealth";
import type { HealthWrite } from "../services/planHealth";
import { planBreeding } from "../services/planBreeding";
import type { BreedingWrite } from "../services/planBreeding";

export class PushSyncUseCase {
  constructor(private readonly unit: ISyncUnitOfWork) {}

  async execute(input: ISyncPushInput): Promise<void> {
    await withSyncPush(this.unit, input, async (tx, changes) => {
      const livestock: LivestockWrite[] = [];
      const interventions: HealthWrite[] = [];
      const cycles: BreedingWrite[] = [];
      for (const change of changes) {
        if (change.table === "health_records") interventions.push(change);
        else if (change.table === "species" || change.table === "animals")
          livestock.push(change);
        else cycles.push(change);
      }
      const health = planHealth(input.userId, interventions);
      const breeding = await planBreeding(tx.livestock, input.userId, cycles);
      const plan = await planLivestock(tx.livestock, input.userId, livestock, {
        animalIds: [...new Set([...health.animalIds, ...breeding.animalIds])],
        replacedHealthIds: health.replacedHealthIds,
        deletedHealthIds: health.deletedHealthIds,
        replacedCycleIds: breeding.replacedCycleIds,
        retainedBreedingAnimals: breeding.retainedBreedingAnimals,
      });
      health.validateAnimals(plan.before, plan.after);
      breeding.validateAnimals(plan.before, plan.after);
      await tx.livestock.releaseKeys(plan.releaseSpecies, plan.releaseAnimals);
      const saves: LivestockWrite[] = [];
      // PostgreSQL checks activity at cycle insertion. Defer the exit within
      // this transaction; a new dam must first exist as an active animal.
      const exits: LivestockWrite[] = [];
      for (const write of plan.saves) {
        if (
          write.table !== "animals" ||
          !write.row ||
          write.row.fields.status === "ACTIVE" ||
          !breeding.openingFemales.has(write.id)
        ) {
          saves.push(write);
          continue;
        }
        if (write.previous) exits.push(write);
        else {
          const active = {
            ...write.row,
            fields: {
              ...write.row.fields,
              status: "ACTIVE" as const,
              exitDate: null,
            },
          };
          saves.push({ ...write, row: active });
          exits.push({ ...write, previous: { id: write.id, ...active } });
        }
      }
      await tx.writeAll([
        ...health.deletes,
        ...breeding.deletes,
        ...saves,
        ...health.saves,
        ...breeding.saves,
        ...exits,
        ...plan.deletes,
      ]);
    });
  }
}
