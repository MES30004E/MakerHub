import { randomUUID } from 'node:crypto';
import { chmodSync, closeSync, constants, fstatSync, linkSync, lstatSync, openSync, readSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { HttpError } from './domain.mjs';

const designs = new Set(['.stl','.3mf','.obj','.step','.stp','.fcstd']);
const shown = 200;
const validName = name => typeof name === 'string' && name.length > 0 && name.length <= 160 && !name.startsWith('.') && !/[/\\\p{C}]/u.test(name) && designs.has(extname(name).toLowerCase());
const missing = () => new HttpError(404,'That file is no longer in the shared folder.');

/**
 * The folder FreeCAD and Bambu Studio can open. Anything running in them can put anything there, so MakerHub only opens
 * ordinary files directly inside it, and never follows a link to somewhere else.
 */
export function sharedFiles(folder) {
  function open(name) {
    if (!validName(name)) throw missing();
    let handle;
    try { handle = openSync(join(folder,name),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
    catch { throw missing(); }
    const { size,mtime } = fstatSync(handle);
    if (fstatSync(handle).isFile()) return { handle,size,mtime };
    closeSync(handle);
    throw missing();
  }

  function read(name,limit) {
    const { handle,size } = open(name);
    try {
      if (size > limit) throw new HttpError(413,'That file is larger than ' + limit / 1024 / 1024 + ' MiB.');
      const bytes = Buffer.alloc(size);
      let done = 0;
      for (let count;done < size && (count = readSync(handle,bytes,done,size - done,done)) > 0;) done += count;
      if (done !== size) throw new HttpError(409,'That file is still being saved. Try again in a moment.');
      return bytes;
    } finally { closeSync(handle); }
  }

  function list() {
    let names;
    try { names = readdirSync(folder); }
    catch { throw new HttpError(503,'MakerHub cannot open the shared folder. Try again in a minute.'); }
    return names.filter(validName).flatMap(name => {
      try {
        const info = lstatSync(join(folder,name));
        return info.isFile() ? [{ name,size:info.size,modifiedAt:info.mtime.toISOString() }] : [];
      } catch { return []; }
    }).sort((a,b) => b.modifiedAt.localeCompare(a.modifiedAt) || a.name.localeCompare(b.name)).slice(0,shown);
  }

  function same(name,bytes) {
    try { return read(name,bytes.length).equals(bytes); }
    catch { return false; }
  }

  /** Adds a copy the applications can save over. A different file with that name is kept, and the copy gets a number. */
  function add(name,bytes) {
    if (!validName(name)) throw new HttpError(400,'FreeCAD and Bambu Studio cannot open this kind of file.');
    const extension = extname(name),stage = join(folder,'.makerhub-' + randomUUID());
    try {
      writeFileSync(stage,bytes,{ mode:0o600,flag:'wx',flush:true });
      chmodSync(stage,0o666);
      for (let number = 1;number <= 99;number++) {
        const choice = number === 1 ? name : name.slice(0,-extension.length).slice(0,150) + ' (' + number + ')' + extension;
        // Making a link fails if anything has the name already, even a link to somewhere else.
        try { linkSync(stage,join(folder,choice));return { name:choice }; }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
        if (same(choice,bytes)) return { name:choice };
      }
      throw new HttpError(409,'The shared folder already has many files with this name. Rename or remove some in FreeCAD.');
    } finally { rmSync(stage,{ force:true }); }
  }

  return { list,read,add };
}
