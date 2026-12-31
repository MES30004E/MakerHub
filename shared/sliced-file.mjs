import { unzipSync } from 'fflate';
import { Parser } from 'saxen';

const resultFile = 'Metadata/slice_info.config';
const resultLimit = 2 * 1024 * 1024;
const plain = ['PLA','PETG','ABS','ASA','TPU'];

function materialOf(type) {
  const name = type.trim().toUpperCase();
  const [base] = name.split(/[\s-]/);
  if (/-?(CF|GF)\b/.test(name) || /^(PA|PC|PET|PPS|PPA)/.test(name) && base !== 'PETG') return 'Engineering filament';
  return plain.includes(base) ? base : 'Other';
}

/** @param {string} value @param {number} max */
function measure(value,max) {
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return null;
  const number = Number(value);
  return number >= 0 && number <= max ? number : null;
}

/** @typedef {{ index: number, seconds: number | null, grams: number | null }} SlicePlate */

/**
 * @param {Uint8Array} bytes
 * @returns {{ plates: SlicePlate[], filaments: { material: string; colour: string; grams: number }[] }}
 */
function sliceInfo(bytes) {
  /** @type {SlicePlate[]} */
  const plates = [];
  /** @type {{ index: number, seconds: number | null, grams: number | null, knownFilaments: boolean, sum: number, depth: number } | null} */
  let plate = null;
  /** @type {Map<string,{material:string,colour:string,grams:number}>} */
  const used = new Map();
  const empty = { plates:[],filaments:[] };
  let depth = 0;
  let plateCount = 0;
  try {
    const entry = unzipSync(bytes,{ filter:({ name,size,originalSize }) => name === resultFile && Math.max(size,originalSize) <= resultLimit })[resultFile];
    if (!entry) return empty;
    const parser = new Parser();
    parser.on('error',error => { throw error; });
    parser.on('openTag',(tag,attributes,decode) => {
      depth += 1;
      if (tag === 'plate' && !plate) {
        plate = { index:++plateCount,seconds:null,grams:null,knownFilaments:true,sum:0,depth };
      }
      if (plate && depth === plate.depth + 1 && tag === 'metadata') {
        const { key = '',value = '' } = attributes();
        if (key === 'index' && /^[1-9]\d{0,3}$/.test(value)) plate.index = Number(value);
        if (key === 'prediction') plate.seconds = measure(value,60_000_000) || null;
        if (key === 'weight') plate.grams = measure(value,1_000_000) || null;
      }
      if (tag !== 'filament') return;
      const { id = '',type = '',color = '',used_g = '' } = attributes();
      const grams = measure(used_g,100_000);
      if (plate && depth === plate.depth + 1) {
        if (grams === null) plate.knownFilaments = false;
        else plate.sum += grams;
      }
      if (!grams) return;
      const hex = /^#[0-9a-f]{6}/i.exec(decode(color));
      const key = [id,type,color].join(' ');
      const previous = used.get(key);
      used.set(key,{ material:materialOf(decode(type)),colour:hex ? hex[0].toLowerCase() : '',grams:(previous?.grams ?? 0) + grams });
    });
    parser.on('closeTag',tag => {
      if (plate && depth === plate.depth && tag === 'plate') {
        const { index,seconds,knownFilaments,sum } = plate;
        const grams = plate.grams ?? (knownFilaments && sum > 0 && sum <= 1_000_000 ? sum : null);
        if (seconds !== null || grams !== null) plates.push({ index,seconds,grams });
        plate = null;
      }
      depth -= 1;
    });
    parser.parse(new TextDecoder().decode(entry));
  } catch { return empty; }
  const filaments = [...used.values()].slice(0,16).map(row => ({ ...row,grams:Math.max(0.01,Math.round(row.grams * 100) / 100) }));
  return { plates:plates.length <= 128 ? plates : [],filaments };
}

/** Per-plate slicer estimates, separate from the filaments displayed on the guest request form. @param {Uint8Array} bytes */
export const slicedPlates = bytes => sliceInfo(bytes).plates;

/** Filaments and weights across a sliced 3MF, for the guest request form. @param {Uint8Array} bytes */
export const slicedFilaments = bytes => sliceInfo(bytes).filaments;
