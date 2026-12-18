import { openApiSpec } from "../../../src/infrastructure/openapi";
import { paginationSchema } from "../../../src/presentation/http/paginationSchema";

describe("HTTP pagination contract", () => {
  test("applies defaults only for omitted fields and accepts inclusive bounds", () => {
    expect(paginationSchema.parse({})).toEqual({ limit: 50, offset: 0 });
    expect(paginationSchema.parse({ limit: "1" })).toEqual({
      limit: 1,
      offset: 0,
    });
    expect(
      paginationSchema.parse({ limit: "100", offset: "9007199254740991" }),
    ).toEqual({
      limit: 100,
      offset: Number.MAX_SAFE_INTEGER,
    });
    for (const value of [null, true, false, ["1"], { value: "1" }]) {
      expect(paginationSchema.safeParse({ offset: value }).success).toBe(false);
    }
  });

  test.each([
    "/api/animals",
    "/api/animals/{id}/children",
    "/api/breedings",
    "/api/breedings/upcoming",
    "/api/sanity",
    "/api/sanity/upcoming",
  ])("OpenAPI publishes integer limits and defaults for GET %s", (path) => {
    const parameters = openApiSpec.paths[path]?.get?.parameters;
    expect(parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          in: "query",
          name: "limit",
          schema: expect.objectContaining({
            type: "integer",
            minimum: 1,
            maximum: 100,
            default: 50,
          }),
        }),
        expect.objectContaining({
          in: "query",
          name: "offset",
          schema: expect.objectContaining({
            type: "integer",
            minimum: 0,
            maximum: Number.MAX_SAFE_INTEGER,
            default: 0,
          }),
        }),
      ]),
    );
  });
});
