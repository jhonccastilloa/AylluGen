import type { SpecieEntity } from "../../domain/entities/SpecieEntity";
import { SpecieValidator } from "../services/SpecieValidator";
import type { ISpecieRepository } from "../../domain/ports/SpecieRepository";

export class GetSpecieUseCase {
  constructor(private readonly specieRepository: ISpecieRepository) {}
  async execute(userId: string, specieId: string): Promise<SpecieEntity> {
    return SpecieValidator.requireSpecie(
      this.specieRepository,
      userId,
      specieId,
    );
  }
}
