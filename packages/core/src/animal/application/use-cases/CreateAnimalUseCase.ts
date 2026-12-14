import { AnimalEntity } from "../../domain/entities/AnimalEntity";
import type {
  AnimalSex,
  AnimalStatus,
} from "../../domain/constants/AnimalConstants";
import type { IAnimalUnitOfWork } from "../ports/AnimalUnitOfWork";
import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import { AnimalValidator } from "../services/AnimalValidator";

export interface ICreateAnimalInput {
  userId: string;
  code: string;
  crotal?: string | null;
  speciesId: string;
  sex: AnimalSex;
  birthDate?: string | null;
  fatherId?: string | null;
  motherId?: string | null;
  status?: AnimalStatus;
  exitDate?: string | null;
}

export class CreateAnimalUseCase {
  constructor(
    private readonly animalUnitOfWork: IAnimalUnitOfWork,
    private readonly idGenerator: IIdGeneratorPort,
  ) {}

  async execute(input: ICreateAnimalInput): Promise<AnimalEntity> {
    const now = new Date();
    const animal = AnimalEntity.create({
      id: this.idGenerator.generate(),
      userId: input.userId,
      code: input.code,
      crotal: input.crotal ?? null,
      speciesId: input.speciesId,
      sex: input.sex,
      birthDate: input.birthDate ?? null,
      fatherId: input.fatherId ?? null,
      motherId: input.motherId ?? null,
      status: input.status ?? "ACTIVE",
      exitDate: input.exitDate ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return this.animalUnitOfWork.withOwnerTransaction(
      input.userId,
      async (stores) => {
        await AnimalValidator.validateCreation(stores, animal);
        return stores.animals.create(animal);
      },
    );
  }
}
