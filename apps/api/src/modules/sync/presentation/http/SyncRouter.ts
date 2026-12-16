import { Router, json } from "express";
import { authMiddleware } from "@presentation/middlewares/auth.middleware";
import { config } from "@shared/constants/config";
import validateUserId from "@shared/utils/validateUserId";
import type { SyncController } from "./SyncController";

export function createSyncRouter(controller: SyncController): Router {
  const router = Router();
  router.post("/pull", authMiddleware, json(), async (req, res) => {
    const result = await controller.pull(validateUserId(req), req.body);
    res
      .set("Cache-Control", "no-store")
      .status(result.statusCode)
      .json(result.body);
  });
  router.post(
    "/push",
    authMiddleware,
    json({ limit: config.syncPushLimitMiB * 1024 * 1024 }),
    async (req, res) => {
      if (!req.is("application/json")) {
        res.status(415).json({
          code: "UNSUPPORTED_MEDIA_TYPE",
          error: "Se requiere application/json.",
        });
        return;
      }
      const result = await controller.push(validateUserId(req), req.body);
      res.set("Cache-Control", "no-store").status(result.statusCode).end();
    },
  );
  return router;
}
