import pull from "../../../../../docs/sync/examples/sync-pull.json";
import push from "../../../../../docs/sync/examples/sync-push.json";
import {
  syncPullRequestSchema,
  syncPullResponseSchema,
  syncPushRequestSchema,
} from "../../../src/modules/sync/presentation/http/syncSchema";
import type { ISyncChangesDto } from "../../../src/modules/sync/presentation/http/syncDto";

const initial = { lastPulledAt: null, schemaVersion: 1, migration: null };
const empty = { created: [], updated: [], deleted: [] };
const animal = pull.changes.animals.updated[0];
const nonUuid = "01234567-89ab-cdef-0123-456789abcdef";
const payload = (changes: unknown) => ({
  lastPulledAt: pull.timestamp,
  changes,
});

describe("WatermelonDB version 1 wire contract", () => {
  test("the documented full Pull and incremental Push round-trip without changing raw values", () => {
    const { changes, timestamp } = syncPullResponseSchema.parse(pull);
    expect(changes).toEqual(pull.changes);
    expect(syncPushRequestSchema.parse(payload(changes)).changes).toEqual(
      changes,
    );
    const update = syncPushRequestSchema.parse(push);
    expect(update).toEqual(push);
    expect(update.lastPulledAt).toBe(timestamp);
    expect(update.changes.health_records?.updated[0]).toMatchObject({
      id: changes.health_records.updated[0].id,
      scheduled_date: "2024-06-08",
      performed_date: "2024-06-09",
      status: "COMPLETED",
    });
    expect(changes.breeding_offspring.updated[0]).toMatchObject({
      breeding_id: changes.breedings.updated[0].id,
      animal_id: changes.animals.updated[1].id,
    });
  });

  test("only Push accepts nonempty created lists", () => {
    for (const [table, { updated }] of Object.entries(pull.changes)) {
      const changes = {
        ...pull.changes,
        [table]: { ...empty, created: updated },
      };
      expect(syncPushRequestSchema.safeParse(payload(changes)).success).toBe(
        true,
      );
      expect(
        syncPullResponseSchema.safeParse({ ...pull, changes }).success,
      ).toBe(false);
    }
  });

  test("only Pull accepts null and zero, and all version markers are safe integers", () => {
    for (const lastPulledAt of [null, 0, 1, Number.MAX_SAFE_INTEGER]) {
      expect(
        syncPullRequestSchema.safeParse({ ...initial, lastPulledAt }).success,
      ).toBe(true);
      expect(
        syncPushRequestSchema.safeParse({ ...push, lastPulledAt }).success,
      ).toBe(Boolean(lastPulledAt));
    }
    for (const lastPulledAt of [
      -1,
      1.5,
      "1",
      Number.MAX_SAFE_INTEGER + 1,
      undefined,
    ]) {
      expect(
        syncPullRequestSchema.safeParse({ ...initial, lastPulledAt }).success,
      ).toBe(false);
      expect(
        syncPushRequestSchema.safeParse({ ...push, lastPulledAt }).success,
      ).toBe(false);
    }
    for (const timestamp of [0, null, "12", Number.MAX_SAFE_INTEGER + 1])
      expect(
        syncPullResponseSchema.safeParse({ ...pull, timestamp }).success,
      ).toBe(false);
  });

  test("rejects unknown schema versions, migrations, owner overrides and unlisted collections", () => {
    for (const extra of [
      { schemaVersion: 2 },
      { migration: { from: 1, tables: ["users"], columns: [] } },
      { userId: animal.id },
    ])
      expect(
        syncPullRequestSchema.safeParse({ ...initial, ...extra }).success,
      ).toBe(false);
    for (const table of [
      "users",
      "refresh_tokens",
      "sync_records",
      "production_records",
      "constructor",
      "__proto__",
    ]) {
      const changes = { ...pull.changes, [table]: empty };
      expect(syncPushRequestSchema.safeParse(payload(changes)).success).toBe(
        false,
      );
      expect(
        syncPullResponseSchema.safeParse({ ...pull, changes }).success,
      ).toBe(false);
    }
    expect(
      syncPullResponseSchema.safeParse({ changes: push.changes, timestamp: 12 })
        .success,
    ).toBe(false);
  });

  test("only Push discards local metadata; ownership, server fields and derived fields are forbidden", () => {
    const raw = { ...animal, _status: "created", _changed: "code" };
    const animals = { ...empty, created: [raw] };
    const parsed = syncPushRequestSchema.parse(payload({ animals }));
    expect(parsed.changes.animals?.created[0]).toEqual(animal);
    expect(raw._status).toBe("created");
    expect(
      syncPullResponseSchema.safeParse({
        ...pull,
        changes: { ...pull.changes, animals: { ...empty, updated: [raw] } },
      }).success,
    ).toBe(false);
    for (const field of [
      "user_id",
      "userId",
      "createdAt",
      "server_created_at",
      "version",
      "is_founder",
      "deleted_at",
      "__proto__",
    ]) {
      const row = { ...raw, [field]: "extra" };
      expect(
        syncPushRequestSchema.safeParse(
          payload({ animals: { ...empty, updated: [row] } }),
        ).success,
      ).toBe(false);
    }
  });

  test("a deletion contains only its ID, which must be unique in the entire collection", () => {
    const deleted = [animal.id];
    expect(
      syncPushRequestSchema.parse(payload({ animals: { ...empty, deleted } }))
        .changes.animals?.deleted,
    ).toEqual(deleted);
    for (const animals of [
      { ...empty, deleted: [animal] },
      { ...empty, deleted: [animal.id, animal.id] },
      { ...empty, created: [animal, animal] },
      { ...empty, created: [animal], updated: [animal] },
      { ...empty, updated: [animal], deleted },
      { created: [animal], updated: [] },
    ])
      expect(
        syncPushRequestSchema.safeParse(payload({ animals })).success,
      ).toBe(false);
  });

  test("deletion IDs must be UUIDs in both directions", () => {
    const changes = {
      ...pull.changes,
      species: { ...empty, deleted: [nonUuid] },
    };
    expect(syncPushRequestSchema.safeParse(payload(changes)).success).toBe(
      false,
    );
    expect(syncPullResponseSchema.safeParse({ ...pull, changes }).success).toBe(
      false,
    );
  });

  test("rejects incomplete records", () => {
    expect(
      syncPushRequestSchema.safeParse(
        payload({
          animals: { ...empty, updated: [{ id: animal.id, code: "NEW" }] },
        }),
      ).success,
    ).toBe(false);
  });

  test.each<[keyof ISyncChangesDto, object]>([
    ["species", { name: " " }],
    ["species", { id: nonUuid }],
    ["species", { description: "x".repeat(201) }],
    ["animals", { id: "animal-1" }],
    ["animals", { species_id: nonUuid }],
    ["animals", { birth_date: "2023-02-29" }],
    ["animals", { exit_date: "0000-01-01" }],
    ["animals", { created_at: "2024-02-29" }],
    ["animals", { updated_at: 1.5 }],
    ["animals", { updated_at: 253402300800000 }],
    ["health_records", { performed_date: 1717200000000 }],
    ["health_records", { status: "PENDING" }],
    ["health_records", { notes: "x".repeat(2001) }],
    ["breedings", { live_births: 2147483648 }],
    ["breedings", { stillbirths: -1 }],
    ["breedings", { matings: [] }],
    ["breedings", { coi: 0 }],
    ["matings", { method: "other" }],
    ["matings", { mating_date: null }],
    ["breeding_offspring", { animal_id: null }],
  ])("rejects malformed %s records in both directions", (table, invalid) => {
    const row = { ...pull.changes[table].updated[0], ...invalid };
    const changes = { ...pull.changes, [table]: { ...empty, updated: [row] } };
    expect(syncPushRequestSchema.safeParse(payload(changes)).success).toBe(
      false,
    );
    expect(syncPullResponseSchema.safeParse({ ...pull, changes }).success).toBe(
      false,
    );
  });
});
