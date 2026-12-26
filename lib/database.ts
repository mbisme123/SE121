import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createPool, type Pool, type PoolConnection } from "mysql2/promise";

let pool: Pool | undefined;

export function getPool(): Pool {
  if (pool) return pool;
  const uri = process.env.DATABASE_URL;
  if (!uri) throw new Error("DATABASE_URL is required");
  pool = createPool({
    uri,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  return pool;
}

export async function withTransaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (cause) {
    await connection.rollback();
    throw cause;
  } finally {
    connection.release();
  }
}

export async function runMigrations(target: Pool = getPool()): Promise<void> {
  const directory = join(process.cwd(), "database", "migrations");
  const files = (await readdir(directory)).filter(file => file.endsWith(".up.sql")).sort();
  const connection = await target.getConnection();
  try {
    for (const file of files) {
      const sql = await readFile(join(directory, file), "utf8");
      for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
        await connection.query(statement);
      }
    }
  } finally {
    connection.release();
  }
}
