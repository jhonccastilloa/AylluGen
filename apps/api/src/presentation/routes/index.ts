import { Router } from "express";
import { createSpecieRouter } from "../../modules/specie/presentation/http/SpecieRouter";
import type { IContainerControllers } from "../../composition/container";
import { createAuthRouter } from "../../modules/auth/presentation/http/AuthRouter";
import { createUserRouter } from "../../modules/user/presentation/http/UserRouter";
import { createAnimalRouter } from "../../modules/animal/presentation/http/AnimalRouter";
import { createHealthRouter } from "../../modules/health/presentation/http/HealthRouter";
import { createBreedingRouter } from "../../modules/breeding/presentation/http/BreedingRouter";

export const createRoutes = (controllers: IContainerControllers): Router => {
  const router = Router();

  // router.get("/health", healthCheck);
  // router.get("/ready", readyCheck);
  // router.get("/live", liveCheck);
  router.use("/auth", createAuthRouter(controllers.auth));
  router.use("/users", createUserRouter(controllers.user));
  router.use("/animals", createAnimalRouter(controllers.animal));
  router.use("/breedings", createBreedingRouter(controllers.breeding));
  router.use("/sanity", createHealthRouter(controllers.health));
  // router.use("/production", productionRoutes);
  // router.use("/sync", syncRoutes);

  router.use("/species", createSpecieRouter(controllers.specie));

  return router;
};
