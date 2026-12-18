import { createHttpApi } from "./httpApi";
import { buildInfrastructure } from "../../../src/composition/infrastructure";
import { randomUUID } from "node:crypto";
import { UserEntity } from "@ayllugen/core/user/domain/entities/UserEntity";
import type { IUserRepository } from "@ayllugen/core/user/domain/ports/UserRepository";
import type { IAuthRepository } from "@ayllugen/core/auth/domain/ports/AuthRepository";
import type { RefreshTokenEntity } from "@ayllugen/core/auth/domain/entities/RefreshTokenEntity";
import { authResponseSchema } from "../../../src/modules/auth/presentation/http/authSchema";

describe("User/Auth HTTP contract with real JWT and bcrypt", () => {
  const accounts = new Map<string, UserEntity>();
  const sessions = new Map<string, RefreshTokenEntity>();
  const users: IUserRepository = {
    findById: async (id) => accounts.get(id) ?? null,
    findByDni: async (dni) =>
      [...accounts.values()].find((u) => u.dni === dni) ?? null,
  };
  const auth: IAuthRepository = {
    register: async (u, s) => {
      accounts.set(u.id, u);
      sessions.set(s.token, s);
      return u;
    },
    openSession: async (u, s) => {
      if (accounts.get(u.id)?.passwordHash !== u.passwordHash) return false;
      sessions.set(s.token, s);
      return true;
    },
    rotateSession: async (u, previous, s) => {
      const old = sessions.get(previous);
      if (
        !old ||
        old.userId !== u.id ||
        old.expiresAt <= new Date() ||
        accounts.get(u.id)?.passwordHash !== u.passwordHash
      )
        return false;
      sessions.delete(previous);
      sessions.set(s.token, s);
      return true;
    },
    closeSession: async (token) => {
      sessions.delete(token);
    },
    changePassword: async (u, hash) => {
      if (accounts.get(u.id)?.passwordHash !== u.passwordHash) return false;
      accounts.set(
        u.id,
        UserEntity.restore({
          id: u.id,
          dni: u.dni,
          passwordHash: hash,
          createdAt: u.createdAt,
          updatedAt: new Date(),
        }),
      );
      for (const [token, session] of sessions)
        if (session.userId === u.id) sessions.delete(token);
      return true;
    },
  };
  const password = "Password123!";
  const infrastructure = buildInfrastructure();
  infrastructure.repositories.users = users;
  infrastructure.repositories.auth = auth;
  const { start, close, request } = createHttpApi(infrastructure, "");
  beforeAll(start);
  afterAll(close);
  beforeEach(() => {
    accounts.clear();
    sessions.clear();
  });
  const post = (route: string, body: unknown, token?: string) =>
    request("POST", `/auth/${route}`, body, token);
  const get = (path: string, token?: string) =>
    request("GET", `/users/${path}`, undefined, token);
  const register = async (dni = "12345678") => {
    const response = await post("register", { dni, password });
    expect(response.status).toBe(201);
    return authResponseSchema.parse(await response.json());
  };

  test("registers and reads only my account, with no password or hash in responses", async () => {
    const session = await register();
    const other = await register("87654321");
    const response = await get(
      `me?userId=${other.user.id}`,
      session.accessToken,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject(session.user);
    expect(JSON.stringify(body)).not.toMatch(/password|hash|props/i);
    expect(JSON.stringify(session)).not.toMatch(/password|hash|props/i);
    expect((await get("me")).status).toBe(401);
    expect((await get(other.user.id, session.accessToken)).status).toBe(404);
    expect((await post("register", { dni: "12345678", password })).status).toBe(
      409,
    );
  });

  test("ignores extra auth fields and changes the authenticated account only", async () => {
    const session = await register();
    const extra = { userId: session.user.id, role: "admin" };
    const created = await post("register", {
      dni: "87654321",
      password,
      ...extra,
    });
    expect(created.status).toBe(201);
    const other = authResponseSchema.parse(await created.json());
    expect(other.user.id).not.toBe(session.user.id);
    const login = await post("login", {
      dni: other.user.dni,
      password,
      ...extra,
    });
    expect(login.status).toBe(200);
    expect(authResponseSchema.parse(await login.json()).user.id).toBe(
      other.user.id,
    );
    const refresh = await post("refresh", {
      refreshToken: other.refreshToken,
      ...extra,
    });
    expect(refresh.status).toBe(200);
    const rotated = authResponseSchema.parse(await refresh.json());
    expect(rotated.user.id).toBe(other.user.id);
    expect(
      (await post("logout", { refreshToken: rotated.refreshToken, ...extra }))
        .status,
    ).toBe(204);
    expect(sessions.has(rotated.refreshToken)).toBe(false);
    const changed = await post(
      "change-password",
      {
        currentPassword: password,
        newPassword: "NewPassword123!",
        ...extra,
      },
      other.accessToken,
    );
    expect(changed.status).toBe(204);
    expect(sessions.has(session.refreshToken)).toBe(true);
    expect(sessions.size).toBe(1);
  });

  test("supports multiple sessions, rotates tokens once and logs out idempotently", async () => {
    const first = await register();
    const secondResponse = await post("login", {
      dni: first.user.dni,
      password,
    });
    const second = (await secondResponse.json()) as typeof first;
    expect(secondResponse.status).toBe(200);
    expect(first.refreshToken).not.toBe(second.refreshToken);
    expect(sessions.size).toBe(2);
    const competing = await Promise.all([
      post("refresh", { refreshToken: first.refreshToken }),
      post("refresh", { refreshToken: first.refreshToken }),
    ]);
    expect(competing.map((r) => r.status).sort()).toEqual([200, 401]);
    const rotated = (await competing
      .find((r) => r.status === 200)!
      .json()) as typeof first;
    expect(rotated.refreshToken).not.toBe(first.refreshToken);
    expect(sessions.has(second.refreshToken)).toBe(true);
    for (let i = 0; i < 2; i++)
      expect(
        (await post("logout", { refreshToken: rotated.refreshToken })).status,
      ).toBe(204);
    expect(
      (await post("refresh", { refreshToken: rotated.refreshToken })).status,
    ).toBe(401);
    expect(
      (await post("refresh", { refreshToken: second.refreshToken })).status,
    ).toBe(200);
  });

  test("accepts a bcryptjs 2.4.3 hash without accepting a truncated password", async () => {
    const id = randomUUID();
    const dni = "12345678";
    const original = "Aa1!" + "é".repeat(34);
    // Fixed test hash generated with bcryptjs 2.4.3 before upgrading the verifier.
    const passwordHash =
      "$2a$10$ZY4z/JNsuIfEPXgsaEfqCuHt59N3szpNvyg4sKS00hXvKQ.ySLI6q";
    accounts.set(
      id,
      UserEntity.restore({
        id,
        dni,
        passwordHash,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );
    const login = (value: string) => post("login", { dni, password: value });
    expect((await login(original + "x")).status).toBe(401);
    expect(sessions.size).toBe(0);
    const response = await login(original);
    expect(response.status).toBe(200);
    const session = authResponseSchema.parse(await response.json());
    expect(session.user.id).toBe(id);
    const changed = await post(
      "change-password",
      {
        currentPassword: original,
        newPassword: password,
      },
      session.accessToken,
    );
    expect(changed.status).toBe(204);
    expect((await login(original)).status).toBe(401);
    expect((await login(password)).status).toBe(200);
  });

  test.each([
    ["ASCII", "Aa1!" + "a".repeat(68)],
    ["multibyte", "Aa1!" + "é".repeat(34)],
  ])(
    "login and password changes enforce the 72-byte UTF-8 limit (%s)",
    async (_, exact) => {
      const dni = "12345678";
      const registered = await post("register", { dni, password: exact });
      expect(registered.status).toBe(201);
      const { accessToken, refreshToken } = authResponseSchema.parse(
        await registered.json(),
      );
      const change = (currentPassword: string) =>
        post(
          "change-password",
          { currentPassword, newPassword: password },
          accessToken,
        );

      const oversized = exact + "x";
      for (const response of [
        await post("login", { dni, password: oversized }),
        await change(oversized),
      ]) {
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          code: "INVALID_CREDENTIALS",
          error: "Credenciales inválidas.",
        });
      }
      expect([...sessions.keys()]).toEqual([refreshToken]);
      expect((await post("login", { dni, password: exact })).status).toBe(200);
      expect((await change(exact)).status).toBe(204);
      expect(sessions.size).toBe(0);
    },
  );

  test("changes passwords with current credentials and invalidates all refresh sessions only for that user", async () => {
    const first = await register();
    const second = (await (
      await post("login", { dni: first.user.dni, password })
    ).json()) as typeof first;
    const other = await register("87654321");
    expect(
      (
        await post(
          "change-password",
          { currentPassword: "wrong", newPassword: "NewPassword123!" },
          first.accessToken,
        )
      ).status,
    ).toBe(401);
    expect(sessions.size).toBe(3);
    expect(
      (
        await post(
          "change-password",
          { currentPassword: password, newPassword: "NewPassword123!" },
          first.accessToken,
        )
      ).status,
    ).toBe(204);
    for (const s of [first, second])
      expect(
        (await post("refresh", { refreshToken: s.refreshToken })).status,
      ).toBe(401);
    expect(
      (await post("refresh", { refreshToken: other.refreshToken })).status,
    ).toBe(200);
    expect(
      (await post("login", { dni: first.user.dni, password })).status,
    ).toBe(401);
    expect(
      (
        await post("login", {
          dni: first.user.dni,
          password: "NewPassword123!",
        })
      ).status,
    ).toBe(200);
    expect((await get("me", first.accessToken)).status).toBe(200);
  });

  test("rejects invalid identities, weak or oversized UTF-8 passwords, and access tokens used for refresh", async () => {
    for (const invalid of ["123", "abcdefgh"])
      expect((await post("register", { dni: invalid, password })).status).toBe(
        400,
      );
    for (const invalid of ["short", "Aa1!" + "é".repeat(34) + "x"])
      expect(
        (await post("register", { dni: "12345678", password: invalid })).status,
      ).toBe(400);
    expect(accounts.size).toBe(0);
    const s = await register();
    expect(
      (await post("refresh", { refreshToken: s.accessToken })).status,
    ).toBe(401);
    const unknown = await post("login", { dni: "87654321", password });
    const incorrect = await post("login", {
      dni: s.user.dni,
      password: "Wrong123!",
    });
    expect(unknown.status).toBe(401);
    expect(incorrect.status).toBe(401);
    expect(await unknown.json()).toEqual(await incorrect.json());
    expect(incorrect.headers.get("WWW-Authenticate")).toBe("Bearer");
    const missing = infrastructure.tokens.issue({
      userId: randomUUID(),
    }).accessToken;
    expect((await get("me", missing)).status).toBe(404);
  });
});
