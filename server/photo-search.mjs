import { z } from 'zod';
import { HttpError, uuid, validate } from './domain.mjs';

const pictureLimit = 5 * 1024 * 1024;
const kept = 50;
const query = z.string().trim().min(1,'Enter what the photo should show.').max(100).transform(value => value.toLowerCase().replace(/\s+/g,' '));
const text = z.string().nullish().transform(value => (value ?? '').replace(/\p{C}+/gu,' ').trim().slice(0,160));
const photo = z.object({ id:uuid,title:text,creator:text,license:text,license_version:text,foreign_landing_url:text });
const webPage = value => /^https?:\/\//.test(value) && URL.canParse(value) ? value : '';
const licenceName = (code,version) => code === 'pdm' ? 'Public domain' : ((code === 'cc0' ? 'CC0' : 'CC ' + code.toUpperCase()) + ' ' + version).trim();
const pictureType = bytes => bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')) ? 'image/jpeg'
  : bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? 'image/png'
    : bytes.toString('latin1',0,4) === 'RIFF' && bytes.toString('latin1',8,12) === 'WEBP' ? 'image/webp' : '';

async function readUpTo(response,limit) {
  const parts = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > limit) throw new Error('The answer is too large.');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** Finds openly licensed photos on Openverse. Only this address is contacted, and only when the owner searches. */
export function photoSearch(origin = 'https://api.openverse.org') {
  const answers = new Map();
  async function get(path,limit) {
    try {
      const response = await fetch(origin + path,{ redirect:'error',signal:AbortSignal.timeout(10_000),headers:{ Accept:'application/json, image/*','User-Agent':'photo-search/1.0' } });
      if (response.ok) return await readUpTo(response,limit);
      await response.body?.cancel();
      if (response.status === 429) throw new HttpError(429,'The free photo search has reached its limit for today. Try again tomorrow, or copy a picture from Google Images and paste it.');
      throw new Error('Status ' + response.status);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(502,'The photo search did not answer. Try again later, or paste a picture instead.');
    }
  }
  return {
    async find(input) {
      const q = validate(query,input);
      if (answers.has(q)) return answers.get(q);
      const bytes = await get('/v1/images/?' + new URLSearchParams({ q,page_size:'18',mature:'false',license_type:'commercial,modification' }),2 * 1024 * 1024);
      let rows;
      try { rows = JSON.parse(bytes.toString()).results; }
      catch { rows = undefined; }
      if (!Array.isArray(rows)) throw new HttpError(502,'The photo search gave an answer MakerHub cannot read. Try again later.');
      const found = rows.map(row => photo.safeParse(row)).filter(row => row.success).map(({ data }) => ({
        id:data.id,title:data.title || 'Untitled photo',creator:data.creator,licence:licenceName(data.license,data.license_version),page:webPage(data.foreign_landing_url),
      }));
      if (answers.size >= kept) answers.delete(answers.keys().next().value);
      answers.set(q,found);
      return found;
    },
    async picture(id) {
      const bytes = await get('/v1/images/' + id + '/thumb/',pictureLimit);
      const type = pictureType(bytes);
      if (!type) throw new HttpError(502,'That photo could not be opened. Choose another one.');
      return { bytes,type };
    },
  };
}
