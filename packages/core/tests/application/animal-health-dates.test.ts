import {
  CreateAnimalUseCase,
  UpdateAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import { AnimalMemoryRepository } from "../../../../tests/helpers/AnimalMemoryRepository";
import { AnimalMemoryUnitOfWork } from "../../../../tests/helpers/AnimalMemoryUnitOfWork";

describe("Animal corrections respect health history", () => {
  let repository: AnimalMemoryRepository;
  let unitOfWork: AnimalMemoryUnitOfWork;
  let update: UpdateAnimalUseCase;

  beforeEach(async () => {
    repository = new AnimalMemoryRepository();
    unitOfWork = new AnimalMemoryUnitOfWork(repository);
    unitOfWork.species.set("species", "owner");
    await new CreateAnimalUseCase(unitOfWork, {
      generate: () => "animal",
    }).execute({
      userId: "owner",
      speciesId: "species",
      code: "A",
      sex: "FEMALE",
      birthDate: "2020-01-01",
    });
    update = new UpdateAnimalUseCase(unitOfWork);
  });

  test.each(["scheduledDate", "performedDate"] as const)(
    "rejects birth corrections after a known %s and accepts equality",
    async (field) => {
      repository.healthRecords.set("health", {
        userId: "owner",
        animalId: "animal",
        scheduledDate: null,
        performedDate: null,
        [field]: "2021-01-01",
      });
      await expect(
        update.execute({
          userId: "owner",
          id: "animal",
          birthDate: "2021-01-02",
        }),
      ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
      expect(repository.animals.get("animal")?.birthDate).toBe("2020-01-01");
      await expect(
        update.execute({
          userId: "owner",
          id: "animal",
          birthDate: "2021-01-01",
        }),
      ).resolves.toMatchObject({ birthDate: "2021-01-01" });
    },
  );

  test("rejects exit before performed history but permits future planning after exit", async () => {
    repository.healthRecords.set("health", {
      userId: "owner",
      animalId: "animal",
      scheduledDate: "2099-01-01",
      performedDate: "2021-01-01",
    });
    await expect(
      update.execute({
        userId: "owner",
        id: "animal",
        status: "SOLD",
        exitDate: "2020-12-31",
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
    await expect(
      update.execute({
        userId: "owner",
        id: "animal",
        status: "SOLD",
        exitDate: "2021-01-01",
      }),
    ).resolves.toMatchObject({ status: "SOLD", exitDate: "2021-01-01" });
    await expect(
      update.execute({
        userId: "owner",
        id: "animal",
        status: "DECEASED",
        exitDate: "2020-12-31",
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
    await expect(
      update.execute({ userId: "owner", id: "animal", status: "ACTIVE" }),
    ).resolves.toMatchObject({ exitDate: null });
  });

  test("allows unknown dates and ignores records of other owners or animals", async () => {
    repository.healthRecords.set("foreign", {
      userId: "other",
      animalId: "animal",
      scheduledDate: "2010-01-01",
      performedDate: null,
    });
    repository.healthRecords.set("otherAnimal", {
      userId: "owner",
      animalId: "otherAnimal",
      scheduledDate: null,
      performedDate: "2010-01-01",
    });
    await expect(
      update.execute({
        userId: "owner",
        id: "animal",
        birthDate: "2021-01-01",
      }),
    ).resolves.toBeDefined();
    repository.healthRecords.set("health", {
      userId: "owner",
      animalId: "animal",
      scheduledDate: "2021-01-01",
      performedDate: "2022-01-01",
    });
    await expect(
      update.execute({
        userId: "owner",
        id: "animal",
        birthDate: null,
        status: "SOLD",
        exitDate: null,
      }),
    ).resolves.toMatchObject({ birthDate: null, exitDate: null });
  });

  test("queries health only for changed dates, using the transaction-local store", async () => {
    const localConflicts = jest.fn().mockResolvedValue(true);
    const run = unitOfWork.withOwnerTransaction.bind(unitOfWork);
    jest
      .spyOn(unitOfWork, "withOwnerTransaction")
      .mockImplementation((owner, operation) =>
        run(owner, (stores) =>
          operation({ ...stores, health: { hasDateConflict: localConflicts } }),
        ),
      );
    await update.execute({ userId: "owner", id: "animal", code: "NEW" });
    await update.execute({
      userId: "owner",
      id: "animal",
      birthDate: "2020-01-01",
    });
    expect(localConflicts).not.toHaveBeenCalled();
    await expect(
      update.execute({
        userId: "owner",
        id: "animal",
        birthDate: "2021-01-01",
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_INVALID_DATES" });
    expect(localConflicts).toHaveBeenCalledWith(
      "owner",
      "animal",
      "2021-01-01",
      null,
    );
    expect(localConflicts).toHaveBeenCalledTimes(1);
  });
});
