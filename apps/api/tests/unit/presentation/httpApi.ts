import express from "express";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { buildContainer } from "../../../src/composition/container";
import type { IInfrastructure } from "../../../src/composition/infrastructure";
import { makeErrorHandler } from "../../../src/presentation/middlewares/http-error.middleware";
import { makeRequestLogger } from "../../../src/presentation/middlewares/request-logger.middleware";
import { createRoutes } from "../../../src/presentation/routes";
import type { ILogger } from "../../../src/shared/logging/Logger";

export function createHttpApi(
  infrastructure: IInfrastructure,
  resource: string,
  token?: string,
  logger: ILogger = {
    info: jest.fn(),
    error: jest.fn(),
    child: jest.fn().mockReturnThis(),
  },
) {
  let server: Server;
  let url: string;

  async function start() {
    const app = express();
    app.use(makeRequestLogger(logger));
    app.use("/api", createRoutes(buildContainer(infrastructure).controllers));
    app.use(makeErrorHandler(logger));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api${resource}`;
  }

  async function close() {
    if (!server?.listening) return;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }

  function request(
    method: string,
    path = "",
    body?: unknown,
    bearer: string | null = token ?? null,
  ) {
    return fetch(url + path, {
      method,
      headers: {
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: JSON.stringify(body),
    });
  }

  return {
    start,
    close,
    request,
    get url() {
      return url;
    },
  };
}

export async function expectError(
  result: Response | Promise<Response>,
  status: number,
  code: string,
) {
  const response = await result;
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ code });
}
