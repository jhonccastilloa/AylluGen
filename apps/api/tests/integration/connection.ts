// Only integration suites import this module. Never fall back to DATABASE_URL.
const connectionString = process.env.TEST_DATABASE_URL?.trim() ?? "";
const url = URL.parse(connectionString);
if (
  !url ||
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !url.hostname ||
  url.pathname.length < 2
) {
  throw new Error(
    "Set TEST_DATABASE_URL to an isolated PostgreSQL database with a host and database name. For unit tests only, run pnpm test:unit.",
  );
}

// pg gives URL options precedence over the suite's search_path.
if (url.searchParams.has("options")) {
  throw new Error(
    "Remove options from TEST_DATABASE_URL so each suite can isolate its schema.",
  );
}

export function testDatabaseOptions(schema: string) {
  return {
    connectionString,
    connectionTimeoutMillis: 5_000,
    options: `-c search_path=${schema} -c statement_timeout=15000`,
  };
}
