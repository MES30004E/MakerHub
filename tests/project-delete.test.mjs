import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setup } from './fixtures/workshop.mjs';

async function workshop(t) {
  const app = await setup(t);
  const send = async (path,data,method) => {
    const { status,value } = await app.api(path,{ cookie:app.owner,data,method:method ?? (data ? 'POST' : 'GET') });
    assert.ok(status < 300,path + ' ' + status + ' ' + JSON.stringify(value));
    return value;
  };
  const row = async (kind,id) => (await send(kind)).find(item => item.id === id);
  const remove = ({ id,updatedAt },cookie = app.owner) => app.api('projects/' + id + '?' + new URLSearchParams({ updatedAt }),{ cookie,method:'DELETE' });
  const upload = async (target,id,name,text) => {
    const { status,value } = await app.api('files?' + new URLSearchParams({ target,id,name }),{ cookie:app.owner,raw:Buffer.from(text) });
    assert.equal(status,201,JSON.stringify(value));
    return value;
  };
  return { app,send,row,remove,upload,blobs:() => readdirSync(join(app.root,'blobs')).length };
}

test('deleting a project removes its own records and frees reserved stock',async t => {
  const { app,send,row,remove,upload,blobs } = await workshop(t);
  const project = await send('projects',{ name:'Lamp' }),other = await send('projects',{ name:'Desk',relatedId:project.id });
  const child = await send('projects',{ name:'Base',subassemblyOf:project.id });
  const task = await send('tasks',{ title:'Print shade',projectId:project.id });
  await send('tasks',{ title:'Sand it',projectId:project.id,parentId:task.id });
  const part = await send('inventory',{ name:'Screw',initial:10 });
  const line = await send('bom',{ projectId:project.id,itemId:part.id,required:6 });
  await send('stock',{ itemId:part.id,bomId:line.id,kind:'consume',quantity:2 });
  await send('stock',{ itemId:part.id,bomId:line.id,kind:'reserve',quantity:3 });
  await upload('projects',project.id,'notes.txt','only here');
  await upload('projects',project.id,'shared.txt','shared text');
  await upload('projects',other.id,'shared.txt','shared text');
  assert.equal(blobs(),2);

  const result = await remove(await row('projects',project.id));
  assert.equal(result.status,200,JSON.stringify(result.value));
  assert.equal(await row('projects',project.id),undefined);
  assert.deepEqual(await send('tasks'),[]);
  assert.deepEqual(await send('bom'),[]);
  const stock = await row('inventory',part.id);
  assert.deepEqual([stock.quantity,stock.reserved,stock.available],[8,0,8]);
  const history = await send('stock');
  assert.deepEqual(history.map(entry => [entry.kind,entry.quantity,entry.bomId]).sort(),[['consume',2,null],['opening',10,null],['release',3,null],['reserve',3,null]]);
  assert.equal((await row('projects',other.id)).relatedId,null);
  assert.equal((await row('projects',child.id)).subassemblyOf,null);
  assert.equal(blobs(),1,'a file another project also uses is kept');
  assert.equal(app.db.prepare('PRAGMA foreign_key_check').all().length,0);
});

test('purchases, prints and specifications outlive the project they were for',async t => {
  const { send,row,remove } = await workshop(t);
  const project = await send('projects',{ name:'Lamp' }),other = await send('projects',{ name:'Desk' });
  const part = await send('inventory',{ name:'LED' });
  const line = await send('bom',{ projectId:project.id,itemId:part.id,required:5 }),kept = await send('bom',{ projectId:other.id,itemId:part.id,required:5 });
  const received = await send('purchases',{ name:'LEDs',projectId:project.id,itemId:part.id,bomId:line.id,quantity:4,status:'Ordered',actualSgd:8 });
  await send('purchases/' + received.id + '/receive',{});
  const split = await send('purchases',{ name:'Shared LEDs',itemId:part.id,quantity:6,status:'Ordered',estimatedSgd:6 });
  await send('purchases/' + split.id + '/shares',{ updatedAt:split.updatedAt,shares:[{ bomId:line.id,quantity:2 },{ bomId:kept.id,quantity:3 }] });
  const print = await send('prints',{ name:'Shade',projectId:project.id });
  await send('projects/' + project.id + '/requirements',{ quantity:1,specification:{ name:'LED strip' } });

  assert.equal((await remove(await row('projects',project.id))).status,200);
  const after = await row('purchases',received.id);
  assert.deepEqual([after.projectId,after.bomId,after.status,after.quantity,after.actualSgd],[null,null,'Received',4,8]);
  const divided = await row('purchases',split.id);
  assert.deepEqual([divided.shares.map(share => [share.bomId,share.quantity]),divided.spare.quantity],[[[kept.id,3]],3]);
  assert.equal((await row('prints',print.id)).projectId,null);
  assert.equal((await row('inventory',part.id)).quantity,4);
  assert.equal((await send('component-specs')).length,1);
  // They can still be edited, so nothing points at the missing project.
  await send('prints/' + print.id,{ name:'Lamp shade' },'PATCH');
});

test('only an owner looking at the current version can delete a project',async t => {
  const { app,send,row,remove } = await workshop(t);
  const project = await send('projects',{ name:'Lamp' });
  await send('projects/' + project.id,{ name:'Desk lamp' },'PATCH');
  assert.equal((await remove(project)).status,409);
  const current = await row('projects',project.id);
  assert.equal((await remove(current,await app.signIn('friend'))).status,403);
  assert.equal((await app.api('projects/' + project.id,{ cookie:app.owner,method:'DELETE' })).status,400);
  assert.equal((await app.api('tasks/' + project.id + '?updatedAt=x',{ cookie:app.owner,method:'DELETE' })).status,404);
  assert.equal((await remove(current)).status,200);
  assert.equal((await remove(current)).status,404);
});
