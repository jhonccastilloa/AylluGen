import type { IAnimalProps } from "../../../animal/domain/entities/AnimalEntity";
import type { IBreedingProps } from "../../../breeding/domain/entities/BreedingEntity";
import type { IBreedingOffspringProps } from "../../../breeding/domain/entities/BreedingOffspringEntity";
import type { IMatingProps } from "../../../breeding/domain/entities/MatingEntity";
import type { IHealthProps } from "../../../health/domain/entities/HealthEntity";
import type { ICreateSpecieProps } from "../../../species/domain/entities/SpecieEntity";
import type { SyncTable } from "../../domain/constants/SyncConstants";
import type { ISyncRecord } from "../../domain/ports/SyncReader";
import type { ISyncLivestock } from "./SyncLivestock";

type Fields<T> = Omit<T, "id" | "userId" | "createdAt" | "updatedAt">;

interface SyncFields {
  species: Fields<Required<ICreateSpecieProps>>;
  animals: Fields<IAnimalProps>;
  health_records: Fields<IHealthProps>;
  breedings: Fields<Omit<IBreedingProps, "matings" | "offspring">>;
  matings: Fields<IMatingProps>;
  breeding_offspring: Fields<IBreedingOffspringProps>;
}

export interface ISyncKey {
  table: SyncTable;
  id: string;
}

// A null row requests deletion. The server resolves create vs update under lock.
export type SyncChange = {
  [T in SyncTable]: {
    table: T;
    id: string;
    row: {
      clientCreatedAt: number;
      clientUpdatedAt: number;
      fields: SyncFields[T];
    } | null;
  };
}[SyncTable];

export type SyncTarget = ISyncKey &
  (
    | { available: false }
    | { available: true; version: number; record: ISyncRecord | null }
  );

export type SyncWrite = SyncChange & { previous: ISyncRecord | null };

export interface ISyncTransaction {
  readonly version: number;
  readonly livestock: ISyncLivestock;
  // Also include live matings that deleting a cycle would remove implicitly.
  readTargets(
    keys: readonly ISyncKey[],
    deletedCycles: readonly string[],
  ): Promise<SyncTarget[]>;
  writeAll(ordered: readonly SyncWrite[]): Promise<void>;
}

export interface ISyncUnitOfWork {
  withOwnerTransaction<T>(
    userId: string,
    operation: (tx: ISyncTransaction) => Promise<T>,
  ): Promise<T>;
}
