import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setup } from './fixtures/workshop.mjs';
import { photoSearch } from '../server/photo-search.mjs';

const jpeg = Buffer.concat([Buffer.from('ffd8ffe0','hex'),Buffer.from('synthetic photo')]);
const id = '4c9447af-dc33-4d64-b4ad-127c5b62597c';
const result = { id,title:'Robots',creator:'someone',license:'by-sa',license_version:'2.0',foreign_landing_url:'https://photos.example.test/1',extra:true };

async function library(t,answer) {
  const seen = [];
  const server = createServer((req,res) => { seen.push(req.url);answer(req,res); });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { seen,search:photoSearch('http://127.0.0.1:' + server.address().port) };
}
const json = (res,value,status = 200) => { res.writeHead(status,{ 'Content-Type':'application/json',Connection:'close' });res.end(JSON.stringify(value)); };

test('a project keeps its chosen icon and refuses anything else',async t => {
  const app = await setup(t);
  const project = (await app.api('projects',{ cookie:app.owner,data:{ name:'Lamp' } })).value;
  const patch = data => app.api('projects/' + project.id,{ cookie:app.owner,method:'PATCH',data });
  assert.equal(project.icon,'');
  for (const icon of ['drawing:rocket','🤖','👩‍🔧','']) assert.equal((await patch({ icon })).value.icon,icon);
  for (const icon of ['🤖🤖','robot','drawing:../x','<b>']) assert.equal((await patch({ icon })).status,400,icon);
});

test('photo results carry their credit and repeat searches are not sent again',async t => {
  const { seen,search } = await library(t,(req,res) => json(res,{ results:[result,{ ...result,id:'../../etc' },{ ...result,id:'0bd4125f-8112-4cc5-8020-d6f1c5d63794',license:'cc0',license_version:'1.0',creator:null,title:null,foreign_landing_url:'javascript:alert(1)' }] }));
  const found = await search.find('  Robot arm ');
  assert.deepEqual(found,[
    { id,title:'Robots',creator:'someone',licence:'CC BY-SA 2.0',page:'https://photos.example.test/1' },
    { id:'0bd4125f-8112-4cc5-8020-d6f1c5d63794',title:'Untitled photo',creator:'',licence:'CC0 1.0',page:'' },
  ]);
  assert.deepEqual(await search.find('robot ARM'),found);
  assert.equal(seen.length,1);
  const sent = new URL(seen[0],'http://library.test').searchParams;
  assert.deepEqual([sent.get('q'),sent.get('mature')],['robot arm','false']);
});

test('the daily limit and other failures are explained',async t => {
  let status = 429;
  const { search } = await library(t,(req,res) => json(res,{ detail:'no' },status));
  await assert.rejects(search.find('robot'),error => error.status === 429 && /today/.test(error.message));
  status = 500;
  await assert.rejects(search.find('robot'),error => error.status === 502);
  await assert.rejects(search.find('   '),error => error.status === 400);
  await assert.rejects(search.find('x'.repeat(101)),error => error.status === 400);
});

test('only pictures of a sensible size come through',async t => {
  let send = res => { res.writeHead(200,{ 'Content-Type':'image/jpeg',Connection:'close' });res.end(jpeg); };
  const { seen,search } = await library(t,(req,res) => send(res));
  assert.deepEqual(await search.picture(id),{ bytes:jpeg,type:'image/jpeg' });
  assert.equal(seen[0],'/v1/images/' + id + '/thumb/');
  send = res => { res.writeHead(200,{ 'Content-Type':'image/jpeg',Connection:'close' });res.end('<script>'); };
  await assert.rejects(search.picture(id),error => error.status === 502);
  send = res => { res.writeHead(200,{ 'Content-Type':'image/jpeg',Connection:'close' });res.end(Buffer.concat([jpeg,Buffer.alloc(6 * 1024 * 1024)])); };
  await assert.rejects(search.picture(id),error => error.status === 502);
  send = res => { res.writeHead(302,{ Location:'http://127.0.0.1:1/private',Connection:'close' });res.end(); };
  await assert.rejects(search.picture(id),error => error.status === 502);
});

test('only the owner can search for photos',async t => {
  const { seen,search } = await library(t,(req,res) => req.url.includes('/thumb/') ? (res.writeHead(200,{ 'Content-Type':'image/jpeg',Connection:'close' }),res.end(jpeg)) : json(res,{ results:[result] }));
  const app = await setup(t,{ photos:search });
  const friend = await app.signIn('friend');
  assert.equal((await app.api('photo-search?q=robot',{ cookie:friend })).status,403);
  assert.equal((await app.api('photo-search?q=robot')).status,401);
  assert.equal(seen.length,0);
  const found = await app.api('photo-search?q=robot',{ cookie:app.owner });
  assert.equal(found.value.length,1);
  const picture = await fetch(app.origin + '/api/photo-search/' + id,{ headers:{ Cookie:app.owner,Connection:'close' } });
  assert.deepEqual([picture.status,picture.headers.get('content-type'),Buffer.from(await picture.arrayBuffer()).equals(jpeg)],[200,'image/jpeg',true]);
  assert.equal((await app.api('photo-search/not-an-id',{ cookie:app.owner })).status,400);
});

test('every project gets a drawing, even with a new name or category',async () => {
  const { drawings,projectIcon,suggestDrawing } = await import('../web/drawings.ts');
  const cases = [['Lightsabre v3','Electronics','sword'],['Desk lamp','Other','lamp'],['Robot arm','Other','robot'],['Scarf','Other','box'],['','A category from the future','box'],
    ['Sensor enclosure','Electronics','chip'],['Lightweight bracket','Mechanical engineering','gear'],['Scarcity tracker','Software development','code'],['Workshop storage wall','Room improvements','shelf']];
  for (const [name,category,drawing] of cases) assert.equal(suggestDrawing(name,category),drawing,name);
  assert.deepEqual(projectIcon('drawing:rocket','Desk lamp',''),{ emoji:'',drawing:'rocket' });
  assert.deepEqual(projectIcon('drawing:constructor','Desk lamp',''),{ emoji:'',drawing:'lamp' });
  assert.deepEqual(projectIcon('🤖','Scarf',''),{ emoji:'🤖',drawing:'box' });
  assert.ok(Object.values(drawings).every(drawing => drawing.label && drawing.path && !drawing.path.includes('NaN')));
});
