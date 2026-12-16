import { randomUUID } from "node:crypto";
import { withSyncPush } from "@ayllugen/core/sync/application/services/withSyncPush";
import type {
  ISyncTransaction,
  ISyncUnitOfWork,
  SyncChange,
} from "@ayllugen/core/sync/application/ports/SyncUnitOfWork";
import { mapHttpError } from "../../../src/presentation/errors/mapHttpError";

describe("Push change resolution", () => {
  const userId = randomUUID();
  const id = randomUUID();
  const row = {
    clientCreatedAt: 10,
    clientUpdatedAt: 20,
    fields: { name: "Ovino", description: null },
  };
  const change: SyncChange = { table: "species", id, row };
  const input = { userId, lastPulledAt: 8, changes: [change] };

  test("invalid cursors and duplicate identities fail before opening the transaction", async () => {
    const unit = { withOwnerTransaction: jest.fn() };
    for (const lastPulledAt of [0, -1, 2.1, Number.MAX_SAFE_INTEGER + 1])
      await expect(
        withSyncPush(unit, { ...input, lastPulledAt }, jest.fn()),
      ).rejects.toMatchObject({ code: "SYNC_INVALID_CURSOR" });
    await expect(
      withSyncPush(
        unit,
        { ...input, changes: [change, { table: "species", id, row: null }] },
        jest.fn(),
      ),
    ).rejects.toMatchObject({ code: "SYNC_DUPLICATE_ID" });
    expect(unit.withOwnerTransaction).not.toHaveBeenCalled();
  });

  const tx: ISyncTransaction = {
    version: 9,
    get livestock(): never {
      throw new Error("Unexpected livestock access");
    },
    readTargets: jest.fn(),
    writeAll: jest.fn(),
  };
  const unit: ISyncUnitOfWork = { withOwnerTransaction: (_, work) => work(tx) };
  test("identity resolution uses the table as well as the ID", async () => {
    jest.mocked(tx.readTargets).mockResolvedValueOnce([
      {
        table: "animals",
        id,
        available: true,
        version: 5,
        record: { id, ...row },
      },
    ]);
    const apply = jest.fn();
    await withSyncPush(
      unit,
      { ...input, changes: [change, { table: "animals", id, row: null }] },
      apply,
    );
    expect(apply).toHaveBeenCalledWith(tx, [
      { ...change, previous: null },
      { table: "animals", id, row: null, previous: { id, ...row } },
    ]);
  });
  test("the HTTP error identifies the conflicting row without exposing its contents", async () => {
    jest.mocked(tx.readTargets).mockResolvedValueOnce([
      {
        table: "species",
        id,
        available: true,
        version: 9,
        record: { id, ...row },
      },
    ]);
    await expect(
      withSyncPush(unit, input, jest.fn()).catch(mapHttpError),
    ).resolves.toEqual({
      statusCode: 409,
      body: {
        code: "SYNC_CONFLICT",
        table: "species",
        id,
        error: expect.any(String),
      },
    });
  });
});
