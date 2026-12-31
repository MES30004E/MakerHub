import { useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { linkDetails } from '../shared/model-link.mjs';
import { str, type Filament, type Values, type WorkRecord } from './api';
import { suggestDrawing } from './drawings';
import { input, materials, requestExtras, requestFields, type Field } from './fields';
import { modelFormats } from './files';
import { BuildPicture } from './pictures';
import { colourOf, FieldControl, FileInput, Form, Swatch } from './ui';

const fileLimit = 20 * 1024 * 1024;
const mostFilaments = 16;
type Row = Filament & { key: string };
const rowOf = (filament: Filament): Row => ({ ...filament,key:crypto.randomUUID() });
const blank = () => rowOf({ material:'PLA',colour:'',grams:null });
const weight = (grams: number) => Number(grams.toFixed(2)) + ' g';
const linkField = input('modelUrl','Model URL',{ kind:'url',wide:true });
const commonColours = ['Black','White','Grey','Red','Orange','Yellow','Green','Blue','Purple','Pink'];
// These are drawn in their own part of the form, so the grid at the end leaves them out.
const placed = (field: Field): Field => ({ ...field,visible:() => false });

/** A request's filaments. Requests sent before filaments could be listed have one. */
export const filamentsOf = (record: WorkRecord): Filament[] => record.filaments ?? [{ material:str(record,'material'),colour:str(record,'colour'),grams:null }];
export const filamentText = ({ material,colour,grams }: Filament) => [material,colour || 'any colour',grams !== null && weight(grams) + ' per copy'].filter(Boolean).join(', ');
/** The weight of one copy, or nothing when any filament's weight is unknown. */
export function weightPerCopy(filaments: Filament[]) {
  return filaments.every(({ grams }) => grams !== null) ? Number(filaments.reduce((sum,{ grams }) => sum + (grams ?? 0),0).toFixed(2)) : undefined;
}

export function FilamentList({ filaments }: { filaments: Filament[] }) {
  const total = weightPerCopy(filaments);
  return <><ul className="filament-list">{filaments.map((filament,index) => <li key={index} className="with-swatch"><Swatch colour={filament.colour} />{filamentText(filament)}</li>)}</ul>
    {filaments.length > 1 && total !== undefined && <small>{weight(total)} per copy in total</small>}</>;
}

function FilamentRows({ rows,change,disabled }: { rows: Row[]; change: (rows: Row[]) => void; disabled: boolean }) {
  const edit = (key: string,data: Partial<Filament>) => change(rows.map(row => row.key === key ? { ...row,...data } : row));
  return <div className="filament-rows">
    {rows.map((row,index) => <fieldset key={row.key} aria-label={'Filament ' + (index + 1)} disabled={disabled}>
      <label className="field">Material<select aria-label="Material" value={row.material} onChange={event => edit(row.key,{ material:event.target.value })}>{materials.map(name => <option key={name}>{name}</option>)}</select></label>
      <label className="field"><span className="with-swatch">Colour <Swatch colour={row.colour} /></span><input value={row.colour} maxLength={240} placeholder="Any" onChange={event => edit(row.key,{ colour:event.target.value })} /></label>
      <label className="field">Weight per copy (g)<input type="number" min="0.01" max="100000" step="any" placeholder="If known" value={row.grams ?? ''} onChange={event => edit(row.key,{ grams:event.target.value === '' ? null : event.target.valueAsNumber })} /></label>
      {rows.length > 1 && <button type="button" className="icon-button" aria-label={'Remove filament ' + (index + 1)} onClick={() => change(rows.filter(other => other !== row))}><X size={17} /></button>}
      <div className="colour-picks">{commonColours.map(name => <button type="button" key={name} aria-label={name} title={name} aria-pressed={row.colour.trim().toLowerCase() === name.toLowerCase()}
        style={{ backgroundColor:colourOf(name) }} onClick={() => edit(row.key,{ colour:name })} />)}</div>
    </fieldset>)}
    {rows.length < mostFilaments && <button type="button" className="text-action" disabled={disabled} onClick={() => change([...rows,blank()])}><Plus size={15} /> Add another filament</button>}
  </div>;
}

/** The request drawn as a print in its own filaments. It gains layers as the needed parts are filled in. */
function RequestPreview({ values,rows,file }: { values: Values; rows: Row[]; file: File | null }) {
  const name = str(values,'name').trim(),link = str(values,'modelUrl');
  const copies = typeof values.copies === 'number' ? values.copies : 0;
  const ready = [file || link,name,str(values,'guestName').trim()].filter(Boolean).length;
  const { site } = linkDetails(link);
  return <div className="request-rail"><aside className="request-preview" aria-label="Your request so far">
    <BuildPicture drawing={suggestDrawing(name,'3D printing')} done={ready + 1} total={4} colours={rows.map(({ colour }) => colourOf(colour))} />
    <div><strong>{name || 'Your print'}</strong>
      <ul>{rows.map(row => <li key={row.key} className="with-swatch"><Swatch colour={row.colour} />{filamentText({ ...row,grams:null })}</li>)}</ul>
      <small>{[copies > 0 && copies + (copies === 1 ? ' copy' : ' copies'),file?.name ?? (site ? 'From ' + site : '')].filter(Boolean).join(', ')}</small></div>
  </aside></div>;
}

/** What to print, shared by friends with an account and guests. `draftSaved` leaves only the file to choose again. */
export function RequestForm({ people = [],preview = false,submit,close,draftSaved = false,save }: {
  people?: Field[]; preview?: boolean; submit: string; close?: () => void; draftSaved?: boolean; save: (values: Values & { filaments?: Filament[] },file: File | null) => Promise<void>;
}) {
  const [file,setFile] = useState<File | null>(null);
  const [rows,setRows] = useState<Row[]>(() => [blank()]);
  const [found,setFound] = useState<Filament[]>([]);
  // Filaments someone typed are never replaced without asking.
  const [origin,setOrigin] = useState<'blank' | 'file' | 'typed'>('blank');
  const latest = useRef(0);
  const namedByLink = useRef('');
  function use(filaments: Filament[]) { setRows(filaments.map(rowOf));setOrigin('file');setFound([]); }
  async function choose(next: File | null) {
    const turn = ++latest.current;
    setFile(next);setFound([]);
    let filaments: Filament[] = [];
    if (next && /\.3mf$/i.test(next.name) && next.size <= fileLimit) {
      const { slicedFilaments } = await import('../shared/sliced-file.mjs');
      filaments = slicedFilaments(new Uint8Array(await next.arrayBuffer()));
    }
    if (turn !== latest.current) return;
    if (origin === 'typed') setFound(filaments);
    else if (filaments.length) use(filaments);
    else if (origin === 'file') { setRows([blank()]);setOrigin('blank'); }
  }
  return <Form fields={draftSaved ? [] : [...[...people,...requestFields].map(placed),...requestExtras]} more="Add a deadline, budget or notes" close={close} submit={submit} save={async values => {
    if (!draftSaved && !file && !str(values,'modelUrl')) throw new Error('Add a model URL or choose a model file.');
    if (file && file.size > fileLimit) throw new Error('Choose a model file smaller than 20 MiB.');
    await save({ ...values,filaments:rows.map(({ material,colour,grams }) => ({ material,colour,grams })) } as Values & { filaments: Filament[] },file);
  }} before={(values,change,pending) => {
    const { site,name } = linkDetails(str(values,'modelUrl'));
    const controls = (fields: Field[]) => <div className="form-grid">{fields.map(field => <FieldControl key={field.key} field={field} values={values} change={change} disabled={pending} />)}</div>;
    return <>
      {preview && <RequestPreview values={values} rows={rows} file={file} />}
      <section className="request-part" aria-label="Model">
        <h3>Model</h3>
        {draftSaved ? <p>Your draft is saved. Retry the upload or choose another model file.</p> : <FieldControl disabled={pending} values={values}
          field={{ ...linkField,help:site ? site + ' link' + (name ? '. The name below comes from it.' : '. Add a name below.') : 'From MakerWorld, Printables, Thingiverse or any other site.' }}
          change={(key,value) => {
            change(key,value);
            const suggested = linkDetails(String(value)).name;
            const current = str(values,'name');
            if (current && current !== namedByLink.current) return;
            namedByLink.current = suggested;
            change('name',suggested);
          }} />}
        <div className="request-attachment">
          <FileInput label="Attach a model (optional with a URL)" onChange={next => void choose(next)} accept={modelFormats} disabled={pending} />
          <small>STL, 3MF, OBJ or STEP. Up to 20 MiB. A sliced 3MF also fills in the filaments and weights.</small>
        </div>
        {!draftSaved && controls(requestFields)}
      </section>
      {!draftSaved && <section className="request-part" aria-label="Filaments">
        <h3>Filaments</h3>
        {origin === 'file' && <p role="status" className="muted-text">Filled in from the sliced file. Change anything that is different.</p>}
        {found.length > 0 && <p role="status" className="muted-text">The sliced file lists {found.map(filamentText).join('; ')}. <button type="button" className="text-action" onClick={() => use(found)}>Use these</button></p>}
        <FilamentRows rows={rows} disabled={pending} change={next => { setRows(next);setOrigin('typed'); }} />
      </section>}
      {!draftSaved && people.length > 0 && <section className="request-part" aria-label="About you"><h3>About you</h3>{controls(people)}</section>}
    </>;
  }} />;
}
