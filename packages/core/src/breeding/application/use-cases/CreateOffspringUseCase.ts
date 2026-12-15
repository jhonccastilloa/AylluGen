import { AnimalValidator } from "../../../animal/application/services/AnimalValidator";
import type { AnimalSex } from "../../../animal/domain/constants/AnimalConstants";
import { AnimalEntity } from "../../../animal/domain/entities/AnimalEntity";
import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import type { IBreedingUnitOfWork } from "../ports/BreedingUnitOfWork";
import type { IOffspringResult } from "../results/OffspringResult";
import { registerOffspring } from "../services/OffspringRegistration";

export interface ICreateOffspringInput {
  userId: string;
  id: string;
  code: string;
  sex: AnimalSex;
  crotal?: string | null;
}

export class CreateOffspringUseCase {
  constructor(
    private readonly unit: IBreedingUnitOfWork,
    private readonly ids: IIdGeneratorPort,
  ) {}
  async execute(input: ICreateOffspringInput): Promise<IOffspringResult> {
    return registerOffspring(
      this.unit,
      this.ids,
      input,
      async (stores, birth, now) => {
        const animal = AnimalEntity.create({
          ...birth,
          id: this.ids.generate(),
          userId: input.userId,
          code: input.code,
          sex: input.sex,
          crotal: input.crotal ?? null,
          status: "ACTIVE",
          exitDate: null,
          createdAt: now,
          updatedAt: now,
        });
        await AnimalValidator.validateCreation(stores, animal);
        return stores.animals.create(animal);
      },
    );
  }
}
