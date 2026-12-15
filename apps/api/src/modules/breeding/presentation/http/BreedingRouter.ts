import { Router } from "express";
import type { Request, RequestHandler } from "express";
import type { HttpResult } from "../../../../presentation/http/HttpResult";
import { authMiddleware } from "../../../../presentation/middlewares/auth.middleware";
import validateUserId from "../../../../shared/utils/validateUserId";
import type { BreedingController } from "./BreedingController";

function handle(
  action: (userId: string, req: Request) => Promise<HttpResult<unknown>>,
): RequestHandler {
  return async (req, res) => {
    const result = await action(validateUserId(req), req);
    if (result.statusCode === 204) res.status(204).send();
    else res.status(result.statusCode).json(result.body);
  };
}

export function createBreedingRouter(controller: BreedingController): Router {
  const router = Router();
  router.use(authMiddleware);
  router.post(
    "/",
    handle((user, req) => controller.createBreeding(user, req.body)),
  );
  router.get(
    "/",
    handle((user, req) => controller.listBreeding(user, req.query)),
  );
  router.get(
    "/upcoming",
    handle((user, req) => controller.listUpcoming(user, req.query)),
  );
  router.post(
    "/calculate-coi",
    handle((user, req) => controller.evaluateCross(user, req.body)),
  );
  router.get(
    "/inbreeding/:animalId",
    handle((user, req) => controller.getAnimalInbreeding(user, req.params)),
  );
  router.get(
    "/:breedingId",
    handle((user, req) => controller.getBreeding(user, req.params)),
  );
  router.put(
    "/:breedingId",
    handle((user, req) =>
      controller.updateBreeding(user, req.params, req.body),
    ),
  );
  router.delete(
    "/:breedingId",
    handle((user, req) => controller.deleteBreeding(user, req.params)),
  );
  router.post(
    "/:breedingId/matings",
    handle((user, req) => controller.addMating(user, req.params, req.body)),
  );
  router.put(
    "/:breedingId/matings/:matingId",
    handle((user, req) => controller.updateMating(user, req.params, req.body)),
  );
  router.post(
    "/:breedingId/confirm-pregnancy",
    handle((user, req) =>
      controller.confirmPregnancy(user, req.params, req.body),
    ),
  );
  router.post(
    "/:breedingId/not-pregnant",
    handle((user, req) =>
      controller.confirmNotPregnant(user, req.params, req.body),
    ),
  );
  router.post(
    "/:breedingId/pregnancy-loss",
    handle((user, req) => controller.recordLoss(user, req.params, req.body)),
  );
  router.post(
    "/:breedingId/delivery",
    handle((user, req) =>
      controller.recordDelivery(user, req.params, req.body),
    ),
  );
  router.post(
    "/:breedingId/offspring",
    handle((user, req) =>
      controller.createOffspring(user, req.params, req.body),
    ),
  );
  router.post(
    "/:breedingId/offspring/link",
    handle((user, req) => controller.linkOffspring(user, req.params, req.body)),
  );
  router.delete(
    "/:breedingId/offspring/:linkId",
    handle((user, req) => controller.unlinkOffspring(user, req.params)),
  );
  return router;
}
