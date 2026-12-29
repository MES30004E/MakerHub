import assert from 'node:assert/strict';
import { test } from 'node:test';

test('ASCII and binary STL previews preserve and centre their triangle coordinates', async () => {
  const { parseStl } = await import('../shared/stl-preview.mjs');
  const ascii = new TextEncoder().encode(`solid fixture
facet normal 0 0 1
  outer loop
    vertex 2 6 9
    vertex 6 6 9
    vertex 2 8 9
  endloop
endfacet
endsolid fixture`);
  const binary = new Uint8Array(134);
  const view = new DataView(binary.buffer);
  binary.set(new TextEncoder().encode('solid binary header'));
  view.setUint32(80,1,true);
  [2,6,9,6,6,9,2,8,9].forEach((value,index) => view.setFloat32(96+index*4,value,true));
  const expected = [-0.5,-0.25,0,0.5,-0.25,0,-0.5,0.25,0];
  assert.deepEqual([...parseStl(ascii).vertices],expected);
  assert.deepEqual([...parseStl(binary).vertices],expected);
});

test('STL preview rejects invalid coordinates and excessive geometry', async () => {
  const { parseStl,maxStlBytes } = await import('../shared/stl-preview.mjs');
  const binary = new Uint8Array(134);
  const view = new DataView(binary.buffer);
  view.setUint32(80,1,true);
  view.setFloat32(96,Infinity,true);
  assert.throws(() => parseStl(binary),/coordinates/);
  assert.throws(() => parseStl(new Uint8Array(maxStlBytes+1)),/too large/);
  assert.throws(() => parseStl(new TextEncoder().encode('solid empty\nendsolid empty')),/triangles/);
});
