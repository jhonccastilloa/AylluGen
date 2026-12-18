import { randomUUID } from "node:crypto";
import { mapHttpError } from "../../src/presentation/errors/mapHttpError";
import { createSyncAccount, createSyncDatabase } from "./sync-database";
import example from "../../../../docs/sync/examples/sync-pull.json";

const create = (...created: unknown[]) => ({
  created,
  updated: [],
  deleted: [],
});
const edit = (...updated: unknown[]) => ({ created: [], updated, deleted: [] });
const remove = (...deleted: string[]) => ({
  created: [],
  updated: [],
  deleted,
});

describe("Health Push with offline animal changes", () => {
  let database: Awaited<ReturnType<typeof createSyncDatabase>>;
  let dni = 88000000;
  beforeAll(async () => {
    database = await createSyncDatabase();
  }, 60000);
  afterAll(async () => database?.close());

  async function fixture() {
    const account = await createSyncAccount(database.db, dni++);
    const species = { ...example.changes.species.updated[0], id: randomUUID() };
    const animal = {
      ...example.changes.animals.updated[0],
      id: randomUUID(),
      species_id: species.id,
    };
    const sold = { ...animal, status: "SOLD", exit_date: "2024-06-09" };
    const scheduled = {
      ...example.changes.health_records.updated[0],
      id: randomUUID(),
      animal_id: animal.id,
    };
    const completed = {
      ...scheduled,
      status: "COMPLETED",
      performed_date: "2024-06-09",
    };
    const cancelled = {
      ...scheduled,
      status: "CANCELLED",
      cancellation_reason: "No disponible",
    };
    const initial = { species: create(species), animals: create(animal) };
    return {
      ...account,
      initial,
      animal,
      sold,
      scheduled,
      completed,
      cancelled,
    };
  }

  test("a new animal, a completed vaccination and a cancelled visit survive Pull and replay", async () => {
    const { push, pull, initial, completed, cancelled } = await fixture();
    const vaccine = {
      ...completed,
      type: "VACCINATION",
      title: "  Vacuna  ",
      notes: "  Primera dosis ",
    };
    const visit = {
      ...cancelled,
      id: randomUUID(),
      cancellation_reason: "  No disponible  ",
    };
    const changes = { health_records: create(vaccine, visit), ...initial };
    await push(changes);
    const first = await pull();
    expect(first.changes.health_records.updated).toEqual([
      { ...vaccine, title: "Vacuna", notes: "Primera dosis" },
      { ...visit, cancellation_reason: "No disponible" },
    ]);
    await push(changes, first.timestamp);
    expect(await pull()).toEqual(first);
  });

  test.each(["COMPLETED", "CANCELLED"])(
    "a scheduled task can become %s but cannot reopen or switch outcomes",
    async (status) => {
      const { push, pull, initial, scheduled, completed, cancelled } =
        await fixture();
      await push({ ...initial, health_records: create(scheduled) });
      const start = await pull();
      const [next, other] =
        status === "COMPLETED"
          ? [completed, cancelled]
          : [cancelled, completed];
      await push({ health_records: edit(next) }, start.timestamp);
      const done = await pull(start.timestamp);
      expect(done.changes.health_records).toEqual(edit(next));
      for (const row of [scheduled, other])
        await expect(
          push({ health_records: edit(row) }, done.timestamp),
        ).rejects.toMatchObject({
          code: "HEALTH_INVALID_STATE",
          target: { table: "health_records", id: scheduled.id },
        });
      await push(
        { health_records: edit({ ...next, notes: "Corrección" }) },
        done.timestamp,
      );
      expect(
        (await pull(done.timestamp)).changes.health_records.updated,
      ).toMatchObject([{ status, notes: "Corrección" }]);
    },
  );

  test("a task may precede the sale in one Push but cannot be scheduled or moved while inactive", async () => {
    const { push, pull, initial, animal, sold, scheduled, completed } =
      await fixture();
    await push(initial);
    const task = { ...scheduled, scheduled_date: "2024-07-01" };
    await push(
      { animals: edit(sold), health_records: create(task) },
      (await pull()).timestamp,
    );
    const after = await pull();
    expect(after.changes.health_records.updated).toEqual([task]);
    const newTask = { ...task, id: randomUUID() };
    for (const changes of [
      create(newTask),
      edit({ ...task, scheduled_date: "2024-07-02" }),
    ])
      await expect(
        push({ health_records: changes }, after.timestamp),
      ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_INACTIVE" });
    await push(
      {
        health_records: edit({
          ...completed,
          scheduled_date: task.scheduled_date,
        }),
      },
      after.timestamp,
    );
    await push(
      { animals: edit(animal), health_records: create(newTask) },
      (await pull()).timestamp,
    );
    expect((await pull()).changes.health_records.updated).toHaveLength(2);
  });

  test("a new inactive animal may have earlier tasks; an existing inactive animal accepts historical care", async () => {
    const { push, pull, initial, sold, scheduled, cancelled, completed } =
      await fixture();
    await push({
      ...initial,
      animals: create({ ...sold, status: "DECEASED" }),
      health_records: create(scheduled),
    });
    const since = (await pull()).timestamp;
    await expect(
      push(
        { health_records: create({ ...cancelled, id: randomUUID() }) },
        since,
      ),
    ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_INACTIVE" });
    const historical = { ...completed, id: randomUUID(), scheduled_date: null };
    await push(
      { health_records: { ...create(historical), updated: [cancelled] } },
      since,
    );
    expect((await pull(since)).changes.health_records).toEqual({
      created: [],
      updated: [historical, cancelled],
      deleted: [],
    });
  });

  test("a newer visit blocks the offline sale and completion together until a reconciled retry", async () => {
    const { push, pull, initial, sold, scheduled, completed } = await fixture();
    await push({ ...initial, health_records: create(scheduled) });
    const offline = await pull();
    const revised = { ...scheduled, notes: "Segunda dosis" };
    await push({ health_records: edit(revised) }, offline.timestamp);
    const current = await pull();

    await expect(
      push(
        { animals: edit(sold), health_records: edit(completed) },
        offline.timestamp,
      ),
    ).rejects.toMatchObject({
      code: "SYNC_CONFLICT",
      target: { table: "health_records", id: scheduled.id },
    });
    expect(await pull()).toEqual(current);

    const merged = { ...completed, notes: revised.notes };
    await push(
      { animals: edit(sold), health_records: edit(merged) },
      current.timestamp,
    );
    const delta = await pull(current.timestamp);
    expect(delta.changes.animals.updated).toEqual([sold]);
    expect(delta.changes.health_records.updated).toEqual([merged]);
  });

  test("joint corrections replace old health dates, but untouched history is still enforced", async () => {
    const { push, pull, initial, animal, completed, cancelled } =
      await fixture();
    const previous = {
      ...cancelled,
      id: randomUUID(),
      scheduled_date: "2024-06-01",
    };
    await push({ ...initial, health_records: create(completed, previous) });
    const start = await pull();
    const correction = { ...animal, birth_date: "2024-06-10" };
    const visit = {
      ...completed,
      scheduled_date: "2024-06-10",
      performed_date: "2024-06-11",
    };
    await expect(
      push(
        { animals: edit(correction), health_records: edit(visit) },
        start.timestamp,
      ),
    ).rejects.toMatchObject({
      code: "ANIMAL_INVALID_DATES",
      target: { id: animal.id },
    });
    expect(await pull()).toEqual(start);
    await push(
      {
        animals: edit(correction),
        health_records: { ...edit(visit), deleted: [previous.id] },
      },
      start.timestamp,
    );
    const delta = await pull(start.timestamp);
    expect(delta.changes.animals.updated).toEqual([correction]);
    expect(delta.changes.health_records).toEqual({
      ...edit(visit),
      deleted: [previous.id],
    });
  });

  test("invalid performed dates report the submitted intervention and roll back the entire change set", async () => {
    const { push, pull, initial, sold, completed } = await fixture();
    await push(initial);
    const before = await pull();
    for (const performed_date of ["2020-01-01", "2024-06-10", "9999-12-31"]) {
      const invalid = { ...completed, id: randomUUID(), performed_date };
      await expect(
        push(
          { animals: edit(sold), health_records: create(completed, invalid) },
          before.timestamp,
        ).catch(mapHttpError),
      ).resolves.toMatchObject({
        statusCode: 400,
        body: {
          code: "HEALTH_INVALID_DATES",
          table: "health_records",
          id: invalid.id,
        },
      });
    }
    expect(await pull()).toEqual(before);
  });

  test("only deletion of the last intervention releases sex corrections and physical deletion", async () => {
    const { push, pull, initial, animal, scheduled, cancelled } =
      await fixture();
    const other = { ...scheduled, id: randomUUID() };
    await push({ ...initial, health_records: create(scheduled, other) });
    const start = await pull();
    const correction = { ...animal, sex: "MALE" };
    await expect(
      push(
        {
          animals: edit(correction),
          health_records: { ...edit(cancelled), deleted: [other.id] },
        },
        start.timestamp,
      ),
    ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    await expect(
      push(
        { animals: remove(animal.id), health_records: remove(other.id) },
        start.timestamp,
      ),
    ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    await push(
      {
        animals: edit(correction),
        health_records: remove(other.id, scheduled.id),
      },
      start.timestamp,
    );
    const fresh = { ...scheduled, id: randomUUID() };
    await push({ health_records: create(fresh) }, (await pull()).timestamp);
    const since = (await pull()).timestamp;
    await push(
      { animals: remove(animal.id), health_records: remove(fresh.id) },
      since,
    );
    const delta = await pull(since);
    expect(delta.changes.animals.deleted).toEqual([animal.id]);
    expect(delta.changes.health_records.deleted).toEqual([fresh.id]);
  });

  test("invalid field combinations, foreign or deleted animals and reassignment never persist", async () => {
    const { push, pull, initial, animal, scheduled } = await fixture();
    const other = await fixture();
    await other.push(other.initial);
    await push(initial);
    const before = await pull();
    await expect(
      push(
        { health_records: create({ ...scheduled, scheduled_date: null }) },
        before.timestamp,
      ),
    ).rejects.toMatchObject({ code: "HEALTH_INVALID" });
    await expect(
      push({ health_records: create(other.scheduled) }, before.timestamp),
    ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_NOT_FOUND" });
    await expect(
      push(
        { animals: remove(animal.id), health_records: create(scheduled) },
        before.timestamp,
      ),
    ).rejects.toMatchObject({ code: "HEALTH_ANIMAL_NOT_FOUND" });
    await push({ health_records: create(scheduled) }, before.timestamp);
    const current = await pull();
    await expect(
      push(
        { health_records: edit({ ...scheduled, animal_id: other.animal.id }) },
        current.timestamp,
      ),
    ).rejects.toMatchObject({ code: "SYNC_IMMUTABLE_FIELD" });
    expect(await pull()).toEqual(current);
  });
});
