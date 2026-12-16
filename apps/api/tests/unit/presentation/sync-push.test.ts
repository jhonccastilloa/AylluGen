import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { ISyncUnitOfWork } from "@ayllugen/core/sync/application/ports/SyncUnitOfWork";
import { buildContainer } from "../../../src/composition/container";
import { buildInfrastructure } from "../../../src/composition/infrastructure";
import { config } from "../../../src/shared/constants/config";
import App from "../../../src/server";

describe("POST /api/sync/push HTTP boundary", () => {
  const infrastructure = buildInfrastructure();
  const userId = randomUUID();
  const { accessToken, refreshToken } = infrastructure.tokens.issue({ userId });
  const unit: jest.Mocked<ISyncUnitOfWork> = {
    withOwnerTransaction: jest.fn(),
  };
  const empty = JSON.stringify({ lastPulledAt: 1, changes: {} });
  let server: Server;
  let base: string;
  const logger = {
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    child: jest.fn().mockReturnThis(),
  };
  beforeAll(async () => {
    const { controllers } = buildContainer({
      ...infrastructure,
      syncUnitOfWork: unit,
    });
    const app = new App(controllers, logger, infrastructure.shutdown);
    server = await new Promise<Server>((resolve) => {
      const listener = app
        .getApp()
        .listen(0, "127.0.0.1", () => resolve(listener));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  });
  beforeEach(() => unit.withOwnerTransaction.mockReset());
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await infrastructure.shutdown();
  });
  const post = (
    body: string,
    token = accessToken,
    path = "sync/push",
    contentType = "application/json",
  ) =>
    fetch(`${base}/${path}`, {
      method: "POST",
      body,
      headers: {
        "Content-Type": contentType,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  test("requires an access token before decoding the request body", async () => {
    for (const token of ["", "invalid", refreshToken]) {
      const r = await post("{bad json", token);
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
    }
    expect(unit.withOwnerTransaction).not.toHaveBeenCalled();
  });

  test("only authenticated Push accepts JSON up to its configured byte limit", async () => {
    unit.withOwnerTransaction.mockResolvedValue(undefined);
    const exact = empty.padEnd(config.syncPushLimitMiB * 1024 * 1024);
    const ok = await post(exact);
    expect(ok.status).toBe(204);
    expect(await ok.text()).toBe("");
    const oversized = await post(exact + " ");
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    for (const path of ["sync/pull", "species"])
      expect((await post(empty.padEnd(102401), accessToken, path)).status).toBe(
        413,
      );
    expect(unit.withOwnerTransaction).toHaveBeenCalledTimes(1);
    expect(unit.withOwnerTransaction).toHaveBeenCalledWith(
      userId,
      expect.any(Function),
    );
  }, 15000);

  test("invalid JSON, wrong media type, user impersonation and unsupported fields never reach the transaction", async () => {
    expect((await post("{")).status).toBe(400);
    for (const type of [
      "application/x-www-form-urlencoded",
      "text/plain",
      "application/json; charset=latin1",
    ])
      expect((await post(empty, accessToken, "sync/push", type)).status).toBe(
        415,
      );
    for (const invalid of [
      { userId: randomUUID() },
      { lastPulledAt: 0 },
      { changes: { production_records: {} } },
    ]) {
      const response = await post(
        JSON.stringify({ lastPulledAt: 1, changes: {}, ...invalid }),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR" });
    }
    expect(unit.withOwnerTransaction).not.toHaveBeenCalled();
  });

  test("does not confirm a failed commit or expose private database values", async () => {
    unit.withOwnerTransaction.mockRejectedValueOnce(
      new Error("private database values"),
    );
    const response = await post(empty);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      code: "INTERNAL_SERVER_ERROR",
      error: "Error interno del servidor.",
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(
      "private database values",
    );
  });
});
