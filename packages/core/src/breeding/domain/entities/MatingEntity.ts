import { MATING_METHODS } from "../constants/BreedingConstants";
import type { MatingMethod } from "../constants/BreedingConstants";
import { BreedingError } from "../errors/BreedingError";
import type { IBreedingRecord } from "../services/BreedingFields";
import {
  normalizeNotes,
  validateEventDate,
  validateRecord,
} from "../services/BreedingFields";

export interface IMatingProps extends IBreedingRecord {
  breedingId: string;
  matingDate: string;
  method: MatingMethod | null;
  notes: string | null;
}

export class MatingEntity implements IMatingProps {
  private readonly props: Readonly<IMatingProps>;

  private constructor(props: IMatingProps, notes = props.notes) {
    this.props = {
      id: props.id,
      breedingId: props.breedingId,
      matingDate: props.matingDate,
      method: props.method,
      notes,
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }

  static create(
    props: IMatingProps,
    today = new Date().toISOString().slice(0, 10),
  ): MatingEntity {
    validateRecord(props, props.breedingId);
    validateEventDate(props.matingDate, today);
    if (props.method !== null && !MATING_METHODS.includes(props.method))
      throw new BreedingError(
        "BREEDING_INVALID",
        "Método de empadre inválido.",
      );
    return new MatingEntity(props, normalizeNotes(props.notes));
  }

  static restore(props: IMatingProps): MatingEntity {
    return new MatingEntity(props);
  }

  get id(): string {
    return this.props.id;
  }
  get breedingId(): string {
    return this.props.breedingId;
  }
  get matingDate(): string {
    return this.props.matingDate;
  }
  get method(): MatingMethod | null {
    return this.props.method;
  }
  get notes(): string | null {
    return this.props.notes;
  }
  get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }
  get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }
}
