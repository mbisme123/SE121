import test, { after } from "node:test";
import assert from "node:assert/strict";
import { parseInventorySizes } from "../../lib/inventory.ts";
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { getPool } = await import("../../lib/database.ts");
const pool = getPool();
after(() => pool.end());
test("every color needs valid unique sizes with its own integer stock and warning", () => {
  const valid = [{ size: "M", quantity: 3, warningQuantity: 1 }, { size: "L", quantity: 0, warningQuantity: 5 }];
  assert.deepEqual(parseInventorySizes(valid), valid);
  for (const sizes of [undefined, [], [...valid,valid[0]], [{...valid[0],size:"XXL"}], [{...valid[0],quantity:-1}], [{...valid[0],quantity:"2"}], [{...valid[0],quantity:1.5}], [{...valid[0],warningQuantity:-1}], [{...valid[0],warningQuantity:"2"}], [{...valid[0],warningQuantity:1.5}], [{size:"M",quantity:2}], [{...valid[0],quantity:1000001}], [{...valid[0],warningQuantity:1000001}], [null]])
    assert.equal(parseInventorySizes(sizes), null);
});

test("explicit item, color and size order preserves totals and public cart stock", async () => {
  const { inventoryWriter, inventoryReader, imageReader } = await import("../../lib/inventory-repository.ts");
  const { catalogGET } = await import("../../lib/store-catalog.ts");
  const { readCart, productStock, productSizes } = await import("../../lib/catalog.ts");
  await pool.execute("DELETE FROM inventory WHERE id LIKE 'taskfour-sizes-%'");
  const input = { name:"Áo thử theo size", category:"Áo thun", gender:"Unisex", price:249000, fabric:"taskfoursizes", care:"Giặt nhẹ", quantity:9 };
  const colors = [
    {id:"taskfour-sizes-z",name:"Đen",hex:"#000000",image:Buffer.from([0,255,1]),quantity:5,warningQuantity:1,sizes:[{size:"L",quantity:3,warningQuantity:2},{size:"M",quantity:2,warningQuantity:1}]},
    {id:"taskfour-sizes-a",name:"Trắng",hex:"#ffffff",image:Buffer.from([2,3]),quantity:4,warningQuantity:0,sizes:[{size:"S",quantity:4,warningQuantity:0}]}
  ];
  await inventoryWriter.create("taskfour-sizes-z-old", {input,colors});
  await inventoryWriter.create("taskfour-sizes-a-new", {input:{...input,quantity:0},colors:[]});
  const page = await inventoryReader.list("taskfoursizes",1);
  assert.deepEqual(page.items.map(item=>item.id),["taskfour-sizes-a-new","taskfour-sizes-z-old"]);
  const item = page.items[1];
  assert.equal(typeof item.version,"number");
  assert.equal(typeof item.price,"number");
  assert.equal(item.quantity,9);
  assert.deepEqual(item.colors.map(color=>color.id),["taskfour-sizes-z","taskfour-sizes-a"]);
  assert.deepEqual(item.colors[0].sizes,[{size:"M",quantity:2,warningQuantity:1},{size:"L",quantity:3,warningQuantity:2}]);
  assert.deepEqual(await imageReader.image(colors[0].id),colors[0].image);
  const product = (await (await catalogGET()).json()).data.products.find(p=>p.id===item.id);
  assert.deepEqual(product.colors,["Đen","Trắng"]);
  assert.deepEqual(product.colorSizeQuantities,{"Đen":{M:2,L:3},"Trắng":{S:4}});
  assert.deepEqual(productSizes(product,"Đen"),["M","L"]);
  assert.equal(productStock(product,"Đen","S"),0);
  assert.equal(JSON.stringify(product).includes("warningQuantity"),false);
  const lines = [{productId:item.id,color:"Đen",size:"M",quantity:2},{productId:item.id,color:"Đen",size:"L",quantity:3},{productId:item.id,color:"Trắng",size:"S",quantity:4}];
  assert.equal(readCart(JSON.stringify(lines),[product]).reduce((n,line)=>n+line.quantity,0),9);
  const edited = await inventoryWriter.update(item.id,{input,expectedVersion:item.version,colors:[{...colors[0],sizes:[colors[0].sizes[0]]},colors[1]]});
  assert.equal(edited.quantity,7);
  const latest = (await (await catalogGET()).json()).data.products.find(p=>p.id===item.id);
  assert.deepEqual(readCart(JSON.stringify(lines),[latest]),lines.slice(1));
});

test("ordering migrations are repeatable and keep explicit color positions", async () => {
  const { runMigrations } = await import("../../lib/database.ts");
  await runMigrations(pool);
  await runMigrations(pool);
  const [columns] = await pool.query("SELECT table_name AS tableName,column_name AS columnName FROM information_schema.columns WHERE table_schema=DATABASE() AND ((table_name='inventory' AND column_name='sort_order') OR (table_name='inventory_colors' AND column_name='position')) ORDER BY table_name");
  assert.deepEqual(columns,[{tableName:"inventory",columnName:"sort_order"},{tableName:"inventory_colors",columnName:"position"}]);
  const [positions] = await pool.execute("SELECT id,position FROM inventory_colors WHERE inventory_id='taskfour-sizes-z-old' ORDER BY position,id");
  assert.deepEqual(positions,[{id:"taskfour-sizes-z",position:0},{id:"taskfour-sizes-a",position:1}]);
});
