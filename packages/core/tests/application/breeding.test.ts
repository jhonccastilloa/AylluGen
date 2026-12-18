import { randomUUID } from "node:crypto";
import {
  CreateAnimalUseCase,
  UpdateAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import {
  AddMatingUseCase,
  ConfirmNotPregnantUseCase,
  ConfirmPregnancyUseCase,
  CreateBreedingUseCase,
  CreateOffspringUseCase,
  DeleteBreedingUseCase,
  GetBreedingUseCase,
  LinkOffspringUseCase,
  ListBreedingUseCase,
  ListUpcomingDeliveriesUseCase,
  RecordDeliveryUseCase,
  RecordPregnancyLossUseCase,
  UnlinkOffspringUseCase,
  UpdateBreedingUseCase,
  UpdateMatingUseCase,
} from "@ayllugen/core/breeding/application/use-cases/index";
import { breedingMemory } from "../../../../tests/helpers/breedingMemory";

const userId = "owner";
const ids = { generate: randomUUID };
const account = { userId, speciesId: "species" };
const deliveryDate = "2024-03-10";
const matingDate = "2023-10-01";

async function setup() {
  const { animals, animalUnit, unit, breeding, write, list } = breedingMemory();
  animalUnit.species.set(account.speciesId, userId);
  const register = new CreateAnimalUseCase(animalUnit, ids);
  const dam = await register.execute({
    ...account,
    sex: "FEMALE",
    code: "D",
    birthDate: "2019-01-01",
  });
  const sire = await register.execute({
    ...account,
    sex: "MALE",
    code: "S",
    birthDate: "2020-01-01",
  });
  const parents = { userId, femaleId: dam.id, maleId: sire.id };
  const create = new CreateBreedingUseCase(unit, ids);
  return {
    animals,
    animalUnit,
    parents,
    register,
    create,
    unit,
    breeding,
    write,
    list,
    mated: () => create.execute({ ...parents, status: "MATED", matingDate }),
    delivered: (liveBirths = 1) =>
      create.execute({
        ...parents,
        status: "DELIVERED",
        deliveryDate,
        liveBirths,
      }),
    get: new GetBreedingUseCase(breeding),
    correct: new UpdateBreedingUseCase(unit),
    confirm: new ConfirmPregnancyUseCase(unit),
    add: new AddMatingUseCase(unit, ids),
    link: new LinkOffspringUseCase(unit, ids),
    unlink: new UnlinkOffspringUseCase(unit),
    newborn: new CreateOffspringUseCase(unit, ids),
    remove: new DeleteBreedingUseCase(unit),
  };
}

describe("Breeding cycles", () => {
  test.each(["SOLD", "DECEASED"] as const)(
    "rejects opening a cycle after %s without a known exit date but accepts a historical delivery",
    async (status) => {
      const { parents, animalUnit, mated, create, delivered } = await setup();
      await new UpdateAnimalUseCase(animalUnit).execute({
        userId,
        id: parents.femaleId,
        status,
      });
      await expect(mated()).rejects.toMatchObject({
        code: "BREEDING_FEMALE_INACTIVE",
      });
      await expect(
        create.execute({
          ...parents,
          status: "PREGNANT",
          confirmationDate: matingDate,
        }),
      ).rejects.toMatchObject({ code: "BREEDING_FEMALE_INACTIVE" });
      await expect(delivered()).resolves.toMatchObject({
        status: "DELIVERED",
        isOpen: false,
        outcomeDate: deliveryDate,
      });
    },
  );

  test("preserves open cycles on exit and enforces known boundaries on retrospective corrections and outcomes", async () => {
    const { parents, animalUnit, correct, create, unit, delivered } =
      await setup();
    const { id } = await create.execute({
      ...parents,
      status: "PREGNANT",
      confirmationDate: matingDate,
    });
    await new UpdateAnimalUseCase(animalUnit).execute({
      userId,
      id: parents.femaleId,
      status: "SOLD",
      exitDate: deliveryDate,
    });
    await expect(
      correct.execute({ userId, id, confirmationNotes: " revisión " }),
    ).resolves.toMatchObject({
      confirmationNotes: "revisión",
      status: "PREGNANT",
    });
    const record = new RecordDeliveryUseCase(unit);
    await expect(
      record.execute({ userId, id, deliveryDate: "2024-03-11", liveBirths: 1 }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
    await expect(
      record.execute({ userId, id, deliveryDate, liveBirths: 1 }),
    ).resolves.toMatchObject({
      status: "DELIVERED",
      confirmationNotes: "revisión",
    });
    await expect(delivered()).resolves.toMatchObject({ status: "DELIVERED" });
    await expect(
      create.execute({
        ...parents,
        status: "DELIVERED",
        deliveryDate: "2024-03-11",
        liveBirths: 1,
      }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
  });

  test("checks sire birth for direct pregnancy and when assigning a previously unknown sire", async () => {
    const { parents, create, correct, get } = await setup();
    const input = {
      ...parents,
      status: "PREGNANT" as const,
      confirmationDate: "2019-12-31",
    };
    await expect(create.execute(input)).rejects.toMatchObject({
      code: "BREEDING_INVALID_DATES",
    });
    const { id } = await create.execute({ ...input, maleId: null });
    await expect(
      correct.execute({ userId, id, maleId: parents.maleId }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
    expect((await get.execute(userId, id)).maleId).toBeNull();
    await expect(
      correct.execute({
        userId,
        id,
        maleId: parents.maleId,
        confirmationDate: "2020-01-01",
      }),
    ).resolves.toMatchObject({ maleId: parents.maleId });
    await expect(
      correct.execute({ userId, id, confirmationDate: input.confirmationDate }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
  });

  test("keeps distinct same-day matings and derives start from the earliest corrected event", async () => {
    const { unit, mated, add, confirm, correct } = await setup();
    const first = await mated();
    const id = first.id;
    const second = await add.execute({
      userId,
      id,
      matingDate,
      notes: " Observación ",
    });
    expect(first.matings).toHaveLength(1);
    expect(second.matings).toHaveLength(2);
    expect(second.matings[1].notes).toBe("Observación");
    expect(second.matings[0].id).not.toBe(second.matings[1].id);
    const changed = await new UpdateMatingUseCase(unit).execute({
      userId,
      id,
      matingId: second.matings[1].id,
      matingDate: "2023-09-25",
      notes: null,
    });
    expect(changed.startDate).toBe("2023-09-25");
    expect(changed.matings[1].notes).toBeNull();
    await expect(
      confirm.execute({ userId, id, confirmationDate: "2023-09-30" }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
    const pregnant = await confirm.execute({
      userId,
      id,
      confirmationDate: "2023-10-10",
      expectedDeliveryDate: "2024-03-01",
      notes: " OK ",
    });
    await expect(add.execute({ userId, id, matingDate })).rejects.toMatchObject(
      { code: "BREEDING_INVALID_STATE" },
    );
    const result = await new RecordDeliveryUseCase(unit).execute({
      userId,
      id,
      deliveryDate,
      liveBirths: 2,
      stillbirths: 1,
    });
    expect(result).toMatchObject({
      status: "DELIVERED",
      confirmationNotes: "OK",
      expectedDeliveryDate: pregnant.expectedDeliveryDate,
      totalBirths: 3,
      offspring: [],
    });
    expect(result.createdAt).toEqual(first.createdAt);
    await expect(
      correct.execute({ userId, id, expectedDeliveryDate: null }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_STATE" });
    await expect(
      correct.execute({ userId, id, outcomeNotes: " Historia " }),
    ).resolves.toMatchObject({ status: "DELIVERED", outcomeNotes: "Historia" });
    await expect(
      new RecordPregnancyLossUseCase(unit).execute({
        userId,
        id,
        outcomeDate: deliveryDate,
      }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_STATE" });
  });

  test("only one open cycle, with a negative result distinct from a loss", async () => {
    const { unit, mated, create, parents } = await setup();
    const { id } = await mated();
    const pregnancy = {
      userId,
      femaleId: parents.femaleId,
      status: "PREGNANT" as const,
      confirmationDate: "2024-01-01",
    };
    await expect(create.execute(pregnancy)).rejects.toMatchObject({
      code: "BREEDING_OPEN_CYCLE",
    });
    const negative = new ConfirmNotPregnantUseCase(unit);
    await expect(
      negative.execute({ userId, id, outcomeDate: matingDate }),
    ).resolves.toMatchObject({ status: "NOT_PREGNANT", isOpen: false });
    const direct = await create.execute(pregnancy);
    expect(direct).toMatchObject({
      matings: [],
      maleId: null,
      startDate: pregnancy.confirmationDate,
    });
    await expect(
      negative.execute({ userId, id: direct.id, outcomeDate: deliveryDate }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_STATE" });
    await expect(
      new RecordPregnancyLossUseCase(unit).execute({
        userId,
        id: direct.id,
        outcomeDate: deliveryDate,
      }),
    ).resolves.toMatchObject({
      status: "PREGNANCY_LOSS",
      confirmationDate: pregnancy.confirmationDate,
    });
  });

  test("direct loss and direct stillborn delivery do not invent a confirmation", async () => {
    const { unit, mated, newborn } = await setup();
    const first = await mated();
    await expect(
      new RecordPregnancyLossUseCase(unit).execute({
        userId,
        id: first.id,
        outcomeDate: matingDate,
      }),
    ).resolves.toMatchObject({ confirmationDate: null });
    const { id } = await mated();
    const record = new RecordDeliveryUseCase(unit);
    await expect(
      record.execute({ userId, id, deliveryDate: matingDate, liveBirths: 1 }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
    await expect(
      record.execute({
        userId,
        id,
        deliveryDate,
        liveBirths: 0,
        stillbirths: 1,
      }),
    ).resolves.toMatchObject({ confirmationDate: null, totalBirths: 1 });
    await expect(
      newborn.execute({ userId, id, code: "C", sex: "MALE" }),
    ).rejects.toMatchObject({ code: "BREEDING_CAPACITY_EXCEEDED" });
  });

  test.each([
    [0, 0],
    [-1, 2],
    [1, 0.1],
    [2147483648, 0],
  ])(
    "rejects invalid birth counts %d + %d",
    async (liveBirths, stillbirths) => {
      const { parents, create } = await setup();
      await expect(
        create.execute({
          ...parents,
          status: "DELIVERED",
          deliveryDate,
          liveBirths,
          stillbirths,
        }),
      ).rejects.toMatchObject({ code: "BREEDING_INVALID_BIRTHS" });
    },
  );

  test("validates calendar days, animal boundaries and natural matings after sire exit", async () => {
    const { animalUnit, parents, create, unit } = await setup();
    await new UpdateAnimalUseCase(animalUnit).execute({
      userId,
      id: parents.maleId,
      status: "SOLD",
      exitDate: "2022-01-01",
    });
    const input = { ...parents, status: "MATED" as const, matingDate };
    for (const date of ["2019-12-31", "2023-02-29", "9999-01-01"]) {
      await expect(
        create.execute({ ...input, matingDate: date }),
      ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
    }
    await expect(
      create.execute({ ...input, method: "NATURAL" }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
    const cycle = await create.execute({
      ...input,
      method: "ARTIFICIAL_INSEMINATION",
    });
    await expect(
      new UpdateMatingUseCase(unit).execute({
        userId,
        id: cycle.id,
        matingId: cycle.matings[0].id,
        method: "NATURAL",
      }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
  });

  test("enforces ownership and compatible sexes, and edits cannot bypass transitions", async () => {
    const { parents, create, mated, correct, get } = await setup();
    await expect(
      create.execute({
        ...parents,
        femaleId: parents.maleId,
        maleId: null,
        status: "MATED",
        matingDate,
      }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_ANIMALS" });
    await expect(
      create.execute({
        ...parents,
        userId: "foreign",
        status: "MATED",
        matingDate,
      }),
    ).rejects.toMatchObject({ code: "BREEDING_ANIMAL_NOT_FOUND" });
    const { id } = await mated();
    await expect(get.execute("foreign", id)).rejects.toMatchObject({
      code: "BREEDING_NOT_FOUND",
    });
    const injected = {
      userId,
      id,
      femaleId: "other",
      status: "DELIVERED",
      maleId: null,
    };
    await expect(correct.execute(injected)).resolves.toMatchObject({
      status: "MATED",
      femaleId: parents.femaleId,
      maleId: null,
    });
  });

  test("scopes history and makes overdue deliveries visible without imposing today's date", async () => {
    const { animals, parents, breeding, list } = await setup();
    const history = new ListBreedingUseCase(breeding, animals);
    const agenda = new ListUpcomingDeliveriesUseCase(breeding);
    await expect(
      history.execute({ userId, animalId: "foreign" }),
    ).rejects.toMatchObject({ code: "BREEDING_ANIMAL_NOT_FOUND" });
    await expect(history.execute({ userId, limit: 101 })).rejects.toMatchObject(
      { code: "BREEDING_INVALID" },
    );
    await expect(
      agenda.execute({
        userId,
        expectedFrom: deliveryDate,
        expectedTo: matingDate,
      }),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_DATES" });
    expect(list).not.toHaveBeenCalled();
    await history.execute({
      ...parents,
      status: "ALL",
      startFrom: matingDate,
      limit: 4,
      offset: 2,
    });
    expect(list).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        femaleId: parents.femaleId,
        maleId: parents.maleId,
        status: undefined,
        orderBy: "START_DATE_DESC",
        limit: 4,
        offset: 2,
        startFrom: matingDate,
      }),
    );
    await agenda.execute(account);
    expect(list).toHaveBeenLastCalledWith(
      userId,
      expect.objectContaining({
        status: "PREGNANT",
        orderBy: "EXPECTED_DELIVERY_ASC",
        activeFemalesOnly: true,
        requireExpectedDate: true,
        expectedFrom: undefined,
        limit: 50,
        offset: 0,
      }),
    );
  });
});

describe("Birth links and animal writes in the same unit of work", () => {
  test("inherits birth data, enforces capacity and preserves the animal on unlink and cycle deletion", async () => {
    const {
      parents,
      delivered,
      newborn,
      correct,
      remove,
      unlink,
      animals,
      link,
    } = await setup();
    const { id } = await delivered();
    const { animal, cycle } = await newborn.execute({
      userId,
      id,
      code: " c ",
      sex: "FEMALE",
    });
    expect(animal).toMatchObject({
      ...account,
      code: "C",
      motherId: parents.femaleId,
      fatherId: parents.maleId,
      birthDate: deliveryDate,
    });
    const linkId = cycle.offspring[0].id;
    expect(linkId).not.toBe(animal.id);
    await expect(
      newborn.execute({ userId, id, code: "B", sex: "MALE" }),
    ).rejects.toMatchObject({ code: "BREEDING_CAPACITY_EXCEEDED" });
    await expect(
      correct.execute({ userId, id, liveBirths: 0, stillbirths: 1 }),
    ).rejects.toMatchObject({ code: "BREEDING_CAPACITY_EXCEEDED" });
    await expect(
      correct.execute({ userId, id, outcomeDate: "2024-04-01" }),
    ).rejects.toMatchObject({ code: "BREEDING_LINKED_OFFSPRING" });
    await expect(remove.execute(userId, id)).rejects.toMatchObject({
      code: "BREEDING_LINKED_OFFSPRING",
    });
    await expect(unlink.execute({ userId, id, linkId })).resolves.toMatchObject(
      { liveBirths: 1, offspring: [] },
    );
    const relink = await link.execute({ userId, id, animalId: animal.id });
    expect(relink.cycle.offspring[0].id).not.toBe(linkId);
    await unlink.execute({ userId, id, linkId: relink.cycle.offspring[0].id });
    await remove.execute(userId, id);
    expect(animals.animals.get(animal.id)).toBe(animal);
  });

  test("only fills missing fields on existing offspring, including a later explicit sire correction", async () => {
    const { register, create, parents, correct, link, animals, animalUnit } =
      await setup();
    const child = await register.execute({
      ...account,
      code: "C",
      sex: "MALE",
      status: "SOLD",
      exitDate: "2024-04-10",
    });
    const { id } = await create.execute({
      userId,
      femaleId: parents.femaleId,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 2,
    });
    const input = { userId, id, animalId: child.id };
    await expect(link.execute(input)).resolves.toMatchObject({
      animal: {
        fatherId: null,
        motherId: parents.femaleId,
        birthDate: deliveryDate,
        status: "SOLD",
      },
    });
    await expect(link.execute(input)).rejects.toMatchObject({
      code: "BREEDING_LINKED_OFFSPRING",
    });
    await correct.execute({ userId, id, maleId: parents.maleId });
    expect(animals.animals.get(child.id)?.fatherId).toBe(parents.maleId);
    await expect(
      correct.execute({ userId, id, maleId: null }),
    ).rejects.toMatchObject({ code: "BREEDING_OFFSPRING_CONFLICT" });
    await expect(
      new UpdateAnimalUseCase(animalUnit).execute({
        userId,
        id: child.id,
        motherId: null,
      }),
    ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
  });

  test("requires explicit registration of the known sire before linking", async () => {
    const { register, parents, create, link, get, animals } = await setup();
    const child = await register.execute({
      ...account,
      code: "C",
      sex: "FEMALE",
      fatherId: parents.maleId,
    });
    const { id } = await create.execute({
      userId,
      femaleId: parents.femaleId,
      status: "DELIVERED",
      deliveryDate,
      liveBirths: 1,
    });
    await expect(
      link.execute({ userId, id, animalId: child.id }),
    ).rejects.toMatchObject({ code: "BREEDING_OFFSPRING_CONFLICT" });
    expect(animals.animals.get(child.id)).toBe(child);
    expect((await get.execute(userId, id)).maleId).toBeNull();
  });

  test("retains Animal chronology validation and rolls back the animal on a failed link write", async () => {
    const { register, delivered, link, animals, write, get } = await setup();
    const child = await register.execute({
      ...account,
      code: "C",
      sex: "FEMALE",
    });
    const { id } = await delivered();
    const input = { userId, id, animalId: child.id };
    animals.healthRecords.set("record", {
      userId,
      animalId: child.id,
      scheduledDate: null,
      performedDate: matingDate,
    });
    await expect(link.execute(input)).rejects.toMatchObject({
      code: "ANIMAL_INVALID_DATES",
    });
    animals.healthRecords.clear();
    write.mockImplementationOnce(() => {
      throw new Error("write failed");
    });
    await expect(link.execute(input)).rejects.toThrow("write failed");
    expect(animals.animals.get(child.id)).toBe(child);
    expect((await get.execute(userId, id)).offspring).toHaveLength(0);
  });
});
