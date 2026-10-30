import test, { after } from 'node:test';
import assert from 'node:assert/strict';
if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) throw new Error('Dedicated TEST_DATABASE_URL is required');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {getPool,runMigrations}=await import('../../lib/database.ts');
const {inventoryWriter,inventoryColorReader,imageReader}=await import('../../lib/inventory-repository.ts');
const db=getPool();
await db.execute("DELETE FROM inventory WHERE id LIKE 'tasksix-legacy-stock-%'");
after(async()=>{await db.execute("DELETE FROM inventory WHERE id LIKE 'tasksix-legacy-stock-%'");await db.end();});

test('current MySQL stock keeps color/size totals and images through metadata edits and repeat migrations',async()=>{
 const input={name:'Áo tồn kho',category:'Áo thun',price:101,quantity:7,fabric:'Cotton',care:'Giặt nhẹ'};
 const colors=[{id:'tasksix-legacy-stock-white',name:'Trắng',hex:'#ffffff',image:Buffer.from('original-image'),quantity:4,warningQuantity:1,sizes:[{size:'M',quantity:4,warningQuantity:1}]},{id:'tasksix-legacy-stock-black',name:'Đen',hex:'#000000',image:Buffer.from('other-image'),quantity:3,warningQuantity:5,sizes:[{size:'S',quantity:3,warningQuantity:5}]}];
 const item=await inventoryWriter.create('tasksix-legacy-stock-one',{input,colors});
 assert.equal(item.quantity,7);
 assert.deepEqual(item.colors.map(c=>[c.quantity,c.warningQuantity]),[[4,1],[3,5]]);
 await inventoryWriter.create('tasksix-legacy-stock-no-color',{input:{...input,quantity:11},colors:undefined});
 await inventoryWriter.update(item.id,{input:{...input,name:'Tên đổi',quantity:999},colors:undefined});
 await runMigrations(db); await runMigrations(db);
 assert.deepEqual((await inventoryColorReader.colors(item.id)).map(c=>[c.quantity,c.warningQuantity,c.sizes]),[[4,1,[{size:'M',quantity:4,warningQuantity:1}]],[3,5,[{size:'S',quantity:3,warningQuantity:5}]]]);
 assert.equal((await imageReader.image(colors[0].id)).toString(),'original-image');
 const [rows]=await db.execute("SELECT id,quantity FROM inventory WHERE id LIKE 'tasksix-legacy-stock-%' ORDER BY id");
 assert.deepEqual(rows,[{id:'tasksix-legacy-stock-no-color',quantity:11},{id:'tasksix-legacy-stock-one',quantity:7}]);
 await assert.rejects(()=>db.execute("UPDATE inventory_colors SET quantity=-1 WHERE id=?",[colors[0].id]));
 await assert.rejects(()=>db.execute("UPDATE inventory_colors SET warning_quantity=1000001 WHERE id=?",[colors[0].id]));
 await assert.rejects(()=>db.execute("UPDATE inventory_color_sizes SET quantity=-1 WHERE color_id=?",[colors[0].id]));
 await assert.rejects(()=>db.execute("UPDATE inventory_color_sizes SET warning_quantity=1000001 WHERE color_id=?",[colors[0].id]));
});
