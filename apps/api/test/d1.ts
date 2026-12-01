import { Database, type SQLQueryBindings } from "bun:sqlite";

/** Real SQLite queries with the D1 methods used by Drizzle; no network or persistent data. */
export async function createTestDb() {
  const sqlite = new Database(":memory:");
  for (const migration of [
    "0000_init.sql",
    "0001_indexes.sql",
    "0002_admin_fields.sql",
    "0003_admin_indexes.sql",
    "0004_credits.sql",
  ]) {
    sqlite.exec(await Bun.file(new URL(`../migrations/${migration}`, import.meta.url)).text());
  }

  function prepare(sql: string, params: unknown[] = []) {
    const execute = () => ({ success: true, results: sqlite.query(sql).all(...(params as SQLQueryBindings[])) });
    return {
      bind: (...values: unknown[]) => prepare(sql, values),
      raw: async () => sqlite.query(sql).values(...(params as SQLQueryBindings[])),
      all: async () => execute(),
      run: async () => ({ success: true, meta: sqlite.query(sql).run(...(params as SQLQueryBindings[])) }),
      execute,
    };
  }

  const binding = {
    prepare,
    batch: async (statements: ReturnType<typeof prepare>[]) =>
      sqlite.transaction(() => statements.map((statement) => statement.execute()))(),
  } as unknown as D1Database;
  return { sqlite, binding };
}
