import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import type { ISyncReader } from "@ayllugen/core/sync/domain/ports/SyncReader";
import { buildContainer } from "../../../src/composition/container";
import { buildInfrastructure } from "../../../src/composition/infrastructure";
import { createRoutes } from "../../../src/presentation/routes";
import {
  makeErrorHandler,
  notFoundHandler,
} from "../../../src/presentation/middlewares/http-error.middleware";
import { syncPullResponseSchema } from "../../../src/modules/sync/presentation/http/syncSchema";

describe("POST /api/sync/pull", () => {
  const userId = randomUUID();
  const initial = { lastPulledAt: null, schemaVersion: 1, migration: null };
  const infrastructure = buildInfrastructure();
  const token = infrastructure.tokens.issue({ userId }).accessToken;
  const reader: jest.Mocked<ISyncReader> = { readSnapshot: jest.fn() };
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = express();
    const { controllers } = buildContainer({
      ...infrastructure,
      syncReader: reader,
    });
    app.use("/api", createRoutes(controllers));
    app.use(notFoundHandler);
    app.use(
      makeErrorHandler({
        ...infrastructure.logger,
        error: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        debug: jest.fn(),
        child: jest.fn(),
      }),
    );
    server = await new Promise<Server>((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/sync`;
  });
  beforeEach(() => reader.readSnapshot.mockReset());
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const post = (body: unknown, credential = token) =>
    fetch(`${base}/pull`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
      },
      body: JSON.stringify(body),
    });

  test("requires authentication before reading any snapshots", async () => {
    expect((await post(initial, "")).status).toBe(401);
    expect((await post(initial, "invalid")).status).toBe(401);
    expect(reader.readSnapshot).not.toHaveBeenCalled();
  });

  test("rejects unsupported requests before reading data", async () => {
    for (const changes of [
      { userId: randomUUID() },
      { lastPulledAt: -1 },
      { lastPulledAt: "1" },
      { schemaVersion: 2 },
      { migration: { from: 1 } },
    ]) {
      const response = await post({ ...initial, ...changes });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR" });
    }
    expect(reader.readSnapshot).not.toHaveBeenCalled();
  });

  test("returns six empty collections for a new account and accepts both initial cursors", async () => {
    reader.readSnapshot.mockResolvedValue({ version: 1, records: [] });
    for (const lastPulledAt of [null, 0]) {
      const response = await post({ ...initial, lastPulledAt });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = syncPullResponseSchema.parse(await response.json());
      expect(body.timestamp).toBe(1);
      for (const changes of Object.values(body.changes))
        expect(changes).toEqual({ created: [], updated: [], deleted: [] });
      expect(reader.readSnapshot).toHaveBeenLastCalledWith(userId, 0);
    }
  });

  test("rejects a future cursor instead of returning a lower checkpoint", async () => {
    reader.readSnapshot.mockResolvedValue({ version: 4, records: [] });
    const response = await post({ ...initial, lastPulledAt: 5 });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "SYNC_CURSOR_AHEAD" });
  });

  test("an invalid stored row cannot expose private data or advance the checkpoint", async () => {
    const id = randomUUID();
    reader.readSnapshot.mockResolvedValue({
      version: 5,
      records: [
        {
          table: "species",
          id,
          createdVersion: 3,
          record: {
            id,
            clientCreatedAt: 0,
            clientUpdatedAt: 0,
            fields: { name: null, description: "private" },
          },
        },
      ],
    });
    const response = await post(initial);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      code: "INTERNAL_SERVER_ERROR",
      error: "Error interno del servidor.",
    });
  });
});
