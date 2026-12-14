import type { PrismaClient } from "../../../src/infrastructure/database/prisma/generated/client";
import { HealthPrismaRepository } from "../../../src/modules/health/infrastructure/persistence/HealthPrismaRepository";
import { HealthEntity } from "@ayllugen/core/health/domain/entities/HealthEntity";

const row = {
  id: "health",
  userId: "owner",
  animalId: "animal",
  type: "CHECKUP" as const,
  title: "Revisión",
  status: "COMPLETED" as const,
  scheduledDate: new Date("2024-02-29T00:00:00.000Z"),
  performedDate: new Date("2024-03-01T00:00:00.000Z"),
  notes: null,
  cancellationReason: null,
  createdAt: new Date("2024-03-01T00:00:00.000Z"),
  updatedAt: new Date("2024-03-01T00:00:00.000Z"),
  clientCreatedAt: new Date(),
  clientUpdatedAt: new Date(),
};
const animal = {
  id: "animal",
  userId: "owner",
  code: "A",
  crotal: null,
  status: "SOLD" as const,
  birthDate: new Date("2020-01-01T00:00:00.000Z"),
  exitDate: new Date("2024-03-01T00:00:00.000Z"),
};

describe("Health persistence boundaries", () => {
  test("pushes AND filters, inclusive date ranges, relation selection and history pagination into Prisma", async () => {
    const findMany = jest.fn().mockResolvedValue([{ ...row, animal }]);
    const count = jest.fn().mockResolvedValue(7);
    const repo = new HealthPrismaRepository({
      healthRecord: { findMany, count },
    } as unknown as PrismaClient);
    const result = await repo.list("owner", {
      animalId: "animal",
      type: "CHECKUP",
      status: "COMPLETED",
      scheduledFrom: "2024-02-29",
      scheduledTo: "2024-03-02",
      performedTo: "2024-03-01",
      activeAnimalsOnly: false,
      orderBy: "CREATED_AT_DESC",
      limit: 2,
      offset: 3,
    });
    const call = findMany.mock.calls[0][0];
    expect(call).toMatchObject({
      where: {
        userId: "owner",
        animalId: "animal",
        type: "CHECKUP",
        status: "COMPLETED",
        animal: { userId: "owner" },
        scheduledDate: {
          gte: new Date("2024-02-29T00:00:00Z"),
          lte: new Date("2024-03-02T00:00:00Z"),
        },
        performedDate: { lte: new Date("2024-03-01T00:00:00Z") },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 2,
      skip: 3,
      include: {
        animal: { select: { id: true, code: true, birthDate: true } },
      },
    });
    expect(count).toHaveBeenCalledWith({ where: call.where });
    expect(result.total).toBe(7);
    expect(result.records[0].record.performedDate).toBe("2024-03-01");
    expect(result.records[0].animal.exitDate).toBe("2024-03-01");
    expect(result.records[0].animal).not.toHaveProperty("speciesId");
    expect(result.records[0].record).not.toHaveProperty("clientCreatedAt");
  });

  test("restricts the agenda to active animals and uses scheduled date ordering with open bounds", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(5);
    const repo = new HealthPrismaRepository({
      healthRecord: { findMany, count },
    } as unknown as PrismaClient);
    expect(
      await repo.list("owner", {
        status: "SCHEDULED",
        scheduledFrom: "2024-01-01",
        activeAnimalsOnly: true,
        orderBy: "SCHEDULED_DATE_ASC",
        limit: 50,
        offset: 100,
      }),
    ).toEqual({ records: [], total: 5 });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "SCHEDULED",
          animal: { userId: "owner", status: "ACTIVE" },
          scheduledDate: { gte: new Date("2024-01-01T00:00:00Z") },
          performedDate: undefined,
        }),
        orderBy: [{ scheduledDate: "asc" }, { id: "asc" }],
      }),
    );
  });

  test("maps business values explicitly, clears dates and scopes writes without changing identity or animal", async () => {
    const create = jest.fn().mockResolvedValue(row);
    const update = jest.fn().mockResolvedValue({ ...row, scheduledDate: null });
    const remove = jest.fn().mockResolvedValue(row);
    const repo = new HealthPrismaRepository({
      healthRecord: { create, update, delete: remove },
    } as unknown as PrismaClient);
    const entity = HealthEntity.restore({
      ...row,
      scheduledDate: null,
      performedDate: "2024-03-01",
    });
    const created = await repo.create(entity);
    expect(created.createdAt).toEqual(row.createdAt);
    expect(create.mock.calls[0][0].data).toMatchObject({
      id: "health",
      userId: "owner",
      animalId: "animal",
      performedDate: row.performedDate,
      scheduledDate: null,
    });
    const updated = await repo.update(entity);
    expect(updated.scheduledDate).toBeNull();
    const call = update.mock.calls[0][0];
    expect(call.where).toEqual({ id: "health", userId: "owner" });
    expect(call.data.clientUpdatedAt).toBeInstanceOf(Date);
    for (const field of [
      "id",
      "userId",
      "animalId",
      "createdAt",
      "updatedAt",
      "clientCreatedAt",
      "date",
      "completed",
      "nextDueDate",
    ]) {
      expect(call.data).not.toHaveProperty(field);
    }
    await repo.delete("other", "health");
    expect(remove).toHaveBeenCalledWith({
      where: { id: "health", userId: "other" },
    });
  });
});
