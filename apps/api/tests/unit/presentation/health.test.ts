import { createHttpApi, expectError } from "./httpApi";
import { randomUUID } from "node:crypto";
import { HealthMemoryRepository } from "../../../../../tests/helpers/HealthMemoryRepository";
import { AnimalMemoryRepository } from "../../../../../tests/helpers/AnimalMemoryRepository";
import { HealthMemoryUnitOfWork } from "../../../../../tests/helpers/HealthMemoryUnitOfWork";
import { animalFixture } from "../../../../../tests/helpers/animalFixture";
import { buildInfrastructure } from "../../../src/composition/infrastructure";
import {
  healthResponseSchema,
  healthPageResponseSchema,
} from "../../../src/modules/health/presentation/http/healthSchema";

describe("Health HTTP composition and contract", () => {
  const animalRepository = new AnimalMemoryRepository();
  const repository = new HealthMemoryRepository(animalRepository.animals);
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const animalId = randomUUID();
  const foreignAnimalId = randomUUID();
  const infrastructure = buildInfrastructure();
  infrastructure.repositories.health = repository;
  infrastructure.repositories.animals = animalRepository;
  infrastructure.healthUnitOfWork = new HealthMemoryUnitOfWork(
    animalRepository,
    repository,
  );
  const token = infrastructure.tokens.issue({ userId }).accessToken;
  const otherToken = infrastructure.tokens.issue({
    userId: otherUserId,
  }).accessToken;
  const api = createHttpApi(infrastructure, "/sanity", token);
  const { request } = api;
  beforeAll(api.start);
  afterAll(api.close);
  beforeEach(() => {
    repository.records.clear();
    animalRepository.animals.clear();
    animalRepository.animals.set(
      animalId,
      animalFixture({
        id: animalId,
        userId,
        code: "A-01",
        crotal: null,
        status: "ACTIVE",
        birthDate: "2020-01-01",
        exitDate: null,
      }),
    );
    animalRepository.animals.set(
      foreignAnimalId,
      animalFixture({
        id: foreignAnimalId,
        userId: otherUserId,
        code: "OTHER",
        crotal: "TAG",
        status: "ACTIVE",
        birthDate: null,
        exitDate: null,
      }),
    );
  });
  afterEach(() => jest.restoreAllMocks());
  const create = async (changes: Record<string, unknown> = {}) => {
    const response = await request("POST", "", {
      animalId,
      type: "CHECKUP",
      title: " Revisión ",
      status: "SCHEDULED",
      scheduledDate: "2024-02-29",
      ...changes,
    });
    expect(response.status).toBe(201);
    const raw = await response.json();
    return healthResponseSchema.parse(raw);
  };
  const page = async (query = "") => {
    const response = await request("GET", query);
    expect(response.status).toBe(200);
    return healthPageResponseSchema.parse(await response.json());
  };

  test("mounts through the real container and aggregator and returns only public fields", async () => {
    const first = await create({ notes: " Nota " });
    expect(first).toMatchObject({
      title: "Revisión",
      notes: "Nota",
      status: "SCHEDULED",
      scheduledDate: "2024-02-29",
      performedDate: null,
      cancellationReason: null,
      animal: { id: animalId, code: "A-01", crotal: null, status: "ACTIVE" },
    });
    const response = await request("GET", `/${first.id}`);
    expect(response.status).toBe(200);
    const raw = await response.json();
    const record = healthResponseSchema.parse(raw);
    for (const field of [
      "userId",
      "clientCreatedAt",
      "clientUpdatedAt",
      "date",
      "completed",
      "nextDueDate",
    ])
      expect(raw).not.toHaveProperty(field);
    for (const field of [
      "userId",
      "birthDate",
      "exitDate",
      "fatherId",
      "motherId",
    ])
      expect(record.animal).not.toHaveProperty(field);
    expect((await page()).records[0]).toEqual(first);
  });

  test("returns current animal data for completed history and maps inactive scheduling to 409", async () => {
    const completed = {
      status: "COMPLETED",
      scheduledDate: null,
      performedDate: "2024-03-01",
    };
    const first = await create(completed);
    expect((await create(completed)).id).not.toBe(first.id);
    animalRepository.animals.set(
      animalId,
      animalFixture(animalRepository.animals.get(animalId)!, {
        code: "NEW",
        status: "SOLD",
        exitDate: "2024-03-01",
      }),
    );
    const response = await request("GET", `/${first.id}`);
    expect(response.status).toBe(200);
    const detail = healthResponseSchema.parse(await response.json());
    expect(detail.animal).toMatchObject({ code: "NEW", status: "SOLD" });
    await expectError(
      await request("POST", "", {
        animalId,
        type: "CHECKUP",
        title: "Plan",
        status: "SCHEDULED",
        scheduledDate: "2024-03-01",
      }),
      409,
      "HEALTH_ANIMAL_INACTIVE",
    );
  });

  test("completes in place and maps repeated completion to 409", async () => {
    const first = await create({ scheduledDate: "2099-01-01", notes: "Plan" });
    const response = await request("POST", `/${first.id}/complete`, {
      performedDate: "2024-03-01",
    });
    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toMatchObject({
      id: first.id,
      status: "COMPLETED",
      scheduledDate: "2099-01-01",
      performedDate: "2024-03-01",
      notes: "Plan",
      createdAt: first.createdAt,
    });
    await expectError(
      await request("POST", `/${first.id}/complete`, {
        performedDate: "2024-03-01",
      }),
      409,
      "HEALTH_INVALID_STATE",
    );
  });

  test("cancels with an empty object and corrects nullable cancellation reasons", async () => {
    const first = await create();
    const response = await request("POST", `/${first.id}/cancel`, {});
    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toMatchObject({
      status: "CANCELLED",
      cancellationReason: null,
      scheduledDate: first.scheduledDate,
      performedDate: null,
    });
    const corrected = await request("PUT", `/${first.id}`, {
      cancellationReason: " Cambio de plan ",
    });
    expect(corrected.status).toBe(200);
    expect(await corrected.json()).toMatchObject({
      cancellationReason: "Cambio de plan",
    });
    const cleared = await request("PUT", `/${first.id}`, {
      cancellationReason: null,
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ cancellationReason: null });
    await expectError(
      await request("POST", `/${first.id}/cancel`, {}),
      409,
      "HEALTH_INVALID_STATE",
    );
  });

  test("accepts an empty JSON body as cancellation without a reason", async () => {
    const first = await create();
    const response = await fetch(`${api.url}/${first.id}/cancel`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: "",
    });
    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toMatchObject({
      status: "CANCELLED",
      cancellationReason: null,
    });
  });

  test("supports partial edits and null clearing according to the persisted state", async () => {
    const first = await create({ notes: "Old" });
    const revised = await request("PUT", `/${first.id}`, {
      title: " New ",
      notes: null,
      scheduledDate: "2024-03-01",
    });
    expect(revised.status).toBe(200);
    expect(healthResponseSchema.parse(await revised.json())).toMatchObject({
      title: "New",
      notes: null,
      type: "CHECKUP",
      status: "SCHEDULED",
      scheduledDate: "2024-03-01",
    });
    await expectError(
      request("PUT", `/${first.id}`, { scheduledDate: null }),
      400,
      "HEALTH_INVALID",
    );
    const completion = await request("POST", `/${first.id}/complete`, {
      performedDate: "2024-03-01",
    });
    expect(completion.status).toBe(200);
    const completed = await request("PUT", `/${first.id}`, {
      scheduledDate: null,
      performedDate: "2024-03-02",
    });
    expect(completed.status).toBe(200);
    expect(healthResponseSchema.parse(await completed.json())).toMatchObject({
      status: "COMPLETED",
      scheduledDate: null,
      performedDate: "2024-03-02",
    });
  });

  test("enforces known birth/exit chronology and preserves tasks after animal exit", async () => {
    const first = await create();
    animalRepository.animals.set(
      animalId,
      animalFixture(animalRepository.animals.get(animalId)!, {
        status: "DECEASED",
        exitDate: "2024-03-01",
      }),
    );
    await expectError(
      await request("PUT", `/${first.id}`, { scheduledDate: "2024-03-02" }),
      409,
      "HEALTH_ANIMAL_INACTIVE",
    );
    await expectError(
      await request("POST", `/${first.id}/complete`, {
        performedDate: "2024-03-02",
      }),
      400,
      "HEALTH_INVALID_DATES",
    );
    await expectError(
      await request("POST", `/${first.id}/complete`, {
        performedDate: "2019-12-31",
      }),
      400,
      "HEALTH_INVALID_DATES",
    );
    expect((await page("/upcoming")).total).toBe(0);
    expect((await page()).total).toBe(1);
    const response = await request("POST", `/${first.id}/complete`, {
      performedDate: "2024-03-01",
    });
    expect(response.status).toBe(200);
  });

  test("requires authentication for every operation and scopes foreign IDs to 404", async () => {
    const first = await create();
    const operations: [string, string, unknown?][] = [
      [
        "POST",
        "",
        {
          animalId,
          type: "CHECKUP",
          title: "Plan",
          status: "SCHEDULED",
          scheduledDate: "2024-03-01",
        },
      ],
      ["GET", ""],
      ["GET", "/upcoming"],
      ["GET", `/${first.id}`],
      ["PUT", `/${first.id}`, { title: "Edit" }],
      ["POST", `/${first.id}/complete`, { performedDate: "2024-03-01" }],
      ["POST", `/${first.id}/cancel`, {}],
      ["DELETE", `/${first.id}`],
    ];
    for (const [method, path, body] of operations)
      await expectError(
        request(method, path, body, null),
        401,
        "AUTHENTICATION_ERROR",
      );
    for (const [method, path, body] of operations.filter(([, path]) =>
      path.includes(first.id),
    )) {
      await expectError(
        await request(method, path, body, otherToken),
        404,
        "HEALTH_NOT_FOUND",
      );
    }
    await expectError(
      await request("GET", "", undefined, "invalid"),
      401,
      "INVALID_TOKEN",
    );
    for (const id of [foreignAnimalId, randomUUID()]) {
      await expectError(
        await request("POST", "", {
          animalId: id,
          type: "CHECKUP",
          title: "Plan",
          status: "SCHEDULED",
          scheduledDate: "2024-03-01",
        }),
        404,
        "HEALTH_ANIMAL_NOT_FOUND",
      );
      await expectError(
        await request("GET", `?animalId=${id}`),
        404,
        "HEALTH_ANIMAL_NOT_FOUND",
      );
      await expectError(
        await request("GET", `/upcoming?animalId=${id}`),
        404,
        "HEALTH_ANIMAL_NOT_FOUND",
      );
    }
    expect(
      await (await request("GET", "", undefined, otherToken)).json(),
    ).toEqual({ records: [], total: 0 });
    expect(
      await (
        await request(
          "GET",
          `?animalId=${foreignAnimalId}`,
          undefined,
          otherToken,
        )
      ).json(),
    ).toEqual({ records: [], total: 0 });
  });

  test("filters history with AND, inclusive ranges, pagination and all states by default", async () => {
    const first = await create({
      status: "COMPLETED",
      performedDate: "2024-03-01",
    });
    await create({
      status: "COMPLETED",
      performedDate: "2024-03-01",
      type: "TREATMENT",
    });
    await create({
      status: "COMPLETED",
      performedDate: "2024-03-01",
      scheduledDate: null,
    });
    const cancelled = await create();
    await request("POST", `/${cancelled.id}/cancel`, {});
    const query = `?animalId=${animalId}&type=CHECKUP&status=COMPLETED&scheduledFrom=2024-02-29&scheduledTo=2024-02-29&performedFrom=2024-03-01&performedTo=2024-03-01&limit=1`;
    const result = await page(query);
    expect(result.total).toBe(1);
    expect(result.records[0].id).toBe(first.id);
    expect(await page(`${query}&offset=10`)).toEqual({ records: [], total: 1 });
    expect((await page()).total).toBe(4);
    expect((await page("?status=ALL")).total).toBe(4);
    expect((await page("?status=CANCELLED")).records[0].id).toBe(cancelled.id);
  });

  test("routes /upcoming separately from detail and forwards date bounds and pagination", async () => {
    await create({ scheduledDate: "2024-02-28" });
    const leapDay = await create({ scheduledDate: "2024-02-29" });
    const later = await create({ scheduledDate: "2099-01-01" });
    const bounded = await page(
      "/upcoming?scheduledFrom=2024-02-29&scheduledTo=2024-02-29",
    );
    expect(bounded).toEqual({ records: [leapDay], total: 1 });
    const open = await page(
      "/upcoming?scheduledFrom=2024-02-29&limit=1&offset=1",
    );
    expect(open).toEqual({ records: [later], total: 2 });
  });

  test.each([
    "limit=",
    "limit=0",
    "limit=101",
    "limit=1.5",
    "limit=true",
    "limit=1e2",
    "limit=0x10",
    "limit=%20",
    "offset=",
    "offset=-1",
    "offset=1.5",
    "offset=9007199254740992",
    "offset=false",
    "limit=1&limit=2",
    "limit[]=1",
    "limit[x]=1",
    "animalId=",
    "animalId=bad",
    "type=UNKNOWN",
    "type=CHECKUP&type=TREATMENT",
    "scheduledFrom=",
    "scheduledFrom=2023-02-29",
    "scheduledFrom=0000-01-01",
    "scheduledTo=2024-01-01T00:00:00Z",
    "unknown=x",
    "userId=x",
  ])("rejects malformed scalar query parameters: %s", async (query) => {
    await expectError(
      await request("GET", `?${query}`),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(
      await request("GET", `/upcoming?${query}`),
      400,
      "VALIDATION_ERROR",
    );
  });

  test("validates query-specific filters and rejects reversed intervals", async () => {
    for (const query of [
      "status=",
      "status=UNKNOWN",
      "status=ALL&status=COMPLETED",
      "performedFrom=2024-02-30",
      "completed=false",
    ]) {
      await expectError(
        await request("GET", `?${query}`),
        400,
        "VALIDATION_ERROR",
      );
    }
    for (const query of [
      "status=SCHEDULED",
      "daysAhead=30",
      "performedFrom=2024-01-01",
    ]) {
      await expectError(
        await request("GET", `/upcoming?${query}`),
        400,
        "VALIDATION_ERROR",
      );
    }
    for (const path of [
      "?performedFrom=2024-03-02&performedTo=2024-03-01",
      "?scheduledFrom=2024-03-02&scheduledTo=2024-03-01",
      "/upcoming?scheduledFrom=2024-03-02&scheduledTo=2024-03-01",
    ]) {
      await expectError(
        await request("GET", path),
        400,
        "HEALTH_INVALID_DATES",
      );
    }
  });

  test("discards extra creation and update fields without changing identity or status", async () => {
    const extra = {
      id: randomUUID(),
      userId: otherUserId,
      createdAt: "client",
      clientCreatedAt: "client",
      date: "2024-01-01",
      completed: true,
      nextDueDate: "2024-01-01",
    };
    const first = await create({ ...extra, cancellationReason: "unexpected" });
    expect(first.id).not.toBe(extra.id);
    expect(first).toMatchObject({
      status: "SCHEDULED",
      cancellationReason: null,
    });
    const completed = await create({
      ...extra,
      status: "COMPLETED",
      performedDate: "2024-03-01",
    });
    expect(completed.id).not.toBe(extra.id);
    const updated = await request("PUT", `/${first.id}`, {
      ...extra,
      title: "Nuevo",
      animalId: foreignAnimalId,
      status: "CANCELLED",
    });
    expect(updated.status).toBe(200);
    expect(healthResponseSchema.parse(await updated.json())).toMatchObject({
      id: first.id,
      title: "Nuevo",
      animalId,
      status: "SCHEDULED",
      createdAt: first.createdAt,
    });
    expect(repository.records.get(first.id)?.userId).toBe(userId);
  });

  test("rejects invalid creation shapes and impossible dates", async () => {
    const baseBody = {
      animalId,
      type: "CHECKUP",
      title: "Plan",
      status: "SCHEDULED",
      scheduledDate: "2024-03-01",
    };
    for (const changes of [
      { status: undefined },
      { status: "CANCELLED" },
      { scheduledDate: undefined },
      { scheduledDate: null },
      { performedDate: "2024-03-01" },
      { status: "COMPLETED", performedDate: undefined },
      { title: " " },
      { title: "x".repeat(151) },
      { notes: "" },
      { notes: "x".repeat(2001) },
      { animalId: "invalid" },
      { type: "OTHER" },
      { scheduledDate: "2023-02-29" },
    ])
      await expectError(
        await request("POST", "", { ...baseBody, ...changes }),
        400,
        "VALIDATION_ERROR",
      );
    await expectError(
      await request("POST", "", {
        ...baseBody,
        status: "COMPLETED",
        performedDate: "9999-12-31",
      }),
      400,
      "HEALTH_INVALID_DATES",
    );
    expect(repository.records.size).toBe(0);
  });

  test("rejects empty updates, identity changes and unexpected action fields", async () => {
    const first = await create();
    for (const body of [
      {},
      { animalId },
      { id: first.id },
      { status: "COMPLETED" },
      { userId },
      { updatedAt: "2024-01-01T00:00:00Z" },
      { performedDate: null },
      { title: null },
      { type: null },
    ]) {
      await expectError(
        await request("PUT", `/${first.id}`, body),
        400,
        "VALIDATION_ERROR",
      );
    }
    for (const body of [
      {},
      { performedDate: null },
      { performedDate: "2024-02-30" },
      { performedDate: "2024-03-01", notes: "Unexpected" },
    ]) {
      await expectError(
        await request("POST", `/${first.id}/complete`, body),
        400,
        "VALIDATION_ERROR",
      );
    }
    for (const body of [
      { status: "CANCELLED" },
      { cancelationReason: "Typo" },
      { cancellationReason: " " },
      { cancellationReason: "x".repeat(501) },
      { notes: "Unexpected" },
    ]) {
      await expectError(
        await request("POST", `/${first.id}/cancel`, body),
        400,
        "VALIDATION_ERROR",
      );
    }
    await expectError(
      await request("POST", `/${first.id}/cancel`),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(
      await request("GET", "/not-a-uuid"),
      400,
      "VALIDATION_ERROR",
    );
    expect(repository.records.get(first.id)?.status).toBe("SCHEDULED");
  });

  test("deletes physically with 204 and returns 404 when repeated", async () => {
    const first = await create();
    expect((await request("POST", `/${first.id}/cancel`, {})).status).toBe(200);
    animalRepository.animals.set(
      animalId,
      animalFixture(animalRepository.animals.get(animalId)!, {
        status: "SOLD",
      }),
    );
    const response = await request("DELETE", `/${first.id}`);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    await expectError(
      await request("DELETE", `/${first.id}`),
      404,
      "HEALTH_NOT_FOUND",
    );
  });

  test("keeps unexpected persistence errors private", async () => {
    jest
      .spyOn(repository, "list")
      .mockRejectedValueOnce(new Error("private SQL credentials"));
    const response = await request("GET");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "Error interno del servidor.",
      code: "INTERNAL_SERVER_ERROR",
    });
  });
});
