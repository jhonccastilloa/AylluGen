import type { SpecieEntity } from "../../domain/entities/SpecieEntity";
import { SpecieError } from "../../domain/errors/SpecieError";
import type { ISpecieRepository } from "../../domain/ports/SpecieRepository";

export class SpecieValidator {
  static async requireSpecie(
    species: ISpecieRepository,
    userId: string,
    id: string,
  ): Promise<SpecieEntity> {
    const specie = await species.findById(userId, id);
    if (!specie)
      throw new SpecieError("SPECIE_NOT_FOUND", "Especie no encontrada.");
    return specie;
  }

  static async requireAvailableName(
    species: ISpecieRepository,
    userId: string,
    name: string,
    exceptId?: string,
  ): Promise<void> {
    const existing = await species.findByName(userId, name);
    if (existing && existing.id !== exceptId)
      throw new SpecieError(
        "SPECIE_DUPLICATE",
        "Ya existe una especie con ese nombre.",
      );
  }
}
