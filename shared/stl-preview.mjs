export const maxStlBytes = 4 * 1024 * 1024;
const maxTriangles = 50_000;

function binaryCoordinates(bytes,count) {
  if (count > maxTriangles) throw new Error('This STL has too many triangles to preview.');
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const coordinates = new Float32Array(count*9);
  for (let face=0; face<count; face++) {
    const start = 96+face*50;
    for (let component=0; component<9; component++) coordinates[face*9+component] = view.getFloat32(start+component*4,true);
  }
  return coordinates;
}

function asciiCoordinates(bytes) {
  const text = new TextDecoder().decode(bytes).trim();
  if (!/^solid(?:\s|$)/i.test(text) || !/^endsolid(?:\s|$)/im.test(text)) throw new Error('This file is not a supported STL.');
  const coordinates = [];
  let vertices = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^vertex\s/i.test(line)) {
      const parts = line.split(/\s+/).slice(1);
      if (parts.length !== 3 || vertices.length >= 9) throw new Error('An STL triangle has invalid coordinates.');
      vertices.push(...parts.map(Number));
    }
    if (/^endfacet$/i.test(line)) {
      if (vertices.length !== 9) throw new Error('An STL triangle has invalid coordinates.');
      if (coordinates.length >= maxTriangles*9) throw new Error('This STL has too many triangles to preview.');
      coordinates.push(...vertices);
      vertices = [];
    }
  }
  if (vertices.length) throw new Error('An STL triangle is incomplete.');
  return coordinates;
}

export function parseStl(bytes) {
  if (bytes.byteLength > maxStlBytes) throw new Error('This STL is too large to preview.');
  const binaryCount = bytes.byteLength >= 84 ? new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(80,true) : 0;
  const raw = bytes.byteLength === 84+binaryCount*50 ? binaryCoordinates(bytes,binaryCount) : asciiCoordinates(bytes);
  if (!raw.length) throw new Error('This STL has no triangles.');
  const low = [Infinity,Infinity,Infinity];
  const high = [-Infinity,-Infinity,-Infinity];
  for (let index=0;index<raw.length;index++) {
    const value = raw[index];
    if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error('This STL contains invalid coordinates.');
    const axis = index%3;
    low[axis] = Math.min(low[axis],value);
    high[axis] = Math.max(high[axis],value);
  }
  const centre = low.map((min,axis) => min+(high[axis]-min)/2);
  const extent = Math.max(...low.map((min,axis) => high[axis]-min));
  if (!extent) throw new Error('This STL has no measurable extent.');
  return {
    vertices:Float32Array.from(raw,(value,index) => (value-centre[index%3])/extent),
    triangles:raw.length/9,
  };
}
