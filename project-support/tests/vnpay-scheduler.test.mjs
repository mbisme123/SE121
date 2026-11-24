import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('Windows VNPay scheduler has explicit actions and does not pass secrets',()=>{
 const path=fileURLToPath(new URL('../../scripts/register-vnpay-reconcile-task.ps1',import.meta.url));
 const source=readFileSync(path,'utf8');
 assert.match(source,/ValidateSet\('register',\s*'remove'\)/i);
 assert.match(source,/FORME-VNPay-Reconcile-Sandbox/);
 assert.match(source,/RepetitionInterval/);assert.match(source,/Minutes\s+5/);
 assert.match(source,/WorkingDirectory/);assert.match(source,/payments:vnpay:reconcile/);
 assert.doesNotMatch(source,/VNPAY_HASH_SECRET|PAYMENT_CRON_SECRET/);
 const check=fileURLToPath(new URL('../../scripts/check-vnpay-scheduler-config.mjs',import.meta.url));
 const missing=spawnSync(process.execPath,['--experimental-strip-types',check],{env:{},encoding:'utf8'});
 assert.notEqual(missing.status,0); assert.equal(missing.stdout,'');
 const invalid=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',path,'-Action','invalid'],{encoding:'utf8'});
 assert.notEqual(invalid.status,0);
});
