import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { createPool } from "mysql2/promise";

const format = "forme-mysql-logical-backup";
const version = 1;

function databaseName(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Database URL is invalid");
  }
  if (parsed.protocol !== "mysql:") throw new Error("Database URL must use mysql://");
  const name = decodeURIComponent(parsed.pathname.slice(1));
  if (!name) throw new Error("Database URL must include a database name");
  return name;
}

export function assertSafeRestoreTarget(url) {
  const name = databaseName(url);
  if (!/_(?:test|dev)$/.test(name)) throw new Error("Restore database name must end in _test or _dev");
  return name;
}

function identifier(value) {
  if (!/^[A-Za-z0-9_$]+$/.test(value)) throw new Error(`Unsafe MySQL identifier: ${value}`);
  return `\`${value}\``;
}

function encodeCell(value) {
  if (value === null) return { type: "null" };
  if (Buffer.isBuffer(value)) return { type: "buffer", value: value.toString("base64") };
  if (value instanceof Date) return { type: "date", value: value.toISOString() };
  if (typeof value === "bigint") return { type: "bigint", value: value.toString() };
  if (["string", "number", "boolean"].includes(typeof value)) return { type: typeof value, value };
  throw new Error(`Unsupported MySQL value type: ${typeof value}`);
}

function decodeCell(cell) {
  if (!cell || typeof cell !== "object" || typeof cell.type !== "string") throw new Error("Backup contains an invalid cell");
  if (cell.type === "null") return null;
  if (cell.type === "buffer") return Buffer.from(cell.value, "base64");
  if (cell.type === "date") return new Date(cell.value);
  if (cell.type === "bigint") return cell.value;
  if (["string", "number", "boolean"].includes(cell.type)) return cell.value;
  throw new Error(`Backup contains an unsupported cell type: ${cell.type}`);
}

function digest(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

async function baseTables(connection) {
  const [rows] = await connection.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
  return rows.map(row => String(Object.values(row)[0])).sort();
}

export async function backupDatabase({ url, outputPath, now = new Date() }) {
  if (!url) throw new Error("A database URL is required for backup");
  if (!outputPath) throw new Error("An output path is required for backup");
  const sourceDatabase = databaseName(url);
  const pool = createPool({ uri: url, supportBigNumbers: true, bigNumberStrings: true, connectionLimit: 1 });
  const connection = await pool.getConnection();
  let transactionOpen = false;
  try {
    await connection.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await connection.query("START TRANSACTION WITH CONSISTENT SNAPSHOT");
    transactionOpen = true;
    const tables = [];
    for (const name of await baseTables(connection)) {
      identifier(name);
      const [createRows] = await connection.query(`SHOW CREATE TABLE ${identifier(name)}`);
      const createSql = createRows[0]?.["Create Table"];
      if (typeof createSql !== "string") throw new Error(`Cannot read schema for table ${name}`);
      const [rows, fields] = await connection.query(`SELECT * FROM ${identifier(name)}`);
      const columns = fields.map(field => String(field.name));
      columns.forEach(identifier);
      tables.push({ name, createSql, columns, rows: rows.map(row => columns.map(column => encodeCell(row[column]))) });
    }
    await connection.commit();
    transactionOpen = false;
    const payload = { format, version, createdAt: now.toISOString(), database: sourceDatabase, tables };
    const document = { ...payload, checksum: { algorithm: "sha256", value: digest(payload) } };
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${JSON.stringify(document)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
    return { database: sourceDatabase, tableCount: tables.length, rowCount: tables.reduce((sum, table) => sum + table.rows.length, 0), outputPath };
  } catch (cause) {
    if (transactionOpen) await connection.rollback();
    throw cause;
  } finally {
    connection.release();
    await pool.end();
  }
}

function validateBackup(document) {
  if (!document || typeof document !== "object") throw new Error("Backup document is invalid");
  const { checksum, ...payload } = document;
  if (payload.format !== format || payload.version !== version || !Array.isArray(payload.tables)) throw new Error("Backup format is unsupported");
  if (checksum?.algorithm !== "sha256" || checksum.value !== digest(payload)) throw new Error("Backup checksum does not match");
  for (const table of payload.tables) {
    identifier(table.name);
    if (typeof table.createSql !== "string" || !Array.isArray(table.columns) || !Array.isArray(table.rows)) throw new Error("Backup table is invalid");
    table.columns.forEach(identifier);
    if (table.rows.some(row => !Array.isArray(row) || row.length !== table.columns.length)) throw new Error(`Backup rows are invalid for table ${table.name}`);
  }
  return payload;
}

export async function restoreDatabase({ url, inputPath }) {
  const targetDatabase = assertSafeRestoreTarget(url);
  if (!inputPath) throw new Error("An input path is required for restore");
  const document = JSON.parse(await readFile(inputPath, "utf8"));
  const backup = validateBackup(document);
  const pool = createPool({ uri: url, supportBigNumbers: true, bigNumberStrings: true, connectionLimit: 1 });
  const connection = await pool.getConnection();
  let insertsOpen = false;
  try {
    await connection.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const name of await baseTables(connection)) await connection.query(`DROP TABLE ${identifier(name)}`);
    for (const table of backup.tables) await connection.query(table.createSql);
    await connection.beginTransaction();
    insertsOpen = true;
    for (const table of backup.tables) {
      if (!table.rows.length) continue;
      const columns = table.columns.map(identifier).join(", ");
      for (let offset = 0; offset < table.rows.length; offset += 100) {
        const rows = table.rows.slice(offset, offset + 100).map(row => row.map(decodeCell));
        await connection.query(`INSERT INTO ${identifier(table.name)} (${columns}) VALUES ?`, [rows]);
      }
    }
    await connection.commit();
    insertsOpen = false;
    return { database: targetDatabase, sourceDatabase: backup.database, tableCount: backup.tables.length, rowCount: backup.tables.reduce((sum, table) => sum + table.rows.length, 0) };
  } catch (cause) {
    if (insertsOpen) await connection.rollback();
    throw cause;
  } finally {
    await connection.query("SET FOREIGN_KEY_CHECKS = 1").catch(() => {});
    connection.release();
    await pool.end();
  }
}
