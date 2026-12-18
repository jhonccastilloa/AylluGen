import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { SYNC_TABLES } from "@ayllugen/core/sync/domain/constants/SyncConstants";
import { z } from "@presentation/http/zod";
import { config } from "@shared/constants/config";
import {
  syncPullRequestSchema,
  syncPullResponseSchema,
  syncPushRequestSchema,
} from "../../../modules/sync/presentation/http/syncSchema";

export function registerSyncRoutes(
  registry: OpenAPIRegistry,
  bearerAuth: { name: string },
): void {
  const response = registry.register(
    "SyncPullResponse",
    syncPullResponseSchema,
  );
  registry.registerPath({
    method: "post",
    path: "/api/sync/pull",
    tags: ["Sync"],
    security: [{ [bearerAuth.name]: [] }],
    summary: "Descargar los cambios de mi cuenta",
    description:
      "Usar lastPulledAt null o 0 para la descarga inicial. Las altas y ediciones llegan en updated; created siempre está vacío. Configurar WatermelonDB con sendCreatedAsUpdated: true. Guardar timestamp después de aplicar los cambios completos y enviarlo en el siguiente Pull. Es una versión de la cuenta, no una fecha.",
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: syncPullRequestSchema,
            example: { lastPulledAt: null, schemaVersion: 1, migration: null },
          },
        },
      },
    },
    responses: {
      200: {
        description: "Seis colecciones de cambios y su versión de servidor",
        content: { "application/json": { schema: response } },
      },
      400: { description: "Solicitud inválida o esquema incompatible" },
      401: { description: "No autenticado" },
      409: {
        description:
          "SYNC_CURSOR_AHEAD: la marca supera la versión de esta cuenta",
      },
      500: { description: "No se pudo obtener una descarga íntegra" },
    },
  });

  const request = registry.register("SyncPushRequest", syncPushRequestSchema);
  const error = registry.register(
    "SyncPushError",
    z.strictObject({
      code: z.string(),
      error: z.string(),
      table: z.enum(SYNC_TABLES).optional(),
      id: z.uuid().optional(),
      details: z
        .array(
          z.strictObject({ path: z.array(z.string()), message: z.string() }),
        )
        .optional(),
    }),
  );
  const failure = (description: string) => ({
    description,
    content: { "application/json": { schema: error } },
  });
  registry.registerPath({
    method: "post",
    path: "/api/sync/push",
    tags: ["Sync"],
    security: [{ [bearerAuth.name]: [] }],
    summary: "Guardar los cambios locales de mi cuenta",
    description: `Enviar la versión del último Pull aplicado y las colecciones modificadas (máximo ${config.syncPushLimitMiB} MiB). Las altas y ediciones son filas completas; se ignoran _status y _changed. Se confirma todo el envío o se revierte entero. Conservar los cambios locales ante errores.`,
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: request,
            example: { lastPulledAt: 1, changes: {} },
          },
        },
      },
    },
    responses: {
      204: {
        description:
          "Envío confirmado sin cuerpo. La marca solo se actualiza mediante Pull.",
      },
      400: failure("JSON, contrato o datos de negocio inválidos"),
      401: failure("Token de acceso ausente, inválido o vencido"),
      404: failure("Referencia inexistente o no disponible para la cuenta"),
      409: failure(
        "SYNC_CONFLICT requiere otro Pull. SYNC_CURSOR_AHEAD indica una marca futura. Los conflictos de negocio identifican la tabla y el registro que se debe corregir.",
      ),
      413: failure("PAYLOAD_TOO_LARGE: el envío supera el límite configurado"),
      415: failure(
        "Se requiere application/json con una codificación admitida",
      ),
      429: failure("Límite de solicitudes alcanzado"),
      500: failure("No se pudo confirmar el envío"),
    },
  });
}
