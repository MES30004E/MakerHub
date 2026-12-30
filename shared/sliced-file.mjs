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

/**
 * The filaments and total weights that Bambu Studio or OrcaSlicer saved in a sliced 3MF. Anything else gives an empty list.
 * @param {Uint8Array} bytes
 * @returns {{ material: string; colour: string; grams: number }[]}
 */
export function slicedFilaments(bytes) {
  const used = new Map();
  try {
    const entry = unzipSync(bytes,{ filter:({ name,size,originalSize }) => name === resultFile && Math.max(size,originalSize) <= resultLimit })[resultFile];
    if (!entry) return [];
    const parser = new Parser();
    parser.on('error',error => { throw error; });
    parser.on('openTag',(tag,attributes,decode) => {
      if (tag !== 'filament') return;
      const { id = '',type = '',color = '',used_g = '' } = attributes();
      const grams = Number(used_g);
      if (!(grams > 0) || grams > 100_000) return;
      const hex = /^#[0-9a-f]{6}/i.exec(decode(color));
      const key = [id,type,color].join(' ');
      const previous = used.get(key);
      used.set(key,{ material:materialOf(decode(type)),colour:hex ? hex[0].toLowerCase() : '',grams:(previous?.grams ?? 0) + grams });
    });
    parser.parse(new TextDecoder().decode(entry));
  } catch { return []; }
  return [...used.values()].slice(0,16).map(row => ({ ...row,grams:Math.max(0.01,Math.round(row.grams * 100) / 100) }));
}
