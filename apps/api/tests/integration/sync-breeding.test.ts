import { randomUUID } from "node:crypto";
import { createSyncAccount, createSyncDatabase } from "./sync-database";
import { mapHttpError } from "../../src/presentation/errors/mapHttpError";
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

describe("Breeding Push and final animal history", () => {
  let database: Awaited<ReturnType<typeof createSyncDatabase>>;
  let dni = 89000000;
  beforeAll(async () => {
    database = await createSyncDatabase();
  }, 60000);
  afterAll(async () => database?.close());

  async function fixture() {
    const account = await createSyncAccount(database.db, dni++);
    const src = example.changes;
    const species = { ...src.species.updated[0], id: randomUUID() };
    const dam = {
      ...src.animals.updated[0],
      id: randomUUID(),
      species_id: species.id,
    };
    const sire = { ...dam, id: randomUUID(), code: "P01", sex: "MALE" };
    const kid = {
      ...src.animals.updated[1],
      id: randomUUID(),
      species_id: species.id,
      mother_id: dam.id,
    };
    const delivery = {
      ...src.breedings.updated[0],
      id: randomUUID(),
      female_id: dam.id,
    };
    const pregnant = {
      ...delivery,
      status: "PREGNANT",
      outcome_date: null,
      live_births: null,
      stillbirths: null,
    };
    const mated = {
      ...pregnant,
      status: "MATED",
      confirmation_date: null,
      expected_delivery_date: null,
    };
    const mating = {
      ...src.matings.updated[0],
      id: randomUUID(),
      breeding_id: delivery.id,
    };
    const link = {
      ...src.breeding_offspring.updated[0],
      id: randomUUID(),
      breeding_id: delivery.id,
      animal_id: kid.id,
    };
    const base = { species: create(species), animals: create(dam) };
    const birth = {
      ...base,
      animals: create(kid, dam),
      breedings: create(delivery),
      matings: create(mating),
      breeding_offspring: create(link),
    };
    const since = async () => (await account.pull()).timestamp;
    return {
      ...account,
      since,
      base,
      birth,
      dam,
      sire,
      kid,
      delivery,
      pregnant,
      mated,
      mating,
      link,
    };
  }

  test("all six collections survive a delivery, independent child changes and replay", async () => {
    const { push, pull } = await fixture();
    await push(example.changes);
    const first = await pull();
    expect(first.changes).toEqual(example.changes);
    await push(example.changes, first.timestamp);
    expect(await pull()).toEqual(first);
    const event = {
      ...example.changes.matings.updated[0],
      notes: "  Corregido  ",
      updated_at: 1704412801000,
    };
    await push({ matings: edit(event) }, first.timestamp);
    const next = await pull(first.timestamp);
    expect(next.changes.matings).toEqual(
      edit({ ...event, notes: "Corregido" }),
    );
    expect(next.changes.breedings).toEqual(create());
    await push({ matings: edit(event) }, next.timestamp);
    expect((await pull()).timestamp).toBe(next.timestamp);
  });

  test("a single offline interval can add a second mating, confirm, deliver twins and start the next cycle", async () => {
    const { push, pull, since, base, mated, mating, delivery, kid, link } =
      await fixture();
    await push({ ...base, breedings: create(mated), matings: create(mating) });
    const cursor = await since();
    const another = { ...mating, id: randomUUID(), mating_date: "2024-01-07" };
    const twin = { ...kid, id: randomUUID(), code: "C02" };
    const next = { ...mated, id: randomUUID() };
    const nextMating = {
      ...mating,
      id: randomUUID(),
      breeding_id: next.id,
      mating_date: "2024-09-01",
    };
    const final = {
      ...delivery,
      live_births: 2,
      confirmation_notes: "  Confirmada  ",
      outcome_notes: "  Gemelos  ",
    };
    const data = {
      breedings: { ...create(next), updated: [final] },
      animals: create(twin, kid),
      matings: create(nextMating, another),
      breeding_offspring: create(link, {
        ...link,
        id: randomUUID(),
        animal_id: twin.id,
      }),
    };
    await push(data, cursor);
    const delta = await pull(cursor);
    expect(delta.changes.breedings.created).toEqual([]);
    expect(delta.changes.breedings.updated).toHaveLength(2);
    expect(delta.changes.breedings.updated).toEqual(
      expect.arrayContaining([
        next,
        {
          ...final,
          confirmation_notes: "Confirmada",
          outcome_notes: "Gemelos",
        },
      ]),
    );
    expect(delta.changes.breeding_offspring.updated).toHaveLength(2);
    expect(delta.changes.matings.updated).toHaveLength(2);
    await push(data, delta.timestamp);
    expect(await since()).toBe(delta.timestamp);
  });

  test("one open cycle per female is enforced across existing and incoming records", async () => {
    const { push, since, base, pregnant } = await fixture();
    const other = { ...pregnant, id: randomUUID() };
    await expect(
      push({ ...base, breedings: create(pregnant, other) }),
    ).rejects.toMatchObject({ code: "BREEDING_OPEN_CYCLE" });
    await push({ ...base, breedings: create(pregnant) });
    const cursor = await since();
    await expect(
      push({ breedings: create(other) }, cursor),
    ).rejects.toMatchObject({
      code: "BREEDING_OPEN_CYCLE",
      target: { id: other.id },
    });
    await push(
      { breedings: { ...create(other), deleted: [pregnant.id] } },
      cursor,
    );
  });

  test("a confirmed cycle cannot lose its confirmation or accept new matings, and outcomes are terminal", async () => {
    const { push, pull, since, base, pregnant, mating, delivery } =
      await fixture();
    await push({ ...base, breedings: create(pregnant) });
    const cursor = await since();
    await expect(
      push({ matings: create(mating), breedings: edit(delivery) }, cursor),
    ).rejects.toMatchObject({
      code: "BREEDING_INVALID_STATE",
      target: { table: "matings", id: mating.id },
    });
    await expect(
      push(
        {
          breedings: edit({
            ...delivery,
            confirmation_date: null,
            expected_delivery_date: null,
          }),
        },
        cursor,
      ),
    ).rejects.toMatchObject({ code: "BREEDING_INVALID_STATE" });
    const loss = {
      ...pregnant,
      status: "PREGNANCY_LOSS",
      outcome_date: "2024-04-05",
    };
    await push({ breedings: edit(loss) }, cursor);
    const final = await pull();
    for (const change of [
      pregnant,
      delivery,
      { ...loss, expected_delivery_date: "2024-06-03" },
    ])
      await expect(
        push({ breedings: edit(change) }, final.timestamp),
      ).rejects.toMatchObject({ code: "BREEDING_INVALID_STATE" });
    expect(await pull()).toEqual(final);
  });

  test("a new cycle can arrive already closed without a confirmation", async () => {
    const { push, pull, base, mated, mating } = await fixture();
    const outcome = {
      ...mated,
      status: "NOT_PREGNANT",
      outcome_date: "2024-02-10",
    };
    await push({
      ...base,
      breedings: create(outcome),
      matings: create(mating),
    });
    expect((await pull()).changes.breedings.updated).toEqual([outcome]);
  });

  test("a sale preserves the earlier opening; an already inactive female only permits direct historical delivery", async () => {
    const { push, since, base, dam, pregnant, delivery } = await fixture();
    const sold = { ...dam, status: "SOLD", exit_date: "2024-06-15" };
    await push(base);
    await push(
      { animals: edit(sold), breedings: create(pregnant) },
      await since(),
    );
    await push({ breedings: edit(delivery) }, await since());
    const other = { ...pregnant, id: randomUUID() };
    await expect(
      push({ breedings: create(other) }, await since()),
    ).rejects.toMatchObject({ code: "BREEDING_FEMALE_INACTIVE" });
    await push(
      {
        breedings: create({
          ...delivery,
          id: randomUUID(),
          confirmation_date: null,
          expected_delivery_date: null,
        }),
      },
      await since(),
    );
  });

  test("a new dam can be registered, mated and sold offline; only the final state is pulled", async () => {
    const { push, pull, since, base, dam, mated, mating } = await fixture();
    const sold = { ...dam, status: "SOLD", exit_date: "2024-01-06" };
    const changes = {
      ...base,
      animals: create(sold),
      breedings: create(mated),
      matings: create(mating),
    };
    await push(changes);
    const first = await pull(1);
    expect(first.changes.animals).toEqual(edit(sold));
    expect(first.changes.breedings).toEqual(edit(mated));
    await push(changes, first.timestamp);
    expect(await since()).toBe(first.timestamp);
  });

  test("chronology errors identify the submitted mating regardless of order, or the cycle for a cycle-only correction", async () => {
    const { push, pull, base, pregnant, mating, dam, sire } = await fixture();
    const cycle = { ...pregnant, male_id: sire.id };
    const second = { ...mating, id: randomUUID(), mating_date: "2024-01-08" };
    await push({
      ...base,
      animals: create(dam, {
        ...sire,
        status: "SOLD",
        exit_date: "2024-01-10",
      }),
      breedings: create(cycle),
      matings: create(mating, second),
    });
    const before = await pull();
    const valid = { ...mating, notes: "Corrección" };
    const invalid = { ...second, mating_date: "2024-03-15" };
    for (const changes of [
      { matings: edit(valid, invalid) },
      { matings: edit(invalid, valid) },
      { matings: edit(valid, { ...second, mating_date: "2021-01-01" }) },
      { matings: edit(valid, { ...second, mating_date: "2024-01-11" }) },
      {
        matings: edit(valid, invalid),
        breedings: edit({ ...cycle, confirmation_notes: "Confirmada" }),
      },
    ]) {
      await expect(
        push(changes, before.timestamp).catch(mapHttpError),
      ).resolves.toMatchObject({
        statusCode: 400,
        body: {
          code: "BREEDING_INVALID_DATES",
          table: "matings",
          id: second.id,
        },
      });
    }
    await expect(
      push(
        { breedings: edit({ ...cycle, confirmation_date: "2024-01-06" }) },
        before.timestamp,
      ),
    ).rejects.toMatchObject({
      code: "BREEDING_INVALID_DATES",
      target: { table: "breedings", id: cycle.id },
    });
    expect(await pull()).toEqual(before);
  });

  test("a correction to the mating and the sire's exit uses both final values", async () => {
    const { push, pull, since, base, dam, sire, mated, mating } =
      await fixture();
    await push({
      ...base,
      animals: create(sire, dam),
      breedings: create({ ...mated, male_id: sire.id }),
      matings: create(mating),
    });
    const cursor = await since();
    const sold = { ...sire, status: "SOLD", exit_date: "2024-01-04" };
    await expect(push({ animals: edit(sold) }, cursor)).rejects.toMatchObject({
      code: "ANIMAL_INVALID_DATES",
    });
    await expect(
      push(
        {
          animals: edit(sold),
          matings: edit({ ...mating, mating_date: "2024-01-06" }),
        },
        cursor,
      ),
    ).rejects.toMatchObject({
      code: "BREEDING_INVALID_DATES",
      target: { table: "matings", id: mating.id },
    });
    await push(
      {
        animals: edit(sold),
        matings: edit({ ...mating, method: "ARTIFICIAL_INSEMINATION" }),
      },
      cursor,
    );
    const delta = await pull(cursor);
    expect(delta.changes.animals.updated).toEqual([sold]);
    expect(delta.changes.matings.updated[0].method).toBe(
      "ARTIFICIAL_INSEMINATION",
    );
  });

  test("identifying the father requires matching animal rows, and a retained link protects both sire and date", async () => {
    const { push, pull, birth, kid, sire, delivery } = await fixture();
    await push(birth);
    const before = await pull();
    const updated = { ...delivery, male_id: sire.id };
    await expect(
      push(
        { animals: create(sire), breedings: edit(updated) },
        before.timestamp,
      ),
    ).rejects.toMatchObject({ code: "BREEDING_OFFSPRING_CONFLICT" });
    expect(await pull()).toEqual(before);
    await push(
      {
        animals: { ...create(sire), updated: [{ ...kid, father_id: sire.id }] },
        breedings: edit(updated),
      },
      before.timestamp,
    );
    const after = await pull();
    await expect(
      push({ breedings: edit(delivery) }, after.timestamp),
    ).rejects.toMatchObject({ code: "BREEDING_OFFSPRING_CONFLICT" });
    await expect(
      push(
        { breedings: edit({ ...updated, outcome_date: "2024-06-02" }) },
        after.timestamp,
      ),
    ).rejects.toMatchObject({ code: "BREEDING_LINKED_OFFSPRING" });
    expect(await pull()).toEqual(after);
  });

  test("a birth link must be unique and respect live births, even if only links are submitted", async () => {
    const { push, pull, birth, kid, link, delivery } = await fixture();
    await push(birth);
    const before = await pull();
    const extra = { ...kid, id: randomUUID(), code: "C2" };
    await expect(
      push(
        {
          animals: create(extra),
          breeding_offspring: create({
            ...link,
            id: randomUUID(),
            animal_id: extra.id,
          }),
        },
        before.timestamp,
      ),
    ).rejects.toMatchObject({ code: "BREEDING_CAPACITY_EXCEEDED" });
    const other = { ...delivery, id: randomUUID() };
    const duplicate = { ...link, id: randomUUID(), breeding_id: other.id };
    await expect(
      push(
        { breedings: create(other), breeding_offspring: create(duplicate) },
        before.timestamp,
      ).catch(mapHttpError),
    ).resolves.toMatchObject({
      statusCode: 409,
      body: {
        code: "BREEDING_LINKED_OFFSPRING",
        table: "breeding_offspring",
        id: duplicate.id,
      },
    });
    expect(await pull()).toEqual(before);
    await push(
      {
        breedings: create(other),
        breeding_offspring: { ...create(duplicate), deleted: [link.id] },
      },
      before.timestamp,
    );
    expect((await pull()).changes.breeding_offspring.updated).toEqual([
      duplicate,
    ]);
  });

  test("a birth link cannot be reassigned in place even to another compatible calf", async () => {
    const { push, pull, birth, kid, link } = await fixture();
    await push(birth);
    const before = await pull();
    const other = { ...kid, id: randomUUID(), code: "C2" };
    const replaced = { ...link, animal_id: other.id };
    await expect(
      push(
        {
          animals: create(other),
          breeding_offspring: edit(replaced),
        },
        before.timestamp,
      ),
    ).rejects.toMatchObject({
      code: "SYNC_IMMUTABLE_FIELD",
      target: { table: "breeding_offspring", id: link.id },
    });
    expect(await pull()).toEqual(before);

    const fresh = { ...replaced, id: randomUUID() };
    await push(
      {
        animals: create(other),
        breeding_offspring: { ...create(fresh), deleted: [link.id] },
      },
      before.timestamp,
    );
    const delta = await pull(before.timestamp);
    expect(delta.changes.breeding_offspring).toEqual({
      ...edit(fresh),
      deleted: [link.id],
    });
    expect(delta.changes.animals).toEqual(edit(other));
  });

  test("deletion needs explicit unlinking, cascades matings and preserves the calf and pedigree", async () => {
    const { push, pull, birth, link, delivery, kid, mating } = await fixture();
    await push(birth);
    const before = await pull();
    await expect(
      push({ breedings: remove(delivery.id) }, before.timestamp),
    ).rejects.toMatchObject({ code: "BREEDING_LINKED_OFFSPRING" });
    const changes = {
      breedings: remove(delivery.id),
      breeding_offspring: remove(link.id),
    };
    await push(changes, before.timestamp);
    const delta = await pull(before.timestamp);
    expect(delta.changes.breedings).toEqual(remove(delivery.id));
    expect(delta.changes.breeding_offspring).toEqual(remove(link.id));
    expect(delta.changes.matings).toEqual(remove(mating.id));
    expect(delta.changes.animals).toEqual(create());
    await push(changes, delta.timestamp);
    expect((await pull()).changes.animals.updated).toContainEqual(kid);
  });

  test("retained cycles protect referenced animals; deleting the last one releases the reference", async () => {
    const { push, pull, base, dam, pregnant } = await fixture();
    await push({ ...base, breedings: create(pregnant) });
    const before = await pull();
    await expect(
      push(
        {
          animals: remove(dam.id),
          breedings: edit({ ...pregnant, confirmation_notes: "Nota" }),
        },
        before.timestamp,
      ),
    ).rejects.toMatchObject({ code: "ANIMAL_IN_USE" });
    await push(
      { animals: remove(dam.id), breedings: remove(pregnant.id) },
      before.timestamp,
    );
    expect((await pull()).changes.animals.updated).toEqual([]);
  });

  test("foreign mating and birth link IDs cannot be deleted or taken over by another account", async () => {
    const owner = await fixture();
    const other = await fixture();
    await owner.push(owner.birth);
    const before = await owner.pull();
    const empty = await other.pull();
    await other.push({
      matings: remove(owner.mating.id),
      breeding_offspring: remove(owner.link.id),
    });
    for (const [table, row, id] of [
      ["matings", other.mating, owner.mating.id],
      ["breeding_offspring", other.link, owner.link.id],
    ] as const) {
      await expect(
        other.push({ ...other.birth, [table]: create({ ...row, id }) }),
      ).rejects.toMatchObject({
        code: "SYNC_ID_UNAVAILABLE",
        target: { table, id },
      });
    }
    expect(await other.pull()).toEqual(empty);
    expect(await owner.pull()).toEqual(before);
  });

  test("a foreign breeding or parent is indistinguishable from a missing one", async () => {
    const owner = await fixture(),
      other = await fixture();
    await other.push({ ...other.base, breedings: create(other.pregnant) });
    await expect(
      owner.push({ ...owner.base, matings: create(other.mating) }),
    ).rejects.toMatchObject({ code: "BREEDING_NOT_FOUND" });
    await expect(
      owner.push({
        ...owner.base,
        breedings: create({ ...owner.pregnant, female_id: other.dam.id }),
      }),
    ).rejects.toMatchObject({ code: "BREEDING_ANIMAL_NOT_FOUND" });
    expect(await owner.since()).toBe(1);
  });
});
