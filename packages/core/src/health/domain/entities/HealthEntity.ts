import {
  HEALTH_CANCELLATION_REASON_MAX_LENGTH,
  HEALTH_NOTES_MAX_LENGTH,
  HEALTH_STATUSES,
  HEALTH_TITLE_MAX_LENGTH,
  HEALTH_TYPES,
} from "../constants/HealthConstants";
import type { HealthStatus, HealthType } from "../constants/HealthConstants";
import { HealthError } from "../errors/HealthError";
import { validateHealthDate } from "../services/HealthDate";

export interface IHealthProps {
  id: string;
  userId: string;
  animalId: string;
  type: HealthType;
  title: string;
  status: HealthStatus;
  scheduledDate: string | null;
  performedDate: string | null;
  notes: string | null;
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class HealthEntity {
  private readonly props: Readonly<IHealthProps>;

  private constructor(props: IHealthProps) {
    this.props = {
      id: props.id,
      userId: props.userId,
      animalId: props.animalId,
      type: props.type,
      title: props.title,
      status: props.status,
      scheduledDate: props.scheduledDate,
      performedDate: props.performedDate,
      notes: props.notes,
      cancellationReason: props.cancellationReason,
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }

  static create(
    props: IHealthProps,
    today = new Date().toISOString().slice(0, 10),
  ): HealthEntity {
    const title = HealthEntity.normalizeText(
      props.title,
      HEALTH_TITLE_MAX_LENGTH,
    );
    const notes =
      props.notes === null
        ? null
        : HealthEntity.normalizeText(props.notes, HEALTH_NOTES_MAX_LENGTH);
    const cancellationReason =
      props.cancellationReason === null
        ? null
        : HealthEntity.normalizeText(
            props.cancellationReason,
            HEALTH_CANCELLATION_REASON_MAX_LENGTH,
          );
    if (
      !props.id.trim() ||
      !props.userId.trim() ||
      !props.animalId.trim() ||
      !HEALTH_TYPES.includes(props.type) ||
      !HEALTH_STATUSES.includes(props.status) ||
      !(props.createdAt instanceof Date) ||
      !Number.isFinite(props.createdAt.getTime()) ||
      !(props.updatedAt instanceof Date) ||
      !Number.isFinite(props.updatedAt.getTime())
    ) {
      throw new HealthError(
        "HEALTH_INVALID",
        "Los datos de la intervención son inválidos.",
      );
    }

    if (
      (props.status !== "COMPLETED" &&
        (props.scheduledDate === null || props.performedDate !== null)) ||
      (props.status === "COMPLETED" && props.performedDate === null) ||
      (props.status !== "CANCELLED" && cancellationReason !== null)
    ) {
      throw new HealthError(
        "HEALTH_INVALID",
        "Los campos no corresponden al estado de la intervención.",
      );
    }
    for (const date of [props.scheduledDate, props.performedDate]) {
      if (date !== null) validateHealthDate(date);
    }
    if (props.performedDate !== null && props.performedDate > today) {
      throw new HealthError(
        "HEALTH_INVALID_DATES",
        "La fecha realizada no puede ser futura.",
      );
    }
    return new HealthEntity({
      ...props,
      title,
      notes,
      cancellationReason,
    });
  }

  private static normalizeText(value: string, maxLength: number): string {
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.trim().length > maxLength
    ) {
      throw new HealthError(
        "HEALTH_INVALID",
        "Los textos de la intervención son inválidos.",
      );
    }
    return value.trim();
  }

  // Typed persistence is trusted; reconstruction preserves stored values.
  static restore(props: IHealthProps): HealthEntity {
    return new HealthEntity(props);
  }

  get id(): string {
    return this.props.id;
  }
  get userId(): string {
    return this.props.userId;
  }
  get animalId(): string {
    return this.props.animalId;
  }
  get type(): HealthType {
    return this.props.type;
  }
  get title(): string {
    return this.props.title;
  }
  get status(): HealthStatus {
    return this.props.status;
  }
  get scheduledDate(): string | null {
    return this.props.scheduledDate;
  }
  get performedDate(): string | null {
    return this.props.performedDate;
  }
  get notes(): string | null {
    return this.props.notes;
  }
  get cancellationReason(): string | null {
    return this.props.cancellationReason;
  }
  get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }
  get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }
}
