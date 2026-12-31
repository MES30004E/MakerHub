import assert from 'node:assert/strict';
import { test } from 'node:test';
import Papa from 'papaparse';
import { setup } from './fixtures/workshop.mjs';

const page = 'https://cad.onshape.com/documents/0123456789abcdef01234567/w/0123456789abcdef01234567/e/0123456789abcdef01234567';

async function workshop(t) {
  const app = await setup(t);
  const { value } = await app.api('projects',{ cookie:app.owner,data:{ name:'Lamp' } });
  const save = data => app.api('projects/' + value.id,{ cookie:app.owner,method:'PATCH',data });
  return { app,save,read:async () => (await app.api('projects',{ cookie:app.owner })).value.find(row => row.id === value.id) };
}

test('a project keeps links to its Onshape documents',async t => {
  const { save,read } = await workshop(t);
  assert.deepEqual((await read()).onshape,[]);
  const onshape = [{ name:'Lamp base',url:page },{ name:'Work account',url:page.replace('cad.','company.') }];
  assert.equal((await save({ onshape })).status,200);
  assert.equal((await save({ name:'Desk lamp' })).status,200);
  const row = await read();
  assert.deepEqual([row.name,row.onshape],['Desk lamp',onshape]);
});

test('only Onshape document links are accepted',async t => {
  const { save,read } = await workshop(t);
  const bad = ['javascript:alert(1)',page.replace('https','http'),'https://cad.onshape.com/signin','https://onshape.com.example.test/documents/1','https://evilonshape.com/documents/1',page.replace('//','//me:secret@'),''];
  for (const url of bad) assert.equal((await save({ onshape:[{ name:'Base',url }] })).status,400,url);
  assert.equal((await save({ onshape:[{ name:'',url:page }] })).status,400);
  assert.equal((await save({ onshape:[{ name:'One',url:page },{ name:'Again',url:page }] })).status,400);
  assert.equal((await save({ onshape:Array.from({ length:21 },(_,index) => ({ name:'Base',url:page + index })) })).status,400);
  assert.deepEqual((await read()).onshape,[]);
});

test('Onshape links survive a CSV export and import',async t => {
  const { app,save } = await workshop(t);
  const onshape = [{ name:'Base, "v2"',url:page }];
  await save({ onshape });
  const text = await fetch(app.origin + '/api/csv/projects',{ headers:{ Cookie:app.owner,Connection:'close' } }).then(response => response.text());
  const [row] = Papa.parse(text,{ header:true }).data;
  const csv = Papa.unparse([{ name:'Copied lamp',onshape:row.onshape },{ name:'Broken lamp',onshape:'[not json' }]);
  const preview = await app.api('csv/preview',{ cookie:app.owner,data:{ kind:'projects',csv } });
  assert.deepEqual(preview.value.rows[0].data.onshape,onshape);
  assert.match(preview.value.rows[1].error,/Onshape/);
});
