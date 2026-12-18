// Keep the developer's .env out of tests, including those that switch NODE_ENV.
process.loadEnvFile = jest.fn();
process.env.NODE_ENV = "test";
process.env.PORT = "3001";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test_db";
process.env.JWT_SECRET = "test-secret-key-for-jwt-tokens-at-least-32-chars";
process.env.REFRESH_TOKEN_SECRET =
  "test-refresh-secret-key-for-jwt-refresh-tokens-at-least-32-chars";

jest.mock("../src/infrastructure/database/prisma/client", () => ({
  prisma: { $disconnect: jest.fn() },
}));
