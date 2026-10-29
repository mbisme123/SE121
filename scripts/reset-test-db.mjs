import { resetTestDatabase } from "./prepare-test-db.mjs";

const url = await resetTestDatabase();
console.log(JSON.stringify({ database: new URL(url).pathname.slice(1), accounts: 4, products: 7, orders: 24 }, null, 2));
