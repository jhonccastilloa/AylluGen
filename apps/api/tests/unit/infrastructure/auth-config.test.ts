function loadConfig(env: NodeJS.ProcessEnv) {
  const original = process.env;
  try {
    process.env = { ...original, ...env };
    let result!: typeof import("../../../src/shared/constants/config").config;
    jest.isolateModules(() => {
      result = require("../../../src/shared/constants/config").config;
    });
    return result;
  } finally {
    process.env = original;
  }
}

test("defaults Push to 5 MiB and rejects unbounded or fractional sizes at startup", () => {
  expect(loadConfig({ SYNC_PUSH_LIMIT_MIB: undefined }).syncPushLimitMiB).toBe(
    5,
  );
  expect(loadConfig({ SYNC_PUSH_LIMIT_MIB: "8" }).syncPushLimitMiB).toBe(8);
  for (const value of ["0", "1.2", "65", "5mb"])
    expect(() => loadConfig({ SYNC_PUSH_LIMIT_MIB: value })).toThrow(
      "SYNC_PUSH_LIMIT_MIB",
    );
});

test("defaults to 15 minutes of access and 30 days between renewals", () => {
  const config = loadConfig({
    JWT_EXPIRES_IN: undefined,
    REFRESH_TOKEN_EXPIRES_IN: undefined,
  });
  expect(config.jwtExpiresIn).toBe("15m");
  expect(config.refreshTokenExpiresIn).toBe("30d");
  expect(
    loadConfig({ JWT_EXPIRES_IN: "90s", REFRESH_TOKEN_EXPIRES_IN: "2w" }),
  ).toMatchObject({ jwtExpiresIn: "90s", refreshTokenExpiresIn: "2w" });
});

test.each(["", "900", "-1d", "0s", "2.5h", "1ms", "100000000000d"])(
  "rejects ambiguous or invalid JWT duration %j during startup",
  (value) => {
    expect(() => loadConfig({ JWT_EXPIRES_IN: value })).toThrow(
      "JWT_EXPIRES_IN",
    );
    expect(() => loadConfig({ REFRESH_TOKEN_EXPIRES_IN: value })).toThrow(
      "REFRESH_TOKEN_EXPIRES_IN",
    );
  },
);

test("production requires distinct secrets and development allows the local fallback", () => {
  const JWT_SECRET = "a".repeat(32);
  for (const REFRESH_TOKEN_SECRET of [undefined, JWT_SECRET, "short"]) {
    expect(() =>
      loadConfig({ NODE_ENV: "production", JWT_SECRET, REFRESH_TOKEN_SECRET }),
    ).toThrow("REFRESH_TOKEN_SECRET");
  }
  expect(
    loadConfig({
      NODE_ENV: "production",
      JWT_SECRET,
      REFRESH_TOKEN_SECRET: "b".repeat(32),
    }).isProd,
  ).toBe(true);
  expect(
    loadConfig({
      NODE_ENV: "development",
      JWT_SECRET,
      REFRESH_TOKEN_SECRET: undefined,
    }).jwtRefreshSecret,
  ).toBe(JWT_SECRET);
});
