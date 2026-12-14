import {
  CreateAnimalUseCase,
  DeleteAnimalUseCase,
  GetAnimalUseCase,
  ListAnimalChildrenUseCase,
  ListAnimalUseCase,
  UpdateAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import {
  ChangePasswordUseCase,
  LoginUseCase,
  LogoutUseCase,
  RefreshTokenUseCase,
  RegisterUseCase,
} from "@ayllugen/core/auth/application/use-cases/index";
import {
  CreateSpecieUseCase,
  DeleteSpecieUseCase,
  GetSpecieUseCase,
  ListSpecieUseCase,
  UpdateSpecieUseCase,
} from "@ayllugen/core/species/application/use-cases/index";
import { GetMyAccountUseCase } from "@ayllugen/core/user/application/use-cases/index";
import {
  CreateHealthUseCase,
  UpdateHealthUseCase,
  CompleteHealthUseCase,
  CancelHealthUseCase,
  DeleteHealthUseCase,
  GetHealthUseCase,
  ListHealthUseCase,
  ListUpcomingHealthUseCase,
} from "@ayllugen/core/health/application/use-cases/index";
import { HealthController } from "../modules/health/presentation/http/HealthController";
import { AnimalController } from "../modules/animal/presentation/http/AnimalController";
import { AuthController } from "../modules/auth/presentation/http/AuthController";
import { SpecieController } from "../modules/specie/presentation/http/SpecieController";
import { UserController } from "../modules/user/presentation/http/UserController";
import type { IInfrastructure } from "./infrastructure";

export interface IContainer {
  controllers: {
    animal: AnimalController;
    health: HealthController;
    specie: SpecieController;
    user: UserController;
    auth: AuthController;
  };
}

export type IContainerControllers = IContainer["controllers"];

export const buildContainer = (infrastructure: IInfrastructure): IContainer => {
  const { species, users, auth, animals, health } = infrastructure.repositories;
  const { idGenerator, passwords, tokens, animalUnitOfWork, healthUnitOfWork } =
    infrastructure;

  const specieController = new SpecieController({
    createSpecieUseCase: new CreateSpecieUseCase(species, idGenerator),
    deleteSpecieUseCase: new DeleteSpecieUseCase(species),
    getSpecieUseCase: new GetSpecieUseCase(species),
    listSpecieUseCase: new ListSpecieUseCase(species),
    updateSpecieUseCase: new UpdateSpecieUseCase(species),
  });
  const userController = new UserController({
    getMyAccountUseCase: new GetMyAccountUseCase(users),
  });
  const authController = new AuthController({
    registerUseCase: new RegisterUseCase(
      users,
      auth,
      passwords,
      tokens,
      idGenerator,
    ),
    loginUseCase: new LoginUseCase(users, auth, passwords, tokens),
    refreshTokenUseCase: new RefreshTokenUseCase(users, auth, tokens),
    logoutUseCase: new LogoutUseCase(auth),
    changePasswordUseCase: new ChangePasswordUseCase(users, auth, passwords),
  });

  const animalController = new AnimalController({
    createAnimalUseCase: new CreateAnimalUseCase(animalUnitOfWork, idGenerator),
    updateAnimalUseCase: new UpdateAnimalUseCase(animalUnitOfWork),
    deleteAnimalUseCase: new DeleteAnimalUseCase(animalUnitOfWork),
    getAnimalUseCase: new GetAnimalUseCase(animals),
    listAnimalUseCase: new ListAnimalUseCase(animals),
    listAnimalChildrenUseCase: new ListAnimalChildrenUseCase(animals),
  });

  const healthController = new HealthController({
    createHealthUseCase: new CreateHealthUseCase(healthUnitOfWork, idGenerator),
    updateHealthUseCase: new UpdateHealthUseCase(healthUnitOfWork),
    completeHealthUseCase: new CompleteHealthUseCase(healthUnitOfWork),
    cancelHealthUseCase: new CancelHealthUseCase(healthUnitOfWork),
    deleteHealthUseCase: new DeleteHealthUseCase(healthUnitOfWork),
    getHealthUseCase: new GetHealthUseCase(health, animals),
    listHealthUseCase: new ListHealthUseCase(health, animals),
    listUpcomingHealthUseCase: new ListUpcomingHealthUseCase(health, animals),
  });

  return {
    controllers: {
      animal: animalController,
      health: healthController,
      specie: specieController,
      user: userController,
      auth: authController,
    },
  };
};
