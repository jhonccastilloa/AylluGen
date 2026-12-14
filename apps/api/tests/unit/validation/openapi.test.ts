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
      "/api/species": ["get", "post"],
      "/api/species/{id}": ["delete", "get", "put"],
      "/api/animals": ["get", "post"],
      "/api/animals/{id}": ["delete", "get", "put"],
      "/api/animals/{id}/children": ["get"],
      "/api/sanity": ["get", "post"],
      "/api/sanity/upcoming": ["get"],
      "/api/sanity/{healthRecordId}": ["delete", "get", "put"],
      "/api/sanity/{healthRecordId}/complete": ["post"],
      "/api/sanity/{healthRecordId}/cancel": ["post"],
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
    expect(item?.delete?.responses).toHaveProperty("409");
    expect(item?.delete?.responses).toHaveProperty("204");
    expect(item?.delete?.responses[204]).not.toHaveProperty("content");
    expect(JSON.stringify([collection, item])).not.toContain('"userId"');
  });
});
