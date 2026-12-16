import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "@presentation/http/zod";
import {
  createSpecieSchema,
  specieIdSchema,
  specieResponseSchema,
  updateSpecieSchema,
} from "../../../modules/specie/presentation/http/specieSchema";

export function registerSpeciesRoutes(
  registry: OpenAPIRegistry,
  bearerAuth: { name: string },
): void {
  const common = { tags: ["Species"], security: [{ [bearerAuth.name]: [] }] };
  const params = z.object({ id: specieIdSchema });
  const unauthorized = { description: "No autenticado" };
  const invalid = { description: "Entrada inválida o incompleta" };
  const missing = { description: "Especie inexistente o ajena a la cuenta" };
  const duplicate = {
    description:
      "SPECIE_DUPLICATE: otra especie de la cuenta usa ese nombre, sin distinguir mayúsculas ni espacios exteriores",
  };
  const specie = {
    description: "Especie de la cuenta autenticada",
    content: { "application/json": { schema: specieResponseSchema } },
  };

  registry.registerPath({
    ...common,
    method: "get",
    path: "/api/species",
    summary: "Listar las especies de mi cuenta",
    responses: {
      200: {
        description: "Lista sin paginación, ordenada por nombre",
        content: {
          "application/json": { schema: z.array(specieResponseSchema) },
        },
      },
      401: unauthorized,
    },
  });
  registry.registerPath({
    ...common,
    method: "post",
    path: "/api/species",
    summary: "Registrar una especie",
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: createSpecieSchema } },
      },
    },
    responses: { 201: specie, 400: invalid, 401: unauthorized, 409: duplicate },
  });
  registry.registerPath({
    ...common,
    method: "get",
    path: "/api/species/{id}",
    summary: "Consultar una especie",
    request: { params },
    responses: { 200: specie, 400: invalid, 401: unauthorized, 404: missing },
  });
  registry.registerPath({
    ...common,
    method: "put",
    path: "/api/species/{id}",
    summary: "Actualizar parcialmente una especie",
    description:
      "Enviar al menos name o description. Los campos omitidos conservan su valor.",
    request: {
      params,
      body: {
        required: true,
        content: { "application/json": { schema: updateSpecieSchema } },
      },
    },
    responses: {
      200: specie,
      400: invalid,
      401: unauthorized,
      404: missing,
      409: duplicate,
    },
  });
  registry.registerPath({
    ...common,
    method: "delete",
    path: "/api/species/{id}",
    summary: "Eliminar una especie sin animales asociados",
    request: { params },
    responses: {
      204: { description: "Especie eliminada, sin cuerpo" },
      400: invalid,
      401: unauthorized,
      404: missing,
      409: {
        description:
          "La especie tiene animales asociados, incluidos vendidos o fallecidos",
      },
    },
  });
}
