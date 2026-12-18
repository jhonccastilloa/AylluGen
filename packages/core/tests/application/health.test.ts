import {
  CreateHealthUseCase,
  UpdateHealthUseCase,
  CompleteHealthUseCase,
  CancelHealthUseCase,
  DeleteHealthUseCase,
  GetHealthUseCase,
  ListHealthUseCase,
  ListUpcomingHealthUseCase,
} from "@ayllugen/core/health/application/use-cases/index";
import type { ICreateHealthInput } from "@ayllugen/core/health/application/use-cases/CreateHealthUseCase";
import type { IUpdateHealthInput } from "@ayllugen/core/health/application/use-cases/UpdateHealthUseCase";
import type { IListHealthInput } from "@ayllugen/core/health/application/use-cases/ListHealthUseCase";
import type { IAnimalSummary } from "@ayllugen/core/animal/domain/ports/AnimalReader";
import { HealthMemoryRepository } from "../../../../tests/helpers/HealthMemoryRepository";
import { AnimalMemoryRepository } from "../../../../tests/helpers/AnimalMemoryRepository";
import { HealthMemoryUnitOfWork } from "../../../../tests/helpers/HealthMemoryUnitOfWork";
import { animalFixture } from "../../../../tests/helpers/animalFixture";

describe("Health core workflows", () => {
  let repository: HealthMemoryRepository;
  let animalRepository: AnimalMemoryRepository;
  let unitOfWork: HealthMemoryUnitOfWork;
  let create: CreateHealthUseCase;
  let update: UpdateHealthUseCase;
  let complete: CompleteHealthUseCase;
  let cancel: CancelHealthUseCase;
  let remove: DeleteHealthUseCase;
  let get: GetHealthUseCase;
  let list: ListHealthUseCase;
  let upcoming: ListUpcomingHealthUseCase;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-14T23:59:59Z"));
    animalRepository = new AnimalMemoryRepository();
    repository = new HealthMemoryRepository(animalRepository.animals);
    unitOfWork = new HealthMemoryUnitOfWork(animalRepository, repository);
    animalRepository.animals.set(
      "animal",
      animalFixture({
        id: "animal",
        userId: "owner",
        code: "A-01",
        crotal: null,
        status: "ACTIVE",
        birthDate: "2020-01-01",
        exitDate: null,
      }),
    );
    animalRepository.animals.set(
      "foreign",
      animalFixture({
        id: "foreign",
        userId: "other",
        code: "B-01",
        crotal: "TAG",
        status: "ACTIVE",
        birthDate: null,
        exitDate: null,
      }),
    );
    let nextId = 0;
    create = new CreateHealthUseCase(unitOfWork, {
      generate: () => `health-${String(++nextId).padStart(3, "0")}`,
    });
    update = new UpdateHealthUseCase(unitOfWork);
    complete = new CompleteHealthUseCase(unitOfWork);
    cancel = new CancelHealthUseCase(unitOfWork);
    remove = new DeleteHealthUseCase(unitOfWork);
    get = new GetHealthUseCase(repository, animalRepository);
    list = new ListHealthUseCase(repository, animalRepository);
    upcoming = new ListUpcomingHealthUseCase(repository, animalRepository);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const scheduled = (changes: Partial<ICreateHealthInput> = {}) =>
    create.execute({
      userId: "owner",
      animalId: "animal",
      type: "CHECKUP",
      title: " Revisión ",
      status: "SCHEDULED",
      scheduledDate: "2026-11-20",
      ...changes,
    });
  const changeAnimal = (changes: Partial<IAnimalSummary>) => {
    animalRepository.animals.set(
      "animal",
      animalFixture(animalRepository.animals.get("animal")!, changes),
    );
  };

  test("creates separate interventions, completes in place and preserves planned dates and notes", async () => {
    const first = await scheduled({ notes: " Observación " });
    const second = await scheduled();
    expect(first.record.id).not.toBe(second.record.id);
    expect(first.record).toMatchObject({
      title: "Revisión",
      status: "SCHEDULED",
      notes: "Observación",
      performedDate: null,
      cancellationReason: null,
    });
    expect(first.animal).toMatchObject({
      id: "animal",
      code: "A-01",
      crotal: null,
    });
    const completed = await complete.execute({
      userId: "owner",
      id: first.record.id,
      performedDate: "2026-11-14",
    });
    expect(completed.record).toMatchObject({
      id: first.record.id,
      scheduledDate: "2026-11-20",
      performedDate: "2026-11-14",
      status: "COMPLETED",
      notes: "Observación",
      createdAt: first.record.createdAt,
    });
    expect(repository.records.size).toBe(2);
    expect(second.record.status).toBe("SCHEDULED");
  });

  test.each(["SOLD", "DECEASED"] as const)(
    "allows retrospective records for %s and checks known date boundaries",
    async (status) => {
      changeAnimal({ status, exitDate: "2026-01-01" });
      for (const performedDate of ["2020-01-01", "2026-01-01"]) {
        const result = await scheduled({
          status: "COMPLETED",
          scheduledDate: null,
          performedDate,
        });
        expect(result.record.performedDate).toBe(performedDate);
      }
      for (const performedDate of ["2019-12-31", "2026-01-02"]) {
        await expect(
          scheduled({ status: "COMPLETED", performedDate }),
        ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
      }
      await expect(scheduled()).rejects.toMatchObject({
        code: "HEALTH_ANIMAL_INACTIVE",
        kind: "conflict",
      });
      changeAnimal({ birthDate: null, exitDate: null });
      await expect(
        scheduled({
          status: "COMPLETED",
          scheduledDate: null,
          performedDate: "1900-01-01",
        }),
      ).resolves.toBeDefined();
    },
  );

  test("checks scheduled chronology even for completed and cancelled corrections", async () => {
    await expect(
      scheduled({ scheduledDate: "2019-12-31" }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
    const first = await scheduled({ scheduledDate: "2020-01-01" });
    await cancel.execute({ userId: "owner", id: first.record.id });
    await expect(
      update.execute({
        userId: "owner",
        id: first.record.id,
        scheduledDate: "2019-01-01",
      }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
    await expect(
      scheduled({
        status: "COMPLETED",
        scheduledDate: "2019-01-01",
        performedDate: "2021-01-01",
      }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
  });

  test("preserves omitted fields, clears optional fields and leaves identity immutable", async () => {
    const first = await scheduled({
      status: "COMPLETED",
      performedDate: "2026-11-10",
      notes: "Nota",
    });
    jest.setSystemTime(new Date("2026-11-15T00:00:00Z"));
    const updated = await update.execute({
      userId: "owner",
      id: first.record.id,
      title: " Corregida ",
      notes: null,
      scheduledDate: null,
    });
    expect(updated.record).toMatchObject({
      id: first.record.id,
      animalId: "animal",
      userId: "owner",
      type: "CHECKUP",
      title: "Corregida",
      status: "COMPLETED",
      performedDate: "2026-11-10",
      notes: null,
      scheduledDate: null,
      createdAt: first.record.createdAt,
    });
    expect(updated.record.updatedAt.getTime()).toBeGreaterThan(
      first.record.updatedAt.getTime(),
    );
    expect(first.record.notes).toBe("Nota");
    await expect(
      update.execute({ userId: "owner", id: first.record.id }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
    await expect(
      update.execute({
        userId: "owner",
        id: first.record.id,
        cancellationReason: null,
      }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
  });

  test("reprograms only active animals but permits text corrections and cancellation after exit", async () => {
    const first = await scheduled();
    await update.execute({
      userId: "owner",
      id: first.record.id,
      scheduledDate: "2026-12-01",
    });
    changeAnimal({ status: "SOLD", exitDate: "2026-11-14" });
    await expect(
      update.execute({
        userId: "owner",
        id: first.record.id,
        scheduledDate: "2026-12-02",
      }),
    ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_INACTIVE" });
    const corrected = await update.execute({
      userId: "owner",
      id: first.record.id,
      notes: "Pendiente",
      scheduledDate: "2026-12-01",
    });
    expect(corrected.record.notes).toBe("Pendiente");
    const cancelled = await cancel.execute({
      userId: "owner",
      id: first.record.id,
      cancellationReason: " Animal vendido ",
    });
    expect(cancelled.record).toMatchObject({
      status: "CANCELLED",
      cancellationReason: "Animal vendido",
      scheduledDate: "2026-12-01",
      performedDate: null,
    });
    const cleared = await update.execute({
      userId: "owner",
      id: first.record.id,
      cancellationReason: null,
    });
    expect(cleared.record.cancellationReason).toBeNull();
  });

  test("can complete pending tasks retrospectively after exit, never after the exit date", async () => {
    const first = await scheduled();
    changeAnimal({ status: "DECEASED", exitDate: "2026-11-10" });
    await expect(
      complete.execute({
        userId: "owner",
        id: first.record.id,
        performedDate: "2026-11-11",
      }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
    expect(repository.records.get(first.record.id)?.status).toBe("SCHEDULED");
    await expect(
      complete.execute({
        userId: "owner",
        id: first.record.id,
        performedDate: "2026-11-10",
      }),
    ).resolves.toMatchObject({ record: { status: "COMPLETED" } });
  });

  test.each(["COMPLETED", "CANCELLED"] as const)(
    "cannot reopen or repeat transitions after %s",
    async (status) => {
      const first = await scheduled();
      const input = { userId: "owner", id: first.record.id };
      if (status === "COMPLETED")
        await complete.execute({ ...input, performedDate: "2026-11-14" });
      else await cancel.execute(input);
      await expect(
        complete.execute({ ...input, performedDate: "2026-11-14" }),
      ).rejects.toMatchObject({
        code: "HEALTH_INVALID_STATE",
        kind: "conflict",
      });
      await expect(cancel.execute(input)).rejects.toMatchObject({
        code: "HEALTH_INVALID_STATE",
      });
      expect(repository.records.get(first.record.id)?.status).toBe(status);
    },
  );

  test("rejects cancelled creation and non-editable fields on pending records", async () => {
    await expect(
      scheduled({ status: "CANCELLED" as ICreateHealthInput["status"] }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
    const first = await scheduled();
    for (const changes of [
      { performedDate: "2026-11-14" },
      { performedDate: null },
      { cancellationReason: null },
      { scheduledDate: null },
    ]) {
      await expect(
        update.execute({
          userId: "owner",
          id: first.record.id,
          ...changes,
        } as IUpdateHealthInput),
      ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
    }
    expect(repository.records.get(first.record.id)).toBe(first.record);
  });

  test("scopes all operations to the owner and treats foreign IDs like missing IDs", async () => {
    const first = await scheduled();
    for (const animalId of ["foreign", "missing"]) {
      await expect(scheduled({ animalId })).rejects.toMatchObject({
        code: "HEALTH_ANIMAL_NOT_FOUND",
      });
      await expect(
        list.execute({ userId: "owner", animalId }),
      ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_NOT_FOUND" });
      await expect(
        upcoming.execute({ userId: "owner", animalId }),
      ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_NOT_FOUND" });
    }
    for (const id of [first.record.id, "missing"]) {
      const input = { userId: "other", id };
      for (const operation of [
        () => get.execute(input.userId, id),
        () => update.execute({ ...input, title: "Ajeno" }),
        () => complete.execute({ ...input, performedDate: "2026-11-14" }),
        () => cancel.execute(input),
        () => remove.execute(input.userId, id),
      ])
        await expect(operation()).rejects.toMatchObject({
          code: "HEALTH_NOT_FOUND",
          kind: "not_found",
        });
    }
    expect(await list.execute({ userId: "other" })).toEqual({
      records: [],
      total: 0,
    });
    expect(await upcoming.execute({ userId: "other" })).toEqual({
      records: [],
      total: 0,
    });
    expect(
      await list.execute({ userId: "other", animalId: "foreign" }),
    ).toEqual({ records: [], total: 0 });
    expect(repository.records.get(first.record.id)).toBe(first.record);
  });

  test.each(["SCHEDULED", "COMPLETED", "CANCELLED"] as const)(
    "physically deletes %s records of inactive animals and returns not found on repeat",
    async (status) => {
      const first = await scheduled();
      if (status === "COMPLETED")
        await complete.execute({
          userId: "owner",
          id: first.record.id,
          performedDate: "2026-11-14",
        });
      if (status === "CANCELLED")
        await cancel.execute({ userId: "owner", id: first.record.id });
      changeAnimal({ status: "SOLD" });
      await remove.execute("owner", first.record.id);
      await expect(
        remove.execute("owner", first.record.id),
      ).rejects.toMatchObject({ code: "HEALTH_NOT_FOUND" });
      expect(repository.records.size).toBe(0);
    },
  );

  test("uses the transaction-local store for all mutations and avoids locks for reads", async () => {
    const transaction = jest.spyOn(unitOfWork, "withOwnerTransaction");
    const spies = [
      jest.spyOn(repository, "findById"),
      jest.spyOn(animalRepository, "findById"),
      jest.spyOn(repository, "create"),
      jest.spyOn(repository, "update"),
      jest.spyOn(repository, "delete"),
    ];
    for (const spy of spies)
      spy.mockImplementation(() => {
        throw new Error("Use the transaction store");
      });
    const first = await scheduled();
    await update.execute({
      userId: "owner",
      id: first.record.id,
      title: "Corregida",
    });
    await complete.execute({
      userId: "owner",
      id: first.record.id,
      performedDate: "2026-11-14",
    });
    const second = await scheduled();
    await cancel.execute({ userId: "owner", id: second.record.id });
    await remove.execute("owner", second.record.id);
    expect(transaction).toHaveBeenCalledTimes(6);
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    transaction.mockClear();
    await get.execute("owner", first.record.id);
    await list.execute({ userId: "owner" });
    await upcoming.execute({ userId: "owner" });
    expect(transaction).not.toHaveBeenCalled();
  });

  test("combines all history filters, excludes null dates and preserves totals beyond the final page", async () => {
    await scheduled({
      status: "COMPLETED",
      scheduledDate: null,
      performedDate: "2026-11-10",
    });
    const first = await scheduled({
      status: "COMPLETED",
      scheduledDate: "2026-11-01",
      performedDate: "2026-11-10",
    });
    const second = await scheduled({
      status: "COMPLETED",
      scheduledDate: "2026-11-01",
      performedDate: "2026-11-10",
    });
    await scheduled({
      status: "COMPLETED",
      type: "TREATMENT",
      scheduledDate: "2026-11-01",
      performedDate: "2026-11-10",
    });
    await scheduled({ scheduledDate: "2026-11-01" });
    const query: IListHealthInput = {
      userId: "owner",
      animalId: "animal",
      type: "CHECKUP",
      status: "COMPLETED",
      scheduledFrom: "2026-11-01",
      scheduledTo: "2026-11-01",
      performedFrom: "2026-11-10",
      performedTo: "2026-11-10",
      limit: 1,
    };
    const page = await list.execute(query);
    expect(page.records.map((result) => result.record.id)).toEqual([
      first.record.id,
    ]);
    expect(page.total).toBe(2);
    expect(
      (await list.execute({ ...query, offset: 1 })).records[0].record.id,
    ).toBe(second.record.id);
    expect(await list.execute({ ...query, offset: 20 })).toEqual({
      records: [],
      total: 2,
    });
    expect((await list.execute({ userId: "owner" })).total).toBe(5);
    expect((await list.execute({ userId: "owner", status: "ALL" })).total).toBe(
      5,
    );
  });

  test("orders history by creation rather than execution and reads current animal summaries", async () => {
    const first = await scheduled({
      status: "COMPLETED",
      performedDate: "2026-11-14",
    });
    jest.setSystemTime(new Date("2026-11-15T00:00:00Z"));
    const second = await scheduled({
      status: "COMPLETED",
      performedDate: "2020-01-01",
    });
    changeAnimal({ code: "NEW", status: "SOLD" });
    const page = await list.execute({ userId: "owner" });
    expect(page.records.map((result) => result.record.id)).toEqual([
      second.record.id,
      first.record.id,
    ]);
    expect(page.records[0].animal).toMatchObject({
      code: "NEW",
      status: "SOLD",
    });
    expect((await get.execute("owner", first.record.id)).animal.code).toBe(
      "NEW",
    );
  });

  test("agenda includes overdue, today and day 30, respects open ranges and hides inactive animals", async () => {
    const overdue = await scheduled({ scheduledDate: "2020-01-01" });
    const today = await scheduled({ scheduledDate: "2026-11-14" });
    const edge = await scheduled({ scheduledDate: "2026-12-14" });
    const later = await scheduled({ scheduledDate: "2026-12-15" });
    const cancelled = await scheduled({ scheduledDate: "2026-11-14" });
    await cancel.execute({ userId: "owner", id: cancelled.record.id });
    await scheduled({ status: "COMPLETED", performedDate: "2026-11-14" });
    const defaults = await upcoming.execute({ userId: "owner" });
    expect(defaults.records.map((result) => result.record.id)).toEqual([
      overdue.record.id,
      today.record.id,
      edge.record.id,
    ]);
    expect(defaults.total).toBe(3);
    expect(
      (
        await upcoming.execute({ userId: "owner", scheduledFrom: "2026-12-15" })
      ).records.map((result) => result.record.id),
    ).toEqual([later.record.id]);
    expect(
      (
        await upcoming.execute({ userId: "owner", scheduledTo: "2026-11-13" })
      ).records.map((result) => result.record.id),
    ).toEqual([overdue.record.id]);
    expect(
      (
        await upcoming.execute({
          userId: "owner",
          scheduledFrom: "2026-11-14",
          scheduledTo: "2026-11-14",
        })
      ).records.map((result) => result.record.id),
    ).toEqual([today.record.id]);
    expect(
      (await upcoming.execute({ userId: "owner", limit: 1, offset: 1 }))
        .records[0].record.id,
    ).toBe(today.record.id);
    changeAnimal({ status: "DECEASED", exitDate: "2026-11-14" });
    expect(
      await upcoming.execute({ userId: "owner", animalId: "animal" }),
    ).toEqual({ records: [], total: 0 });
    expect((await list.execute({ userId: "owner" })).total).toBe(6);
  });

  test("normalizes repository queries and applies default pagination without rewriting explicit ranges", async () => {
    const query = jest.spyOn(repository, "list");
    await list.execute({ userId: "owner", status: "ALL" });
    expect(query).toHaveBeenLastCalledWith(
      "owner",
      expect.objectContaining({
        status: undefined,
        activeAnimalsOnly: false,
        orderBy: "CREATED_AT_DESC",
        limit: 50,
        offset: 0,
      }),
    );
    await upcoming.execute({ userId: "owner" });
    expect(query).toHaveBeenLastCalledWith(
      "owner",
      expect.objectContaining({
        status: "SCHEDULED",
        activeAnimalsOnly: true,
        scheduledFrom: undefined,
        scheduledTo: "2026-12-14",
        orderBy: "SCHEDULED_DATE_ASC",
        limit: 50,
        offset: 0,
      }),
    );
    await upcoming.execute({ userId: "owner", scheduledFrom: "2027-01-01" });
    expect(query).toHaveBeenLastCalledWith(
      "owner",
      expect.objectContaining({
        scheduledFrom: "2027-01-01",
        scheduledTo: undefined,
      }),
    );
    jest.setSystemTime(new Date("2024-02-01T23:59:59Z"));
    await upcoming.execute({ userId: "owner" });
    expect(query).toHaveBeenLastCalledWith(
      "owner",
      expect.objectContaining({ scheduledTo: "2024-03-02" }),
    );
  });

  test.each<Partial<IListHealthInput>>([
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { offset: -1 },
    { offset: 1.5 },
    { offset: Number.MAX_SAFE_INTEGER + 1 },
    { animalId: " " },
    { type: "OTHER" as IListHealthInput["type"] },
  ])("rejects invalid pagination and common filters: %j", async (changes) => {
    await expect(
      list.execute({ userId: "owner", ...changes }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
    await expect(
      upcoming.execute({ userId: "owner", ...changes }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
  });

  test("validates status and both date intervals while accepting future query dates", async () => {
    await expect(
      list.execute({
        userId: "owner",
        status: "INVALID" as IListHealthInput["status"],
      }),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
    for (const changes of [
      { scheduledFrom: "2026-02-30" },
      { scheduledTo: "" },
      { scheduledFrom: "2026-11-15", scheduledTo: "2026-11-14" },
    ]) {
      await expect(
        list.execute({ userId: "owner", ...changes }),
      ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
      await expect(
        upcoming.execute({ userId: "owner", ...changes }),
      ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
    }
    for (const changes of [
      { performedFrom: "0000-01-01" },
      { performedTo: "2026-02-30" },
      { performedFrom: "2026-11-15", performedTo: "2026-11-14" },
    ])
      await expect(
        list.execute({ userId: "owner", ...changes }),
      ).rejects.toMatchObject({ code: "HEALTH_INVALID_DATES" });
    expect(
      await list.execute({ userId: "owner", performedFrom: "2099-01-01" }),
    ).toEqual({ records: [], total: 0 });
  });
});
