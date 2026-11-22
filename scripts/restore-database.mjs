import { resolve } from "node:path";
import { restoreDatabase } from "./database-backup-lib.mjs";

function requiredOption(name) {
  const index = process.argv.indexOf(name);
  const value = index === -1 ? "" : process.argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} is required`);
  return value;
}

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

const urlEnvironment = option("--url-env", "TEST_DATABASE_URL");
if (!/^[A-Z][A-Z0-9_]*$/.test(urlEnvironment)) throw new Error("--url-env must be an environment variable name");
const url = process.env[urlEnvironment];
if (!url) throw new Error(`${urlEnvironment} is required`);
const result = await restoreDatabase({ url, inputPath: resolve(requiredOption("--input")) });
console.log(JSON.stringify(result, null, 2));
