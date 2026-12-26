import { resolve } from "node:path";
import { backupDatabase } from "./database-backup-lib.mjs";

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

const urlEnvironment = option("--url-env", "DATABASE_URL");
if (!/^[A-Z][A-Z0-9_]*$/.test(urlEnvironment)) throw new Error("--url-env must be an environment variable name");
const url = process.env[urlEnvironment];
if (!url) throw new Error(`${urlEnvironment} is required`);
const database = decodeURIComponent(new URL(url).pathname.slice(1));
const stamp = new Date().toISOString().replaceAll(":", "-");
const outputPath = resolve(option("--output", `.tmp/backups/${database}-${stamp}.json`));
const result = await backupDatabase({ url, outputPath });
console.log(JSON.stringify(result, null, 2));
