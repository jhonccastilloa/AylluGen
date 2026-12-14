import { HealthEntity } from "@ayllugen/core/health/domain/entities/HealthEntity";
import type { IHealthProps } from "@ayllugen/core/health/domain/entities/HealthEntity";

const today = "2026-11-14";
const props = (): IHealthProps => ({
  id: "health",
  userId: "owner",
  animalId: "animal",
  type: "CHECKUP",
  title: " Revisión general ",
  status: "SCHEDULED",
  scheduledDate: "2026-12-01",
  performedDate: null,
  notes: " Observaciones ",
  cancellationReason: null,
  createdAt: new Date("2020-01-01T00:00:00Z"),
  updatedAt: new Date("2020-01-01T00:00:00Z"),
});

describe("Health record entity", () => {
  test("normalizes text and protects mutable inputs and timestamp getters", () => {
    const input = props();
    const record = HealthEntity.create(input, today);
    input.title = "Changed";
    input.createdAt.setUTCFullYear(1990);
    record.updatedAt.setUTCFullYear(1990);
    expect(record.title).toBe("Revisión general");
    expect(record.notes).toBe("Observaciones");
    expect(record.createdAt.getUTCFullYear()).toBe(2020);
    expect(record.updatedAt.getUTCFullYear()).toBe(2020);
  });

  test.each<Partial<IHealthProps>>([
    { status: "SCHEDULED", scheduledDate: "0001-01-01" },
    { status: "SCHEDULED", scheduledDate: "9999-12-31" },
    { status: "COMPLETED", scheduledDate: null, performedDate: today },
    { status: "COMPLETED", performedDate: "2024-02-29" },
    { status: "CANCELLED", cancellationReason: " Motivo " },
  ])("accepts valid states and independent calendar dates: %j", (changes) => {
    const record = HealthEntity.create({ ...props(), ...changes }, today);
    expect(record.status).toBe(changes.status);
    if (changes.cancellationReason)
      expect(record.cancellationReason).toBe("Motivo");
  });

  test.each<Partial<IHealthProps>>([
    { id: " " },
    { userId: " " },
    { animalId: " " },
    { type: "OTHER" as IHealthProps["type"] },
    { status: "UNKNOWN" as IHealthProps["status"] },
    { title: "\t \n" },
    { title: "x".repeat(151) },
    { notes: "" },
    { notes: "x".repeat(2001) },
    { createdAt: new Date(NaN) },
    { updatedAt: new Date(NaN) },
    { scheduledDate: null },
    { performedDate: today },
    { cancellationReason: "Reason" },
    { status: "COMPLETED", performedDate: null },
    { status: "COMPLETED", performedDate: today, cancellationReason: "Reason" },
    { status: "CANCELLED", scheduledDate: null },
    { status: "CANCELLED", performedDate: today },
    { status: "CANCELLED", cancellationReason: " " },
    { status: "CANCELLED", cancellationReason: "x".repeat(501) },
  ])("rejects invalid fields or state combinations: %j", (changes) => {
    expect(() =>
      HealthEntity.create({ ...props(), ...changes }, today),
    ).toThrow(
      expect.objectContaining({ code: "HEALTH_INVALID", kind: "validation" }),
    );
  });

  test.each([
    "2023-02-29",
    "2026-02-30",
    "2026-13-01",
    "0000-01-01",
    "10000-01-01",
    "2026-01-01T00:00:00Z",
    "2026-1-01",
  ])("rejects invalid calendar date %s", (date) => {
    for (const changes of [
      { scheduledDate: date },
      { status: "COMPLETED" as const, performedDate: date },
    ]) {
      expect(() =>
        HealthEntity.create({ ...props(), ...changes }, today),
      ).toThrow(expect.objectContaining({ code: "HEALTH_INVALID_DATES" }));
    }
  });

  test("forbids future performed dates while permitting future planning", () => {
    expect(() =>
      HealthEntity.create(
        { ...props(), status: "COMPLETED", performedDate: "2026-11-15" },
        today,
      ),
    ).toThrow(expect.objectContaining({ code: "HEALTH_INVALID_DATES" }));
    expect(HealthEntity.create(props(), today).scheduledDate).toBe(
      "2026-12-01",
    );
  });

  test("accepts exact text limits and nullable optional text", () => {
    const record = HealthEntity.create(
      {
        ...props(),
        status: "CANCELLED",
        title: "x".repeat(150),
        notes: "x".repeat(2000),
        cancellationReason: "x".repeat(500),
      },
      today,
    );
    expect(record.title).toHaveLength(150);
    expect(record.notes).toHaveLength(2000);
    expect(record.cancellationReason).toHaveLength(500);
    expect(
      HealthEntity.create({ ...props(), notes: null }, today).notes,
    ).toBeNull();
  });

  test("restore trusts persisted values and still copies timestamps", () => {
    const input = props();
    const record = HealthEntity.restore(input);
    input.updatedAt.setUTCFullYear(1990);
    expect(record.title).toBe(" Revisión general ");
    expect(record.updatedAt.getUTCFullYear()).toBe(2020);
  });
});
