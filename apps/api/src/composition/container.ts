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
  PullSyncUseCase,
  PushSyncUseCase,
} from "@ayllugen/core/sync/application/use-cases/index";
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
import {
  AddMatingUseCase,
  ConfirmNotPregnantUseCase,
  ConfirmPregnancyUseCase,
  CreateBreedingUseCase,
  CreateOffspringUseCase,
  DeleteBreedingUseCase,
  EvaluateCrossUseCase,
  GetAnimalInbreedingUseCase,
  GetBreedingUseCase,
  LinkOffspringUseCase,
  ListBreedingUseCase,
  ListUpcomingDeliveriesUseCase,
  RecordDeliveryUseCase,
  RecordPregnancyLossUseCase,
  UnlinkOffspringUseCase,
  UpdateBreedingUseCase,
  UpdateMatingUseCase,
} from "@ayllugen/core/breeding/application/use-cases/index";
import { BreedingController } from "../modules/breeding/presentation/http/BreedingController";
import { AnimalController } from "../modules/animal/presentation/http/AnimalController";
import { AuthController } from "../modules/auth/presentation/http/AuthController";
import { SpecieController } from "../modules/specie/presentation/http/SpecieController";
import { UserController } from "../modules/user/presentation/http/UserController";
import { SyncController } from "../modules/sync/presentation/http/SyncController";
import type { IInfrastructure } from "./infrastructure";

export interface IContainer {
  controllers: {
    animal: AnimalController;
    breeding: BreedingController;
    health: HealthController;
    specie: SpecieController;
    user: UserController;
    auth: AuthController;
    sync: SyncController;
  };
}

export type IContainerControllers = IContainer["controllers"];

export const buildContainer = (infrastructure: IInfrastructure): IContainer => {
  const { species, users, auth, animals, health, breeding } =
    infrastructure.repositories;
  const { specieUnitOfWork, breedingUnitOfWork, pedigreeReader } =
    infrastructure;
  const { idGenerator, passwords, tokens, animalUnitOfWork, healthUnitOfWork } =
    infrastructure;

  const specieController = new SpecieController({
    createSpecieUseCase: new CreateSpecieUseCase(specieUnitOfWork, idGenerator),
    deleteSpecieUseCase: new DeleteSpecieUseCase(specieUnitOfWork),
    getSpecieUseCase: new GetSpecieUseCase(species),
    listSpecieUseCase: new ListSpecieUseCase(species),
    updateSpecieUseCase: new UpdateSpecieUseCase(specieUnitOfWork),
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

  const breedingController = new BreedingController({
    createBreedingUseCase: new CreateBreedingUseCase(
      breedingUnitOfWork,
      idGenerator,
    ),
    updateBreedingUseCase: new UpdateBreedingUseCase(breedingUnitOfWork),
    deleteBreedingUseCase: new DeleteBreedingUseCase(breedingUnitOfWork),
    getBreedingUseCase: new GetBreedingUseCase(breeding),
    listBreedingUseCase: new ListBreedingUseCase(breeding, animals),
    listUpcomingDeliveriesUseCase: new ListUpcomingDeliveriesUseCase(breeding),
    addMatingUseCase: new AddMatingUseCase(breedingUnitOfWork, idGenerator),
    updateMatingUseCase: new UpdateMatingUseCase(breedingUnitOfWork),
    confirmPregnancyUseCase: new ConfirmPregnancyUseCase(breedingUnitOfWork),
    confirmNotPregnantUseCase: new ConfirmNotPregnantUseCase(
      breedingUnitOfWork,
    ),
    recordPregnancyLossUseCase: new RecordPregnancyLossUseCase(
      breedingUnitOfWork,
    ),
    recordDeliveryUseCase: new RecordDeliveryUseCase(breedingUnitOfWork),
    createOffspringUseCase: new CreateOffspringUseCase(
      breedingUnitOfWork,
      idGenerator,
    ),
    linkOffspringUseCase: new LinkOffspringUseCase(
      breedingUnitOfWork,
      idGenerator,
    ),
    unlinkOffspringUseCase: new UnlinkOffspringUseCase(breedingUnitOfWork),
    evaluateCrossUseCase: new EvaluateCrossUseCase(pedigreeReader),
    getAnimalInbreedingUseCase: new GetAnimalInbreedingUseCase(pedigreeReader),
  });

  const syncController = new SyncController({
    pullSyncUseCase: new PullSyncUseCase(infrastructure.syncReader),
    pushSyncUseCase: new PushSyncUseCase(infrastructure.syncUnitOfWork),
  });

  return {
    controllers: {
      sync: syncController,
      breeding: breedingController,
      animal: animalController,
      health: healthController,
      specie: specieController,
      user: userController,
      auth: authController,
    },
  };
};
