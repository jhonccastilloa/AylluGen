import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import {
  CreateAnimalUseCase,
  UpdateAnimalUseCase,
} from "@ayllugen/core/animal/application/use-cases/index";
import { buildContainer } from "../../../src/composition/container";
import { buildInfrastructure } from "../../../src/composition/infrastructure";
import { createRoutes } from "../../../src/presentation/routes";
import { makeErrorHandler } from "../../../src/presentation/middlewares/http-error.middleware";
import type { ILogger } from "../../../src/shared/logging/Logger";
import { breedingMemory } from "../../helpers/breedingMemory";
import {
  breedingResponseSchema,
  breedingPageResponseSchema,
  offspringResponseSchema,
  assessmentResponseSchema,
} from "../../../src/modules/breeding/presentation/http/breedingSchema";

describe("Breeding HTTP contract with real use cases", () => {
  const userId = randomUUID();
  const other = randomUUID();
  const speciesId = randomUUID();
  const infrastructure = buildInfrastructure();
  const token = infrastructure.tokens.issue({
    userId,
    dni: "12345678",
  }).accessToken;
  const foreign = infrastructure.tokens.issue({
    userId: other,
    dni: "87654321",
  }).accessToken;
  const matingDate = "2023-10-01";
  const deliveryDate = "2024-02-29";
  let server: Server;
  let base: string;
  let stores: ReturnType<typeof breedingMemory>;
  let parents: { maleId: string; femaleId: string };

  beforeEach(async () => {
    stores = breedingMemory();
    stores.animalUnit.species.set(speciesId, userId);
    const register = new CreateAnimalUseCase(
      stores.animalUnit,
      infrastructure.idGenerator,
    );
    const father = await register.execute({
      userId,
      speciesId,
      code: "P",
      sex: "MALE",
    });
    const mother = await register.execute({
      userId,
      speciesId,
      code: "M",
      sex: "FEMALE",
    });
    parents = { maleId: father.id, femaleId: mother.id };
    infrastructure.repositories.animals = stores.animals;
    infrastructure.repositories.breeding = stores.breeding;
    infrastructure.animalUnitOfWork = stores.animalUnit;
    infrastructure.breedingUnitOfWork = stores.unit;
    infrastructure.pedigreeReader = {
      loadPedigree: async (owner) =>
        [...stores.animals.animals.values()].filter((a) => a.userId === owner),
    };
    const app = express();
    app.use(express.json());
    app.use("/api", createRoutes(buildContainer(infrastructure).controllers));
    app.use(makeErrorHandler({ error: jest.fn() } as unknown as ILogger));
    server = await new Promise<Server>((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/breedings`;
  });
  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const request = (
    method: string,
    path = "",
    body?: unknown,
    bearer: string | null = token,
  ) =>
    fetch(base + path, {
      method,
      headers: {
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const expectError = async (
    pending: Promise<Response>,
    status: number,
    code: string,
  ) => {
    const response = await pending;
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
  };
  const cycle = async (
    method: string,
    path: string,
    body: unknown,
    status = 200,
  ) => {
    const response = await request(method, path, body);
    expect(response.status).toBe(status);
    return breedingResponseSchema.parse(await response.json());
  };
  const create = () =>
    cycle("POST", "", { ...parents, status: "MATED", matingDate }, 201);

  test("maps direct pregnancy date conflicts to 400 and inactive openings to 409", async () => {
    const update = new UpdateAnimalUseCase(stores.animalUnit);
    await update.execute({
      userId,
      id: parents.maleId,
      birthDate: "2024-01-01",
    });
    const pregnancy = {
      ...parents,
      status: "PREGNANT",
      confirmationDate: matingDate,
    };
    await expectError(
      request("POST", "", pregnancy),
      400,
      "BREEDING_INVALID_DATES",
    );
    await update.execute({ userId, id: parents.femaleId, status: "DECEASED" });
    await expectError(
      request("POST", "", { ...pregnancy, maleId: null }),
      409,
      "BREEDING_FEMALE_INACTIVE",
    );
    await expectError(
      request("POST", "", {
        femaleId: parents.femaleId,
        status: "MATED",
        matingDate,
      }),
      409,
      "BREEDING_FEMALE_INACTIVE",
    );
  });

  test("bounds all note inputs and retains prior events across transitions and linkage", async () => {
    const max = "x".repeat(2000);
    const over = max + "x";
    const initial = { ...parents, status: "MATED", matingDate };
    await expectError(
      request("POST", "", { ...initial, notes: over }),
      400,
      "VALIDATION_ERROR",
    );
    const first = await cycle(
      "POST",
      "",
      { ...initial, notes: ` ${max} ` },
      201,
    );
    const path = `/${first.id}`;
    for (const body of [{ confirmationNotes: over }, { outcomeNotes: over }])
      await expectError(request("PUT", path, body), 400, "VALIDATION_ERROR");
    await expectError(
      request("PUT", `${path}/matings/${first.matings[0].id}`, { notes: over }),
      400,
      "VALIDATION_ERROR",
    );
    const pregnancy = {
      confirmationDate: "2024-01-01",
      expectedDeliveryDate: "2024-03-01",
    };
    await expectError(
      request("POST", `${path}/confirm-pregnancy`, {
        ...pregnancy,
        notes: over,
      }),
      400,
      "VALIDATION_ERROR",
    );
    await cycle("POST", `${path}/confirm-pregnancy`, {
      ...pregnancy,
      notes: max,
    });
    const delivery = { deliveryDate, liveBirths: 1 };
    await expectError(
      request("POST", `${path}/delivery`, { ...delivery, notes: over }),
      400,
      "VALIDATION_ERROR",
    );
    await cycle("POST", `${path}/delivery`, { ...delivery, notes: max });
    const linked = await request("POST", `${path}/offspring`, {
      sex: "MALE",
      code: "C",
    });
    expect(linked.status).toBe(201);
    expect(
      offspringResponseSchema.parse(await linked.json()).cycle,
    ).toMatchObject({
      id: first.id,
      ...parents,
      ...pregnancy,
      createdAt: first.createdAt,
      matings: first.matings,
      confirmationNotes: max,
      outcomeNotes: max,
      outcomeDate: deliveryDate,
    });
  });

  test("requires a token before route validation and hides foreign cycles, animals and pedigrees", async () => {
    const { id } = await create();
    for (const [method, path] of [
      ["GET", ""],
      ["GET", "/upcoming"],
      ["POST", "/calculate-coi"],
      ["POST", "/bad/delivery"],
      ["DELETE", `/${id}`],
    ]) {
      await expectError(
        request(method, path, undefined, null),
        401,
        "AUTHENTICATION_ERROR",
      );
    }
    await expectError(
      request("GET", `/${id}`, undefined, foreign),
      404,
      "BREEDING_NOT_FOUND",
    );
    await expectError(
      request(
        "POST",
        `/${id}/not-pregnant`,
        { outcomeDate: deliveryDate },
        foreign,
      ),
      404,
      "BREEDING_NOT_FOUND",
    );
    await expectError(
      request("DELETE", `/${id}`, undefined, foreign),
      404,
      "BREEDING_NOT_FOUND",
    );
    await expectError(
      request("POST", "/calculate-coi", parents, foreign),
      404,
      "BREEDING_ANIMAL_NOT_FOUND",
    );
    await expectError(
      request("GET", `?animalId=${parents.maleId}`, undefined, foreign),
      404,
      "BREEDING_ANIMAL_NOT_FOUND",
    );
  });

  test("uses route and token identity and keeps transitions out of generic updates", async () => {
    const extras = {
      id: randomUUID(),
      userId: other,
      clientCreatedAt: "offline",
      projectedCOI: 1,
      riskLevel: "RED",
    };
    const first = await cycle(
      "POST",
      "",
      {
        ...parents,
        ...extras,
        status: "MATED",
        matingDate,
        notes: "  Inicial  ",
      },
      201,
    );
    expect(first.id).not.toBe(extras.id);
    expect(first.matings[0].notes).toBe("Inicial");
    const path = `/${first.id}`;
    const updated = await cycle("PUT", path, {
      ...extras,
      femaleId: randomUUID(),
      status: "DELIVERED",
      maleId: null,
    });
    expect(updated).toMatchObject({
      id: first.id,
      maleId: null,
      femaleId: parents.femaleId,
      status: "MATED",
    });
    await expectError(
      request("PUT", path, { status: "PREGNANT" }),
      400,
      "VALIDATION_ERROR",
    );
    const added = await cycle(
      "POST",
      `${path}/matings`,
      { ...extras, matingDate, method: "NATURAL" },
      201,
    );
    const event = `${path}/matings/${added.matings[1].id}`;
    await expectError(
      request("PUT", event, { ...extras }),
      400,
      "VALIDATION_ERROR",
    );
    const corrected = await cycle("PUT", event, {
      ...extras,
      matingDate: "2023-09-20",
      method: null,
    });
    expect(corrected.startDate).toBe("2023-09-20");
    expect(corrected.matings[1].method).toBeNull();
    const pregnant = await cycle("POST", `${path}/confirm-pregnancy`, {
      confirmationDate: "2023-12-01",
      expectedDeliveryDate: "2024-03-01",
    });
    expect(pregnant.status).toBe("PREGNANT");
    await expectError(
      request("POST", `${path}/not-pregnant`, { outcomeDate: deliveryDate }),
      409,
      "BREEDING_INVALID_STATE",
    );
    const result = await cycle("POST", `${path}/delivery`, {
      deliveryDate,
      liveBirths: 2,
      stillbirths: 1,
    });
    expect(result).toMatchObject({
      isOpen: false,
      totalBirths: 3,
      status: "DELIVERED",
      outcomeDate: deliveryDate,
    });
    expect(await cycle("GET", path, undefined)).toEqual(result);
  });

  test("supports negative results, losses, direct pregnancies and deletion without a body", async () => {
    const first = await create();
    const negative = await cycle("POST", `/${first.id}/not-pregnant`, {
      outcomeDate: "2023-11-02",
    });
    expect(negative.status).toBe("NOT_PREGNANT");
    const direct = await cycle(
      "POST",
      "",
      {
        femaleId: parents.femaleId,
        status: "PREGNANT",
        confirmationDate: "2024-01-01",
      },
      201,
    );
    expect(direct).toMatchObject({
      maleId: null,
      matings: [],
      startDate: "2024-01-01",
    });
    const loss = await cycle("POST", `/${direct.id}/pregnancy-loss`, {
      outcomeDate: deliveryDate,
      notes: " Informe ",
    });
    expect(loss).toMatchObject({
      status: "PREGNANCY_LOSS",
      outcomeNotes: "Informe",
    });
    const removed = await request("DELETE", `/${direct.id}`);
    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe("");
    await expectError(
      request("GET", `/${direct.id}`),
      404,
      "BREEDING_NOT_FOUND",
    );
  });

  test("creates, unlinks and relinks by distinct identifiers and returns public cycle and animal DTOs", async () => {
    const birth = await cycle(
      "POST",
      "",
      { ...parents, status: "DELIVERED", deliveryDate, liveBirths: 1 },
      201,
    );
    const path = `/${birth.id}/offspring`;
    const result = await request("POST", path, {
      code: " x ",
      sex: "FEMALE",
      userId: other,
      motherId: randomUUID(),
      birthDate: "2000-01-01",
    });
    expect(result.status).toBe(201);
    const { cycle: linked, animal } = offspringResponseSchema.parse(
      await result.json(),
    );
    expect(animal).toMatchObject({
      code: "X",
      motherId: parents.femaleId,
      fatherId: parents.maleId,
      birthDate: deliveryDate,
      speciesId,
    });
    const link = linked.offspring[0];
    expect(link.animalId).toBe(animal.id);
    expect(link.id).not.toBe(animal.id);
    await expectError(
      request("DELETE", `/${birth.id}`),
      409,
      "BREEDING_LINKED_OFFSPRING",
    );
    await expectError(
      request("DELETE", `${path}/${animal.id}`),
      404,
      "BREEDING_OFFSPRING_NOT_FOUND",
    );
    const unlinked = await cycle("DELETE", `${path}/${link.id}`, undefined);
    expect(unlinked).toMatchObject({ liveBirths: 1, offspring: [] });
    const relink = await request("POST", `${path}/link`, {
      animalId: animal.id,
    });
    expect(relink.status).toBe(201);
    const body = offspringResponseSchema.parse(await relink.json());
    expect(body.animal).toEqual(animal);
    expect(body.cycle.offspring[0].id).not.toBe(link.id);
    await expectError(
      request("POST", path, { code: "Y", sex: "FEMALE" }),
      409,
      "BREEDING_CAPACITY_EXCEEDED",
    );
  });

  test("provides independent projected and individual COI with incomplete lineage", async () => {
    const before = await request("POST", "/calculate-coi", parents);
    expect(before.status).toBe(200);
    expect(assessmentResponseSchema.parse(await before.json())).toMatchObject({
      coi: null,
      riskLevel: "UNKNOWN",
      incomplete: true,
    });
    const { id } = await create();
    await cycle("POST", `/${id}/delivery`, { deliveryDate, liveBirths: 1 });
    const born = await request("POST", `/${id}/offspring`, {
      code: "child",
      sex: "FEMALE",
    });
    const { animal } = offspringResponseSchema.parse(await born.json());
    const projected = await request("POST", "/calculate-coi", {
      maleId: parents.maleId,
      femaleId: animal.id,
    });
    expect(
      assessmentResponseSchema.parse(await projected.json()),
    ).toMatchObject({
      coi: 0.25,
      relationship: "PARENT_OFFSPRING",
      riskLevel: "HIGH",
    });
    const individual = await request("GET", `/inbreeding/${animal.id}`);
    expect(
      assessmentResponseSchema.parse(await individual.json()),
    ).toMatchObject({
      coi: null,
      riskLevel: "UNKNOWN",
      generationsAnalyzed: 1,
    });
  });

  test("forwards scoped filters with numeric pagination and fixes agenda criteria", async () => {
    const first = await create();
    stores.list.mockResolvedValueOnce({
      cycles: [await stores.breeding.findById(userId, first.id)],
      total: 3,
    });
    const page = await request(
      "GET",
      `?animalId=${parents.femaleId}&startFrom=${matingDate}&limit=1&offset=2`,
    );
    expect(breedingPageResponseSchema.parse(await page.json())).toEqual({
      cycles: [first],
      total: 3,
    });
    expect(stores.list).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        animalId: parents.femaleId,
        limit: 1,
        offset: 2,
        startFrom: matingDate,
      }),
    );
    const upcoming = await request(
      "GET",
      `/upcoming?speciesId=${speciesId}&expectedTo=2024-12-31`,
    );
    expect(breedingPageResponseSchema.parse(await upcoming.json())).toEqual({
      cycles: [],
      total: 0,
    });
    expect(stores.list).toHaveBeenLastCalledWith(
      userId,
      expect.objectContaining({
        speciesId,
        status: "PREGNANT",
        activeFemalesOnly: true,
        requireExpectedDate: true,
        expectedTo: "2024-12-31",
        limit: 50,
        offset: 0,
      }),
    );
  });

  test("rejects invalid dates, malformed IDs and unsupported inputs without side effects", async () => {
    for (const body of [
      { status: "NOT_PREGNANT" },
      { status: "MATED", matingDate: "2023-02-29" },
      { status: "PREGNANT", confirmationDate: "0000-01-01" },
      { status: "DELIVERED", deliveryDate, liveBirths: 1.5 },
    ]) {
      await expectError(
        request("POST", "", { ...parents, ...body }),
        400,
        "VALIDATION_ERROR",
      );
    }
    const { id } = await create();
    await expectError(request("GET", "/not-uuid"), 400, "VALIDATION_ERROR");
    await expectError(
      request("PUT", `/${id}/matings/invalid`, { notes: "X" }),
      400,
      "VALIDATION_ERROR",
    );
    for (const path of [
      "?limit=1&limit=2",
      "?userId=x",
      "?status=BAD",
      "/upcoming?status=MATED",
      "/upcoming?offset=-1",
    ])
      await expectError(request("GET", path), 400, "VALIDATION_ERROR");
    await expectError(
      request("GET", "?startFrom=2024-01-02&startTo=2024-01-01"),
      400,
      "BREEDING_INVALID_DATES",
    );
    await expectError(
      request("POST", `/${id}/delivery`, {
        deliveryDate: matingDate,
        liveBirths: 1,
      }),
      400,
      "BREEDING_INVALID_DATES",
    );
    for (const [path, body] of [
      ["/calculate-coi", parents],
      [`/${id}/confirm-pregnancy`, { confirmationDate: deliveryDate }],
      [`/${id}/not-pregnant`, { outcomeDate: deliveryDate }],
      [`/${id}/pregnancy-loss`, { outcomeDate: deliveryDate }],
      [`/${id}/delivery`, { deliveryDate, liveBirths: 1 }],
      [`/${id}/offspring/link`, { animalId: randomUUID() }],
    ] as const)
      await expectError(
        request("POST", path, { ...body, extra: true }),
        400,
        "VALIDATION_ERROR",
      );
    expect(stores.write).not.toHaveBeenCalled();
    expect(stores.list).not.toHaveBeenCalled();
  });
});
