import type { IAnimalRepository } from "@ayllugen/core/animal/domain/ports/AnimalRepository";
import type { IAnimalUnitOfWork } from "@ayllugen/core/animal/application/ports/AnimalUnitOfWork";
import type { IPedigreeReader } from "@ayllugen/core/animal/domain/ports/PedigreeReader";
import type { IBreedingRepository } from "@ayllugen/core/breeding/domain/ports/BreedingRepository";
import type { IBreedingUnitOfWork } from "@ayllugen/core/breeding/application/ports/BreedingUnitOfWork";
import type { IHealthRepository } from "@ayllugen/core/health/domain/ports/HealthRepository";
import type { IHealthUnitOfWork } from "@ayllugen/core/health/application/ports/HealthUnitOfWork";
import type { IAuthRepository } from "@ayllugen/core/auth/domain/ports/AuthRepository";
import type { IPasswordHasher } from "@ayllugen/core/auth/domain/ports/PasswordHasher";
import type { ITokenService } from "@ayllugen/core/auth/domain/ports/TokenService";
import type { IIdGeneratorPort } from "@ayllugen/core/shared/ports/IdGeneratorPort";
import type { ISpecieRepository } from "@ayllugen/core/species/domain/ports/SpecieRepository";
import type { ISpecieUnitOfWork } from "@ayllugen/core/species/application/ports/SpecieUnitOfWork";
import type { IUserRepository } from "@ayllugen/core/user/domain/ports/UserRepository";
import type { ISyncReader } from "@ayllugen/core/sync/domain/ports/SyncReader";
import type { ISyncUnitOfWork } from "@ayllugen/core/sync/application/ports/SyncUnitOfWork";
import { UuidIdGenerator } from "@ayllugen/shared/ids/uuid";
import { prisma } from "@infrastructure/database/prisma/client";
import type { PrismaClient } from "@infrastructure/database/prisma/generated/client";
import { AnimalPrismaUnitOfWork } from "../infrastructure/database/AnimalPrismaUnitOfWork";
import { BreedingPrismaUnitOfWork } from "../infrastructure/database/BreedingPrismaUnitOfWork";
import { HealthPrismaUnitOfWork } from "../infrastructure/database/HealthPrismaUnitOfWork";
import { SpeciePrismaUnitOfWork } from "../infrastructure/database/SpeciePrismaUnitOfWork";
import { SyncPrismaUnitOfWork } from "../infrastructure/database/SyncPrismaUnitOfWork";
import { createLogger } from "../infrastructure/logging/createLogger";
import { config } from "../shared/constants/config";
import { AnimalPrismaRepository } from "../modules/animal/infrastructure/persistence/AnimalPrismaRepository";
import { PedigreePrismaReader } from "../modules/animal/infrastructure/persistence/PedigreePrismaReader";
import { BreedingPrismaRepository } from "../modules/breeding/infrastructure/persistence/BreedingPrismaRepository";
import { HealthPrismaRepository } from "../modules/health/infrastructure/persistence/HealthPrismaRepository";
import { AuthPrismaRepository } from "../modules/auth/infrastructure/persistence/AuthPrismaRepository";
import { BcryptPasswordHasher } from "../modules/auth/infrastructure/security/BcryptPasswordHasher";
import { tokenService } from "../modules/auth/infrastructure/security/tokenService";
import { SpeciePrismaRepository } from "../modules/specie/infrastructure/persistence/SpeciePrismaRepository";
import { SyncPrismaReader } from "../modules/sync/infrastructure/persistence/SyncPrismaReader";
import { UserPrismaRepository } from "../modules/user/infrastructure/persistence/UserPrismaRepository";
import type { ILogger } from "../shared/logging/Logger";

export interface IRepositories {
  animals: IAnimalRepository;
  breeding: IBreedingRepository;
  health: IHealthRepository;
  species: ISpecieRepository;
  users: IUserRepository;
  auth: IAuthRepository;
}

export interface IInfrastructure {
  logger: ILogger;
  prisma: PrismaClient;
  repositories: IRepositories;
  specieUnitOfWork: ISpecieUnitOfWork;
  animalUnitOfWork: IAnimalUnitOfWork;
  breedingUnitOfWork: IBreedingUnitOfWork;
  pedigreeReader: IPedigreeReader;
  syncReader: ISyncReader;
  syncUnitOfWork: ISyncUnitOfWork;
  healthUnitOfWork: IHealthUnitOfWork;
  idGenerator: IIdGeneratorPort;
  passwords: IPasswordHasher;
  tokens: ITokenService;
  shutdown(): Promise<void>;
}

export const buildInfrastructure = (): IInfrastructure => {
  return {
    logger: createLogger(config.logging),
    prisma,
    specieUnitOfWork: new SpeciePrismaUnitOfWork(prisma),
    animalUnitOfWork: new AnimalPrismaUnitOfWork(prisma),
    breedingUnitOfWork: new BreedingPrismaUnitOfWork(prisma),
    pedigreeReader: new PedigreePrismaReader(prisma),
    syncReader: new SyncPrismaReader(prisma),
    syncUnitOfWork: new SyncPrismaUnitOfWork(prisma),
    healthUnitOfWork: new HealthPrismaUnitOfWork(prisma),
    idGenerator: new UuidIdGenerator(),
    passwords: new BcryptPasswordHasher(),
    tokens: tokenService,
    shutdown: () => prisma.$disconnect(),
    repositories: {
      animals: new AnimalPrismaRepository(prisma),
      breeding: new BreedingPrismaRepository(prisma),
      health: new HealthPrismaRepository(prisma),
      species: new SpeciePrismaRepository(prisma),
      users: new UserPrismaRepository(prisma),
      auth: new AuthPrismaRepository(prisma),
    },
  };
};
