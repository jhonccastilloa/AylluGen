import { Router } from "express";
import { authMiddleware } from "../../../../presentation/middlewares/auth.middleware";
import validateUserId from "../../../../shared/utils/validateUserId";
import type { HealthController } from "./HealthController";

export const createHealthRouter = (controller: HealthController): Router => {
  const router = Router();
  router.use(authMiddleware);
  router.post("/", async (req, res) => {
    const result = await controller.createHealth(validateUserId(req), req.body);
    res.status(result.statusCode).json(result.body);
  });
  router.get("/", async (req, res) => {
    const result = await controller.listHealth(validateUserId(req), req.query);
    res.status(result.statusCode).json(result.body);
  });
  router.get("/upcoming", async (req, res) => {
    const result = await controller.listUpcoming(
      validateUserId(req),
      req.query,
    );
    res.status(result.statusCode).json(result.body);
  });
  router.get("/:healthRecordId", async (req, res) => {
    const result = await controller.getHealth(
      validateUserId(req),
      req.params.healthRecordId,
    );
    res.status(result.statusCode).json(result.body);
  });
  router.put("/:healthRecordId", async (req, res) => {
    const result = await controller.updateHealth(
      validateUserId(req),
      req.params.healthRecordId,
      req.body,
    );
    res.status(result.statusCode).json(result.body);
  });
  router.post("/:healthRecordId/complete", async (req, res) => {
    const result = await controller.completeHealth(
      validateUserId(req),
      req.params.healthRecordId,
      req.body,
    );
    res.status(result.statusCode).json(result.body);
  });
  router.post("/:healthRecordId/cancel", async (req, res) => {
    const result = await controller.cancelHealth(
      validateUserId(req),
      req.params.healthRecordId,
      req.body,
    );
    res.status(result.statusCode).json(result.body);
  });
  router.delete("/:healthRecordId", async (req, res) => {
    const result = await controller.deleteHealth(
      validateUserId(req),
      req.params.healthRecordId,
    );
    res.status(result.statusCode).send();
  });
  return router;
};
