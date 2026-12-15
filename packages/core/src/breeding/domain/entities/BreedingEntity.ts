import { BREEDING_STATUSES } from "../constants/BreedingConstants";
import type { BreedingStatus } from "../constants/BreedingConstants";
import { BreedingError } from "../errors/BreedingError";
import { normalizeNotes, validateRecord } from "../services/BreedingFields";
import type { IBreedingRecord } from "../services/BreedingFields";
import {
  validateCycleDates,
  validateCycleState,
} from "../services/BreedingRules";
import type { MatingEntity } from "./MatingEntity";
import type { BreedingOffspringEntity } from "./BreedingOffspringEntity";

export interface IBreedingProps extends IBreedingRecord {
  userId: string;
  femaleId: string;
  maleId: string | null;
  status: BreedingStatus;
  confirmationDate: string | null;
  confirmationNotes: string | null;
  expectedDeliveryDate: string | null;
  outcomeDate: string | null;
  outcomeNotes: string | null;
  liveBirths: number | null;
  stillbirths: number | null;
  matings: readonly MatingEntity[];
  offspring: readonly BreedingOffspringEntity[];
}

export class BreedingEntity implements IBreedingProps {
  private readonly props: Readonly<IBreedingProps>;

  private constructor(
    props: IBreedingProps,
    confirmationNotes = props.confirmationNotes,
    outcomeNotes = props.outcomeNotes,
  ) {
    this.props = {
      id: props.id,
      userId: props.userId,
      femaleId: props.femaleId,
      maleId: props.maleId,
      status: props.status,
      confirmationDate: props.confirmationDate,
      confirmationNotes,
      expectedDeliveryDate: props.expectedDeliveryDate,
      outcomeDate: props.outcomeDate,
      outcomeNotes,
      liveBirths: props.liveBirths,
      stillbirths: props.stillbirths,
      matings: Object.freeze([...props.matings]),
      offspring: Object.freeze([...props.offspring]),
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }

  static create(
    props: IBreedingProps,
    today = new Date().toISOString().slice(0, 10),
  ): BreedingEntity {
    validateRecord(
      props,
      props.userId,
      props.femaleId,
      ...(props.maleId === null ? [] : [props.maleId]),
    );
    if (
      props.maleId === props.femaleId ||
      !BREEDING_STATUSES.includes(props.status)
    )
      throw new BreedingError("BREEDING_INVALID", "Datos de ciclo inválidos.");
    validateCycleState(props);
    validateCycleDates(props, today);
    return new BreedingEntity(
      props,
      normalizeNotes(props.confirmationNotes),
      normalizeNotes(props.outcomeNotes),
    );
  }

  static restore(props: IBreedingProps): BreedingEntity {
    return new BreedingEntity(props);
  }

  get id(): string {
    return this.props.id;
  }
  get userId(): string {
    return this.props.userId;
  }
  get femaleId(): string {
    return this.props.femaleId;
  }
  get maleId(): string | null {
    return this.props.maleId;
  }
  get status(): BreedingStatus {
    return this.props.status;
  }
  get confirmationDate(): string | null {
    return this.props.confirmationDate;
  }
  get confirmationNotes(): string | null {
    return this.props.confirmationNotes;
  }
  get expectedDeliveryDate(): string | null {
    return this.props.expectedDeliveryDate;
  }
  get outcomeDate(): string | null {
    return this.props.outcomeDate;
  }
  get outcomeNotes(): string | null {
    return this.props.outcomeNotes;
  }
  get liveBirths(): number | null {
    return this.props.liveBirths;
  }
  get stillbirths(): number | null {
    return this.props.stillbirths;
  }
  get matings(): readonly MatingEntity[] {
    return this.props.matings;
  }
  get offspring(): readonly BreedingOffspringEntity[] {
    return this.props.offspring;
  }
  get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }
  get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }
  get isOpen(): boolean {
    return this.status === "MATED" || this.status === "PREGNANT";
  }
  get startDate(): string {
    const first = this.matings.reduce<string | null>(
      (date, m) => (date === null || m.matingDate < date ? m.matingDate : date),
      null,
    );
    return first ?? this.confirmationDate ?? this.outcomeDate!;
  }
  get totalBirths(): number | null {
    return this.liveBirths === null || this.stillbirths === null
      ? null
      : this.liveBirths + this.stillbirths;
  }
}
