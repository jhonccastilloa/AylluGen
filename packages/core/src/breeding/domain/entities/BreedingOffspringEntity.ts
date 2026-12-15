import { validateRecord } from "../services/BreedingFields";
import type { IBreedingRecord } from "../services/BreedingFields";

export interface IBreedingOffspringProps extends IBreedingRecord {
  breedingId: string;
  animalId: string;
}

export class BreedingOffspringEntity implements IBreedingOffspringProps {
  private readonly props: Readonly<IBreedingOffspringProps>;

  private constructor(props: IBreedingOffspringProps) {
    this.props = {
      id: props.id,
      breedingId: props.breedingId,
      animalId: props.animalId,
      createdAt: new Date(props.createdAt.getTime()),
      updatedAt: new Date(props.updatedAt.getTime()),
    };
  }
  static create(props: IBreedingOffspringProps): BreedingOffspringEntity {
    validateRecord(props, props.breedingId, props.animalId);
    return new BreedingOffspringEntity(props);
  }
  static restore(props: IBreedingOffspringProps): BreedingOffspringEntity {
    return new BreedingOffspringEntity(props);
  }

  get id(): string {
    return this.props.id;
  }
  get breedingId(): string {
    return this.props.breedingId;
  }
  get animalId(): string {
    return this.props.animalId;
  }
  get createdAt(): Date {
    return new Date(this.props.createdAt.getTime());
  }
  get updatedAt(): Date {
    return new Date(this.props.updatedAt.getTime());
  }
}
