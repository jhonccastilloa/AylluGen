import {
  ListAnimalChildrenUseCase,
  ListAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import { AnimalMemoryRepository } from "../../../../tests/helpers/AnimalMemoryRepository";
import { animalFixture } from "../../../../tests/helpers/animalFixture";

describe("Animal pagination", () => {
  const userId = "owner";
  const id = "parent";

  test("rejects invalid pages before reading the parent or listing animals", async () => {
    const repository = new AnimalMemoryRepository();
    const list = new ListAnimalUseCase(repository);
    const children = new ListAnimalChildrenUseCase(repository);
    const findById = jest.spyOn(repository, "findById");
    const query = jest.spyOn(repository, "list");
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
  });

  test("defaults to active animals but includes children in every state", async () => {
    const repository = new AnimalMemoryRepository();
    const query = jest.spyOn(repository, "list");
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
    await new ListAnimalUseCase(repository).execute({ userId });
    await new ListAnimalChildrenUseCase(repository).execute({ userId, id });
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
});
