import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { setup } from './fixtures/workshop.mjs';
import { linkDetails } from '../shared/model-link.mjs';
import { slicedFilaments, slicedPlates } from '../shared/sliced-file.mjs';

const sliced = body => zipSync({ '3D/3dmodel.model':strToU8('<model/>'),'Metadata/slice_info.config':strToU8('<?xml version="1.0" encoding="UTF-8"?><config>' + body + '</config>') });

test('a request keeps every filament and its weight',async t => {
  const app = await setup(t);
  const friend = await app.signIn('friend');
  const filaments = [{ material:'PETG',colour:'Black',grams:12.5 },{ material:'PLA',colour:'#ff6a13',grams:null }];
  const sent = await app.api('requests',{ cookie:friend,data:{ name:'Sign',modelUrl:'https://example.test/sign',filaments } });
  assert.equal(sent.status,201,JSON.stringify(sent.value));
  assert.deepEqual(sent.value.filaments,filaments);
  assert.deepEqual([sent.value.material,sent.value.colour],['PETG','Black']);
  const listed = (await app.api('requests',{ cookie:app.owner })).value.find(row => row.id === sent.value.id);
  assert.deepEqual(listed.filaments,filaments);
});

test('a guest can send several filaments and retry safely',async t => {
  const app = await setup(t);
  const data = { guestName:'Sam',name:'Sign',modelUrl:'https://example.test/sign',clientRequestId:crypto.randomUUID(),trackingKey:'ab'.repeat(32),
    filaments:[{ material:'PLA',colour:'White',grams:20 },{ material:'PLA',colour:'Red',grams:4 }] };
  const key = await app.link();
  const first = await app.api('guest/requests',{ key,data });
  assert.equal(first.status,201,JSON.stringify(first.value));
  assert.equal(first.value.filaments.length,2);
  assert.equal((await app.api('guest/requests',{ key,data })).status,201);
  assert.equal((await app.api('guest/requests',{ key,data:{ ...data,filaments:data.filaments.slice(1) } })).status,409);
});

test('impossible filament lists are refused, and older requests still work',async t => {
  const app = await setup(t);
  const friend = await app.signIn('friend');
  const send = filaments => app.api('requests',{ cookie:friend,data:{ name:'Sign',modelUrl:'https://example.test/sign',material:'ABS',filaments } });
  for (const filaments of [[],[{ material:'Wood glue' }],[{ material:'PLA',grams:0 }],[{ material:'PLA',grams:-4 }],Array(17).fill({ material:'PLA' })]) {
    assert.equal((await send(filaments)).status,400,JSON.stringify(filaments));
  }
  const older = (await send(undefined)).value;
  assert.deepEqual([older.material,older.filaments],['ABS',undefined]);
});

test('a model link gives its site and name without being opened',() => {
  const cases = {
    'https://makerworld.com/en/models/40146-articulated-dragon?from=search#profileId-1':['MakerWorld','Articulated dragon'],
    'https://makerworld.com/models/40146':['MakerWorld',''],
    'https://www.printables.com/model/3161-3d-benchy/files':['Printables','3d benchy'],
    'https://www.thingiverse.com/thing:763622':['Thingiverse',''],
    'https://cults3d.com/en/3d-model/tool/cable-clip-v2':['Cults','Cable clip v2'],
    'https://thangs.com/designer/someone/3d-model/Desk%20Hook-881234':['Thangs','Desk Hook'],
    'https://printables.com.example.test/model/1-not-it':['',''],
    'https://example.test/model/1-something':['',''],
    'https://www.printables.com/model/1-%E0%A4%A':['Printables',''],
    'not a link':['',''],
  };
  for (const [link,[site,name]] of Object.entries(cases)) assert.deepEqual(linkDetails(link),{ site,name },link);
});

test('a sliced 3MF gives its filaments and weights',() => {
  const file = sliced(`<plate><metadata key="prediction" value="3600"/><filament id="1" type="PLA" color="#FF6A13FF" used_m="4" used_g="12.34"/><filament id="2" type="PETG" color="#000000" used_g="3"/></plate>
    <plate><filament id="1" type="PLA" color="#FF6A13FF" used_g="1.1"/><filament id="3" type="PA-CF" color="oops" used_g="2"/><filament id="4" type="PVA" color="#ffffff" used_g="0"/></plate>`);
  assert.deepEqual(slicedFilaments(file),[
    { material:'PLA',colour:'#ff6a13',grams:13.44 },{ material:'PETG',colour:'#000000',grams:3 },{ material:'Engineering filament',colour:'',grams:2 },
  ]);
});

test('files without slicing results give nothing',() => {
  assert.deepEqual(slicedFilaments(zipSync({ '3D/3dmodel.model':strToU8('<model/>') })),[]);
  assert.deepEqual(slicedFilaments(sliced('<plate/>')),[]);
  assert.deepEqual(slicedFilaments(strToU8('PK not a zip')),[]);
  assert.deepEqual(slicedFilaments(sliced('<plate><filament type="PLA" used_g="lots"/>')),[]);
  assert.deepEqual(slicedFilaments(zipSync({ 'Metadata/slice_info.config':new Uint8Array(3 * 1024 * 1024) })),[]);
});

test('owner slicer estimates use plate numbers, time in seconds and complete filament weights',() => {
  assert.deepEqual(slicedPlates(sliced(`
    <plate><metadata key="index" value="2"/><metadata key="prediction" value="3660"/><metadata key="weight" value="51.2"/><filament used_g="30"/></plate>
    <plate><metadata key="index" value="7"/><filament used_g="3.25"/><filament used_g="2.5"/><filament used_g="0"/></plate>
    <plate><metadata key="prediction" value="90"/><filament used_g="2.5"/><filament used_m="1.5"/></plate>
    <plate><metadata key="first_layer_time" value="90"/><filament used_g="no value"/></plate>
  `)),[
    { index:2,seconds:3660,grams:51.2 },{ index:7,seconds:null,grams:5.75 },{ index:3,seconds:90,grams:null },
  ]);
  assert.deepEqual(slicedPlates(sliced('<plate><metadata key="prediction" value="900000000"/><filament used_g="0x10"/></plate>')),[]);
  assert.deepEqual(slicedPlates(sliced('<header/>')),[]);
  assert.deepEqual(slicedPlates(zipSync({ 'Metadata/slice_info.config':new Uint8Array(3 * 1024 * 1024) })),[]);
});
