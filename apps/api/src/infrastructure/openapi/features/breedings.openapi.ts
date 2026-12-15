import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import type { z } from "zod";
import {
  breedingParamsSchema,
  matingParamsSchema,
  offspringParamsSchema,
  inbreedingParamsSchema,
  createBreedingSchema,
  updateBreedingSchema,
  breedingQuerySchema,
  upcomingDeliveriesQuerySchema,
  addMatingSchema,
  updateMatingSchema,
  confirmPregnancySchema,
  outcomeSchema,
  recordDeliverySchema,
  createOffspringSchema,
  linkOffspringSchema,
  evaluateCrossSchema,
  breedingResponseSchema,
  breedingPageResponseSchema,
  offspringResponseSchema,
  assessmentResponseSchema,
} from "../../../modules/breeding/presentation/http/breedingSchema";

export function registerBreedingsRoutes(
  registry: OpenAPIRegistry,
  bearerAuth: { name: string },
): void {
  const base = "/api/breedings";
  const item = `${base}/{breedingId}`;
  const auth = { tags: ["Breeding"], security: [{ [bearerAuth.name]: [] }] };
  const params = breedingParamsSchema;
  const body = (schema: z.ZodType) => ({
    required: true,
    content: { "application/json": { schema } },
  });
  const response = (description: string, schema: z.ZodType) => ({
    description,
    content: { "application/json": { schema } },
  });
  const cycle = response(
    "Ciclo con empadres y vínculos de nacimiento",
    registry.register("BreedingCycle", breedingResponseSchema),
  );
  const page = response(
    "Ciclos y total filtrado antes de paginar",
    registry.register("BreedingPage", breedingPageResponseSchema),
  );
  const offspring = response(
    "Ciclo actualizado y ficha de la cría",
    registry.register("BreedingOffspringResult", offspringResponseSchema),
  );
  const assessment = response(
    "COI, parentesco y alcance de la genealogía",
    registry.register("PedigreeAssessment", assessmentResponseSchema),
  );
  const errors = {
    400: {
      description: "Entrada inválida, fechas o reproductores incompatibles",
    },
    401: { description: "No autenticado" },
    404: {
      description:
        "Ciclo, animal, empadre o vínculo inexistente o ajeno a la cuenta",
    },
  };
  const conflicts = {
    ...errors,
    409: {
      description:
        "Estado incompatible, hembra inactiva al abrir un ciclo, ciclo abierto, cría ya vinculada o capacidad del parto excedida",
    },
  };

  registry.registerPath({
    ...auth,
    method: "post",
    path: base,
    summary: "Iniciar un ciclo reproductivo",
    description:
      "MATED y PREGNANT requieren una hembra activa. DELIVERED admite partos históricos de hembras vendidas o fallecidas. La confirmación no puede preceder al nacimiento conocido del macho. Fechas YYYY-MM-DD.",
    request: { body: body(createBreedingSchema) },
    responses: { ...conflicts, 201: cycle },
  });
  registry.registerPath({
    ...auth,
    method: "get",
    path: base,
    summary: "Consultar historial reproductivo",
    description:
      "Filtros combinables con AND. animalId busca participación como reproductor. Rango inclusivo por primer empadre o, en su ausencia, confirmación o parto. Orden startDate DESC, id ASC.",
    request: { query: breedingQuerySchema },
    responses: { ...errors, 200: page },
  });
  registry.registerPath({
    ...auth,
    method: "get",
    path: `${base}/upcoming`,
    summary: "Consultar próximos partos, incluidos los vencidos",
    description:
      "Gestaciones de hembras activas con fecha estimada. Rango inclusivo, sin límite de fechas por defecto. Orden expectedDeliveryDate ASC, id ASC.",
    request: { query: upcomingDeliveriesQuerySchema },
    responses: { ...errors, 200: page },
  });
  registry.registerPath({
    ...auth,
    method: "post",
    path: `${base}/calculate-coi`,
    summary: "Evaluar un cruce sin registrar un ciclo",
    description:
      "Hasta cinco generaciones por reproductor. El COI se expresa como fracción, no como porcentaje. La evaluación no bloquea el empadre.",
    request: { body: body(evaluateCrossSchema) },
    responses: { ...errors, 200: assessment },
  });
  registry.registerPath({
    ...auth,
    method: "get",
    path: `${base}/inbreeding/{animalId}`,
    summary: "Estimar la consanguinidad individual",
    description:
      "El parentesco corresponde a los progenitores. Si faltan datos, el COI puede ser null y el riesgo UNKNOWN.",
    request: { params: inbreedingParamsSchema },
    responses: { ...errors, 200: assessment },
  });
  registry.registerPath({
    ...auth,
    method: "get",
    path: item,
    summary: "Obtener el ciclo y sus eventos",
    request: { params },
    responses: { ...errors, 200: cycle },
  });
  registry.registerPath({
    ...auth,
    method: "put",
    path: item,
    summary: "Corregir datos de un ciclo",
    description:
      "Actualización parcial. No cambia la hembra ni el estado. outcomeDate corrige la fecha del resultado, incluido el parto si no hay crías vinculadas.",
    request: { params, body: body(updateBreedingSchema) },
    responses: { ...conflicts, 200: cycle },
  });
  registry.registerPath({
    ...auth,
    method: "delete",
    path: item,
    summary: "Eliminar un ciclo sin crías vinculadas",
    request: { params },
    responses: {
      ...conflicts,
      204: {
        description: "Ciclo y empadres eliminados; se conservan los animales",
      },
    },
  });
  registry.registerPath({
    ...auth,
    method: "post",
    path: `${item}/matings`,
    summary: "Añadir un empadre a un ciclo MATED",
    request: { params, body: body(addMatingSchema) },
    responses: { ...conflicts, 201: cycle },
  });
  registry.registerPath({
    ...auth,
    method: "put",
    path: `${item}/matings/{matingId}`,
    summary: "Corregir fecha, método u observaciones de un empadre",
    request: { params: matingParamsSchema, body: body(updateMatingSchema) },
    responses: { ...conflicts, 200: cycle },
  });

  for (const [action, summary, schema] of [
    [
      "confirm-pregnancy",
      "Confirmar gestación en un ciclo MATED",
      confirmPregnancySchema,
    ],
    ["not-pregnant", "Cerrar un ciclo MATED sin gestación", outcomeSchema],
    [
      "pregnancy-loss",
      "Registrar una pérdida en un ciclo abierto",
      outcomeSchema,
    ],
    [
      "delivery",
      "Registrar un parto en un ciclo abierto sin exigir fichas de crías",
      recordDeliverySchema,
    ],
  ] as const) {
    registry.registerPath({
      ...auth,
      method: "post",
      path: `${item}/${action}`,
      summary,
      request: { params, body: body(schema) },
      responses: { ...conflicts, 200: cycle },
    });
  }
  registry.registerPath({
    ...auth,
    method: "post",
    path: `${item}/offspring`,
    summary: "Crear y vincular una cría nacida viva",
    description:
      "La ficha hereda especie, progenitores y nacimiento del parto.",
    request: { params, body: body(createOffspringSchema) },
    responses: { ...conflicts, 201: offspring },
  });
  registry.registerPath({
    ...auth,
    method: "post",
    path: `${item}/offspring/link`,
    summary: "Vincular una cría existente compatible",
    description:
      "Completa los datos de nacimiento faltantes sin reemplazar valores conocidos.",
    request: { params, body: body(linkOffspringSchema) },
    responses: { ...conflicts, 201: offspring },
  });
  registry.registerPath({
    ...auth,
    method: "delete",
    path: `${item}/offspring/{linkId}`,
    summary:
      "Desvincular por UUID del vínculo conservando la ficha y la genealogía",
    request: { params: offspringParamsSchema },
    responses: { ...conflicts, 200: cycle },
  });
}
