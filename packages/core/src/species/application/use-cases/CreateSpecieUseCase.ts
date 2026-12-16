import type { IIdGeneratorPort } from "../../../shared/ports/IdGeneratorPort";
import { SpecieEntity } from "../../domain/entities/SpecieEntity";
import type { ISpecieUnitOfWork } from "../ports/SpecieUnitOfWork";
import { SpecieValidator } from "../services/SpecieValidator";

export interface ICreateSpecieInput {
  userId: string;
  name: string;
  description?: string | null;
}
export class CreateSpecieUseCase {
  constructor(
    private readonly unitOfWork: ISpecieUnitOfWork,
    private readonly idGenerator: IIdGeneratorPort,
  ) {}
  async execute(input: ICreateSpecieInput): Promise<SpecieEntity> {
    const specie = SpecieEntity.create({
      id: this.idGenerator.generate(),
      userId: input.userId,
      name: input.name,
      description: input.description ?? null,
    });
    return this.unitOfWork.withOwnerTransaction(
      input.userId,
      async ({ species }) => {
        await SpecieValidator.requireAvailableName(
          species,
          input.userId,
          specie.name,
        );
        return species.create(specie);
      },
    );
  }
}
