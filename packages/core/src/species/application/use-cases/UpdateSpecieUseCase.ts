import { SpecieEntity } from "../../domain/entities/SpecieEntity";
import type { ISpecieUnitOfWork } from "../ports/SpecieUnitOfWork";
import { SpecieValidator } from "../services/SpecieValidator";

export interface IUpdateSpecieInput {
  userId: string;
  id: string;
  name?: string;
  description?: string | null;
}
export class UpdateSpecieUseCase {
  constructor(private readonly unitOfWork: ISpecieUnitOfWork) {}
  async execute(input: IUpdateSpecieInput): Promise<SpecieEntity> {
    return this.unitOfWork.withOwnerTransaction(
      input.userId,
      async ({ species }) => {
        const previousSpecie = await SpecieValidator.requireSpecie(
          species,
          input.userId,
          input.id,
        );
        const specie = SpecieEntity.create({
          id: previousSpecie.id,
          userId: input.userId,
          name: input.name ?? previousSpecie.name,
          description:
            input.description === undefined
              ? previousSpecie.description
              : input.description,
        });
        if (specie.name !== previousSpecie.name)
          await SpecieValidator.requireAvailableName(
            species,
            input.userId,
            specie.name,
            specie.id,
          );
        return species.update(specie);
      },
    );
  }
}
