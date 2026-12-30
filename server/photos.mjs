import { HttpError } from './domain.mjs';

const longest = 2000;
const startMarker = 0xd8,endMarker = 0xd9,scanMarker = 0xda;
const isFrame = marker => marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker);
const isMetadata = marker => (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
const broken = () => new HttpError(400,'Choose a complete JPEG photo.');

/** Copies a JPEG without its metadata, such as the place it was taken, or anything added after the picture. */
export function cleanJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== startMarker) throw broken();
  const kept = [bytes.subarray(0,2)];
  let at = 2,framed = false,scanned = false;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) throw broken();
    // Any number of 0xff bytes may pad a marker.
    if (bytes[at + 1] === 0xff) { at += 1;continue; }
    const marker = bytes[at + 1];
    if (marker === endMarker) {
      if (!framed || !scanned) throw broken();
      return Buffer.concat([...kept,bytes.subarray(at,at + 2)]);
    }
    if (at + 4 > bytes.length) throw broken();
    const length = bytes.readUInt16BE(at + 2);
    let next = at + 2 + length;
    if (length < 2 || next > bytes.length) throw broken();
    if (isFrame(marker)) {
      if (length < 8) throw broken();
      const height = bytes.readUInt16BE(at + 5),width = bytes.readUInt16BE(at + 7);
      if (!height || !width) throw broken();
      if (height > longest || width > longest) throw new HttpError(400,'Choose a photo of up to 2,000 pixels on each side.');
      framed = true;
    }
    if (marker === scanMarker) {
      if (!framed) throw broken();
      scanned = true;
      // In picture data, 0xff is followed by 0x00 or a restart marker. Anything else starts the next segment.
      while (next + 1 < bytes.length && !(bytes[next] === 0xff && bytes[next + 1] !== 0 && !(bytes[next + 1] >= 0xd0 && bytes[next + 1] <= 0xd7))) next += 1;
    }
    if (!isMetadata(marker)) kept.push(bytes.subarray(at,next));
    at = next;
  }
  throw broken();
}
