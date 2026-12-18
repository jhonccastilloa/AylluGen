// Match the entry point: controllers and their schemas load before Swagger.
import "../../../src/composition/container";
import { openApiSpec } from "../../../src/infrastructure/openapi";

describe("Published API contract", () => {
  const { paths } = openApiSpec;
  const bearer = [{ bearerAuth: [] }];

  test("publishes only active API paths and methods", () => {
    const operations = Object.fromEntries(
      Object.entries(paths).map(([path, methods]) => [
        path,
        Object.keys(methods).sort(),
      ]),
    );
    expect(operations).toEqual({
      "/api/auth/register": ["post"],
      "/api/auth/login": ["post"],
      "/api/auth/refresh": ["post"],
      "/api/auth/logout": ["post"],
      "/api/auth/change-password": ["post"],
      "/api/users/me": ["get"],
      "/api/sync/pull": ["post"],
      "/api/sync/push": ["post"],
      "/api/species": ["get", "post"],
      "/api/species/{id}": ["delete", "get", "put"],
      "/api/animals": ["get", "post"],
      "/api/animals/{id}": ["delete", "get", "put"],
      "/api/animals/{id}/children": ["get"],
      "/api/breedings": ["get", "post"],
      "/api/breedings/upcoming": ["get"],
      "/api/breedings/calculate-coi": ["post"],
      "/api/breedings/inbreeding/{animalId}": ["get"],
      "/api/breedings/{breedingId}": ["delete", "get", "put"],
      "/api/breedings/{breedingId}/matings": ["post"],
      "/api/breedings/{breedingId}/matings/{matingId}": ["put"],
      "/api/breedings/{breedingId}/confirm-pregnancy": ["post"],
      "/api/breedings/{breedingId}/not-pregnant": ["post"],
      "/api/breedings/{breedingId}/pregnancy-loss": ["post"],
      "/api/breedings/{breedingId}/delivery": ["post"],
      "/api/breedings/{breedingId}/offspring": ["post"],
      "/api/breedings/{breedingId}/offspring/link": ["post"],
      "/api/breedings/{breedingId}/offspring/{linkId}": ["delete"],
      "/api/sanity": ["get", "post"],
      "/api/sanity/upcoming": ["get"],
      "/api/sanity/{healthRecordId}": ["delete", "get", "put"],
      "/api/sanity/{healthRecordId}/complete": ["post"],
      "/api/sanity/{healthRecordId}/cancel": ["post"],
    });
  });

  test("publishes calendar dates and deletion conflicts for animals", () => {
    expect(paths["/api/animals"]?.post?.responses[201]).toMatchObject({
      content: {
        "application/json": {
          schema: {
            properties: {
              birthDate: { format: "date" },
              exitDate: { format: "date" },
            },
          },
        },
      },
    });
    expect(paths["/api/animals/{id}"]?.delete?.responses).toHaveProperty("409");
  });

  test("documents authenticated health operations, filters and public history pages", () => {
    for (const [path, methods] of Object.entries(paths)) {
      if (!path.startsWith("/api/sanity")) continue;
      for (const operation of [
        methods?.get,
        methods?.post,
        methods?.put,
        methods?.delete,
      ]) {
        if (!operation) continue;
        expect(operation.security).toEqual(bearer);
        for (const code of ["400", "401", "404", "409"])
          expect(operation.responses).toHaveProperty(code);
        expect(JSON.stringify(operation.responses)).not.toMatch(
          /"(nextDueDate|clientCreatedAt|clientUpdatedAt|userId)"/,
        );
      }
    }
    const history = paths["/api/sanity"]?.get;
    expect(history?.parameters).toContainEqual(
      expect.objectContaining({
        name: "status",
        schema: expect.objectContaining({ default: "ALL" }),
      }),
    );
    expect(history?.parameters).toContainEqual(
      expect.objectContaining({
        name: "performedFrom",
        schema: expect.objectContaining({ type: "string", format: "date" }),
      }),
    );
    expect(history?.responses[200]).toMatchObject({
      content: {
        "application/json": {
          schema: {
            additionalProperties: false,
            properties: {
              total: { type: "integer" },
              records: { items: { additionalProperties: false } },
            },
          },
        },
      },
    });
  });

  test("documents authenticated Pull with a strict request and all six collections", () => {
    const pull = paths["/api/sync/pull"]?.post;
    expect(pull?.security).toEqual(bearer);
    expect(pull?.requestBody).toMatchObject({
      required: true,
      content: {
        "application/json": {
          schema: {
            additionalProperties: false,
            required: ["lastPulledAt", "schemaVersion", "migration"],
            properties: {
              migration: { nullable: true, enum: [null] },
            },
          },
        },
      },
    });
    for (const code of [200, 400, 401, 409, 500])
      expect(pull?.responses).toHaveProperty(String(code));
    expect(openApiSpec.components?.schemas?.SyncPullResponse).toMatchObject({
      additionalProperties: false,
      properties: {
        changes: {
          additionalProperties: false,
          required: expect.arrayContaining([
            "species",
            "animals",
            "health_records",
            "breedings",
            "matings",
            "breeding_offspring",
          ]),
        },
      },
    });
  });

  test("publishes authenticated atomic Push with strict rows, optional collections and no success payload", () => {
    const push = paths["/api/sync/push"]?.post;
    expect(push?.security).toEqual(bearer);
    expect(push?.requestBody).toMatchObject({
      required: true,
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/SyncPushRequest" },
        },
      },
    });
    expect(openApiSpec.components?.schemas?.SyncPushRequest).toMatchObject({
      required: expect.arrayContaining(["changes", "lastPulledAt"]),
      additionalProperties: false,
      properties: {
        lastPulledAt: { type: "integer", minimum: 0, exclusiveMinimum: true },
        changes: {
          additionalProperties: false,
          properties: {
            species: {
              required: ["created", "updated", "deleted"],
              properties: {
                created: {
                  items: {
                    additionalProperties: false,
                    required: expect.arrayContaining([
                      "id",
                      "created_at",
                      "updated_at",
                      "name",
                      "description",
                    ]),
                  },
                },
              },
            },
            animals: expect.anything(),
            health_records: expect.anything(),
            breedings: expect.anything(),
            matings: expect.anything(),
            breeding_offspring: expect.anything(),
          },
        },
      },
    });
    expect(openApiSpec.components?.schemas?.SyncPushRequest).not.toHaveProperty(
      "properties.changes.required",
    );
    expect(push?.responses?.[204]).toBeDefined();
    expect(push?.responses?.[204]).not.toHaveProperty("content");
    for (const code of [400, 401, 404, 409, 413, 415, 429, 500])
      expect(push?.responses?.[code]).toMatchObject({
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/SyncPushError" },
          },
        },
      });
  });

  test("allows extra JSON fields in Auth, creation and partial updates", () => {
    for (const operation of [
      ...["register", "login", "refresh", "logout", "change-password"].map(
        (route) => paths[`/api/auth/${route}`]?.post,
      ),
      paths["/api/species"]?.post,
      paths["/api/species/{id}"]?.put,
      paths["/api/animals"]?.post,
      paths["/api/animals/{id}"]?.put,
      paths["/api/breedings"]?.post,
      paths["/api/breedings/{breedingId}"]?.put,
      paths["/api/breedings/{breedingId}/matings"]?.post,
      paths["/api/breedings/{breedingId}/matings/{matingId}"]?.put,
      paths["/api/breedings/{breedingId}/offspring"]?.post,
      paths["/api/sanity"]?.post,
      paths["/api/sanity/{healthRecordId}"]?.put,
    ]) {
      expect(operation?.requestBody).toMatchObject({
        required: true,
        content: { "application/json": { schema: expect.any(Object) } },
      });
      expect(JSON.stringify(operation?.requestBody)).not.toContain(
        '"additionalProperties":false',
      );
      expect(operation?.responses).toHaveProperty("400");
    }
    expect(paths["/api/auth/change-password"]?.post?.security).toEqual(bearer);
  });

  test.each(["complete", "cancel"])(
    "closes the Health %s request to extra fields",
    (action) => {
      expect(
        paths[`/api/sanity/{healthRecordId}/${action}`]?.post?.requestBody,
      ).toMatchObject({
        required: true,
        content: {
          "application/json": { schema: { additionalProperties: false } },
        },
      });
    },
  );

  test("publishes authenticated Breeding operations with public schemas and explicit actions", () => {
    const base = "/api/breedings";
    const cycle = `${base}/{breedingId}`;
    for (const [path, methods] of Object.entries(paths)) {
      if (!path.startsWith(base)) continue;
      for (const operation of [
        methods?.get,
        methods?.post,
        methods?.put,
        methods?.delete,
      ]) {
        if (!operation) continue;
        expect(operation.security).toEqual(bearer);
        expect(operation.responses).toHaveProperty("401");
        for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
          expect(operation.parameters).toContainEqual(
            expect.objectContaining({
              in: "path",
              name,
              required: true,
              schema: expect.objectContaining({ format: "uuid" }),
            }),
          );
        }
      }
    }
    for (const route of [
      `${base}/calculate-coi`,
      ...[
        "confirm-pregnancy",
        "not-pregnant",
        "pregnancy-loss",
        "delivery",
        "offspring/link",
      ].map((action) => `${cycle}/${action}`),
    ]) {
      expect(paths[route]?.post?.requestBody).toMatchObject({
        required: true,
        content: {
          "application/json": { schema: { additionalProperties: false } },
        },
      });
    }
    expect(paths[cycle]?.delete?.responses[204]).not.toHaveProperty("content");
    expect(
      paths[`${cycle}/offspring/{linkId}`]?.delete?.responses[200],
    ).toHaveProperty("content");
    const schemas = openApiSpec.components?.schemas;
    expect(schemas?.BreedingCycle).toMatchObject({
      additionalProperties: false,
      properties: {
        startDate: { format: "date" },
        offspring: { type: "array" },
        confirmationNotes: { maxLength: 2000 },
        outcomeNotes: { maxLength: 2000 },
        matings: {
          type: "array",
          items: { properties: { notes: { maxLength: 2000 } } },
        },
      },
    });
    for (const action of [
      "matings",
      "confirm-pregnancy",
      "not-pregnant",
      "pregnancy-loss",
      "delivery",
    ]) {
      expect(paths[`${cycle}/${action}`]?.post?.requestBody).toMatchObject({
        content: {
          "application/json": {
            schema: { properties: { notes: { maxLength: 2000 } } },
          },
        },
      });
    }
    expect(schemas?.PedigreeAssessment).toMatchObject({
      properties: {
        coi: { nullable: true, maximum: 1 },
        incomplete: { type: "boolean" },
      },
    });
    expect(JSON.stringify(schemas?.BreedingCycle)).not.toMatch(
      /userId|clientCreatedAt|clientUpdatedAt|projectedCOI/,
    );
  });

  test("documents Species ownership, partial updates, public DTOs and restricted deletion", () => {
    const collection = paths["/api/species"];
    const item = paths["/api/species/{id}"];
    for (const operation of [
      collection?.get,
      collection?.post,
      item?.get,
      item?.put,
      item?.delete,
    ]) {
      expect(operation?.security).toEqual(bearer);
      expect(operation?.responses).toHaveProperty("401");
    }
    for (const operation of [item?.get, item?.put, item?.delete]) {
      expect(operation?.parameters).toMatchObject([
        { in: "path", name: "id", required: true, schema: { format: "uuid" } },
      ]);
      expect(operation?.responses).toHaveProperty("404");
    }
    const dto = {
      type: "object",
      additionalProperties: false,
      properties: {
        id: { format: "uuid" },
        name: { type: "string" },
        description: { nullable: true },
      },
    };
    expect(collection?.get?.responses[200]).toMatchObject({
      content: {
        "application/json": { schema: { type: "array", items: dto } },
      },
    });
    expect(collection?.post?.responses[201]).toMatchObject({
      content: { "application/json": { schema: dto } },
    });
    expect(collection?.post?.requestBody).toMatchObject({
      content: { "application/json": { schema: { required: ["name"] } } },
    });
    expect(item?.put?.requestBody).toMatchObject({
      content: { "application/json": { schema: { minProperties: 1 } } },
    });
    for (const operation of [collection?.post, item?.put]) {
      expect(operation?.responses[409]).toMatchObject({
        description: expect.stringContaining("SPECIE_DUPLICATE"),
      });
    }
    expect(item?.delete?.responses).toHaveProperty("409");
    expect(item?.delete?.responses).toHaveProperty("204");
    expect(item?.delete?.responses[204]).not.toHaveProperty("content");
    expect(JSON.stringify([collection, item])).not.toContain('"userId"');
  });
});
