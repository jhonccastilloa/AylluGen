import { z } from "@presentation/http/zod";
import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import {
  createHealthSchema,
  updateHealthSchema,
  completeHealthSchema,
  cancelHealthSchema,
  healthQuerySchema,
  healthUpcomingQuerySchema,
  healthResponseSchema,
  healthPageResponseSchema,
} from "../../../modules/health/presentation/http/healthSchema";

export function registerHealthRoutes(
  registry: OpenAPIRegistry,
  bearerAuth: { name: string },
): void {
  const security = [{ [bearerAuth.name]: [] }];
  const params = z.object({ healthRecordId: z.uuid() });
  const errors = {
    400: {
      description:
        "Entrada inválida o fechas incompatibles con el nacimiento/salida del animal",
    },
    401: { description: "No autenticado" },
    404: {
      description: "Intervención o animal inexistente o ajeno a la cuenta",
    },
    409: {
      description:
        "Estado final, animal inactivo para programación o conflicto de referencias",
    },
  };
  const recordResponse = {
    description:
      "Intervención con resumen actual del animal, fechas YYYY-MM-DD y timestamps ISO",
    content: { "application/json": { schema: healthResponseSchema } },
  };
  const pageResponse = {
    description: "Página de intervenciones y total filtrado antes de paginar",
    content: { "application/json": { schema: healthPageResponseSchema } },
  };

  registry.registerPath({
    method: "post",
    path: "/api/sanity",
    tags: ["Health"],
    security,
    summary: "Programar o registrar una intervención realizada",
    description:
      "status explícito SCHEDULED o COMPLETED. Programar requiere animal activo; se permite registrar historia de vendidos/fallecidos respetando sus fechas. Cada próxima intervención es otro registro independiente.",
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: createHealthSchema } },
      },
    },
    responses: { ...errors, 201: recordResponse },
  });
  registry.registerPath({
    method: "get",
    path: "/api/sanity",
    tags: ["Health"],
    security,
    summary: "Consultar historial sanitario paginado",
    description:
      "Incluye todos los estados por defecto. Filtros combinables con AND y rangos inclusivos; null no coincide con un rango de fechas. Orden createdAt DESC, id ASC. limit y offset solo admiten dígitos decimales. Se rechazan parámetros desconocidos o repetidos.",
    request: { query: healthQuerySchema },
    responses: { ...errors, 200: pageResponse },
  });
  registry.registerPath({
    method: "get",
    path: "/api/sanity/upcoming",
    tags: ["Health"],
    security,
    summary: "Consultar agenda, incluidas tareas vencidas",
    description:
      "Solo SCHEDULED de animales ACTIVE, orden scheduledDate ASC, id ASC. Sin extremos de fecha incluye vencidas, hoy y hasta hoy UTC + 30 días inclusive. Con algún extremo respeta ese intervalo y deja abierto el omitido. Misma paginación que el historial; no admite daysAhead ni status.",
    request: { query: healthUpcomingQuerySchema },
    responses: { ...errors, 200: pageResponse },
  });
  registry.registerPath({
    method: "get",
    path: "/api/sanity/{healthRecordId}",
    tags: ["Health"],
    security,
    summary: "Consultar una intervención",
    request: { params },
    responses: { ...errors, 200: recordResponse },
  });
  registry.registerPath({
    method: "put",
    path: "/api/sanity/{healthRecordId}",
    tags: ["Health"],
    security,
    summary: "Corregir datos o reprogramar una intervención",
    description:
      "Actualización parcial no vacía. Omitido conserva; null limpia solo opcionales. id, animalId, status, propietario y timestamps no son editables. performedDate solo en COMPLETED; cancellationReason solo en CANCELLED. scheduledDate solo admite null en COMPLETED. Reprogramar una pendiente exige animal activo; corregir textos o datos históricos no reabre estados finales.",
    request: {
      params,
      body: {
        required: true,
        content: { "application/json": { schema: updateHealthSchema } },
      },
    },
    responses: { ...errors, 200: recordResponse },
  });
  registry.registerPath({
    method: "post",
    path: "/api/sanity/{healthRecordId}/complete",
    tags: ["Health"],
    security,
    summary: "Completar una intervención programada",
    description:
      "Conserva la fecha programada y registra performedDate. Permite completar retrospectivamente tras venta/fallecimiento respetando las fechas conocidas. Repetir sobre un estado final devuelve 409.",
    request: {
      params,
      body: {
        required: true,
        content: { "application/json": { schema: completeHealthSchema } },
      },
    },
    responses: { ...errors, 200: recordResponse },
  });
  registry.registerPath({
    method: "post",
    path: "/api/sanity/{healthRecordId}/cancel",
    tags: ["Health"],
    security,
    summary: "Cancelar una intervención programada",
    description:
      "Admite {} o cancellationReason opcional, incluso con animal inactivo. Conserva planificación y notas. Repetir sobre un estado final devuelve 409; no permite reabrir.",
    request: {
      params,
      body: {
        required: true,
        content: { "application/json": { schema: cancelHealthSchema } },
      },
    },
    responses: { ...errors, 200: recordResponse },
  });
  registry.registerPath({
    method: "delete",
    path: "/api/sanity/{healthRecordId}",
    tags: ["Health"],
    security,
    summary: "Eliminar físicamente un registro incorrecto",
    description:
      "Admite cualquier estado y animales inactivos; respeta referencias restrictivas. Repetir el borrado devuelve 404.",
    request: { params },
    responses: {
      ...errors,
      204: { description: "Registro eliminado, sin cuerpo" },
    },
  });
}
