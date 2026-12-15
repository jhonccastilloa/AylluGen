import {
  ListAnimalChildrenUseCase,
  ListAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import { AnimalMemoryRepository } from "../../helpers/AnimalMemoryRepository";
import { animalFixture } from "../../helpers/animalFixture";
import { openApiSpec } from "../../../src/infrastructure/openapi";
import { paginationSchema } from "../../../src/presentation/http/paginationSchema";

describe("Shared pagination contract", () => {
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

  test("Animal validates pagination before reading the parent or listing without HTTP", async () => {
    const repository = new AnimalMemoryRepository();
    const list = new ListAnimalUseCase(repository);
    const children = new ListAnimalChildrenUseCase(repository);
    const findById = jest.spyOn(repository, "findById");
    const query = jest.spyOn(repository, "list");
    const userId = "owner";
    const id = "parent";
    for (const invalid of [
      { limit: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { offset: -1 },
      { offset: 0.5 },
      { offset: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      await expect(list.execute({ userId, ...invalid })).rejects.toMatchObject({
        code: "ANIMAL_INVALID",
      });
      await expect(
        children.execute({ userId, id, ...invalid }),
      ).rejects.toMatchObject({ code: "ANIMAL_INVALID" });
    }
    expect(findById).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    repository.animals.set(
      id,
      animalFixture({
        id,
        userId,
        code: "P",
        crotal: null,
        status: "ACTIVE",
        birthDate: null,
        exitDate: null,
      }),
    );
    await list.execute({ userId });
    await children.execute({ userId, id });
    expect(query).toHaveBeenNthCalledWith(
      1,
      userId,
      expect.objectContaining({ limit: 50, offset: 0, status: "ACTIVE" }),
    );
    expect(query).toHaveBeenNthCalledWith(2, userId, {
      limit: 50,
      offset: 0,
      parentId: id,
    });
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
