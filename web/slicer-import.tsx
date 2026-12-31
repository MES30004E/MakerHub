import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { slicedPlates } from '../shared/sliced-file.mjs';
import { fetchShared, SharedPicker } from './shared-files';
import { Feedback, FileInput } from './ui';

type SlicedPlate = ReturnType<typeof slicedPlates>[number];
const fileLimit = 64 * 1024 * 1024;
const display = new Intl.NumberFormat('en-GB',{ maximumFractionDigits:3 });

function total(plates: SlicedPlate[],key: 'grams' | 'seconds') {
  if (!plates.length || plates.some(plate => plate[key] === null)) return null;
  return plates.reduce((sum,plate) => sum + (plate[key] ?? 0),0);
}

function perCopy(value: number | null,divisor: number) {
  if (value === null || !(value/divisor <= 1_000_000)) return undefined;
  return Number((value/divisor).toPrecision(10));
}

const reading = (value: number | null | undefined,unit: string) => value === null || value === undefined ? 'Unknown' : display.format(value) + ' ' + unit;

export function SlicerImport({ disabled, change }: { disabled: boolean; change: (key: 'grams' | 'minutes' | 'source',value: number | 'Slicer') => void }) {
  const [plates,setPlates] = useState<SlicedPlate[]>([]);
  const [selection,setSelection] = useState('');
  const [copies,setCopies] = useState<number>();
  const [pending,setPending] = useState(false);
  const [error,setError] = useState('');
  const [applied,setApplied] = useState(false);
  const latest = useRef(0);

  async function choose(file: File | null) {
    const turn = ++latest.current;
    setPlates([]);setSelection('');setCopies(undefined);setError('');setApplied(false);setPending(false);
    if (!file) return;
    if (!/\.3mf$/i.test(file.name) || file.size > fileLimit) {
      setError('Choose a sliced 3MF file up to 64 MiB.');return;
    }
    setPending(true);
    try {
      const { slicedPlates } = await import('../shared/sliced-file.mjs');
      const found = slicedPlates(new Uint8Array(await file.arrayBuffer()));
      if (turn !== latest.current) return;
      if (!found.length) {
        setError('No slicer estimates found. Export a sliced 3MF from Bambu Studio and try again.');
        return;
      }
      setPlates(found);
      if (found.length === 1) setSelection('0');
    } catch {
      if (turn === latest.current) setError('MakerHub could not read that file. Choose the sliced 3MF again.');
    } finally {
      if (turn === latest.current) setPending(false);
    }
  }

  const plate = selection ? plates[Number(selection)] : undefined;
  const selected = selection === 'all' ? plates : plate ? [plate] : [];
  const grams = total(selected,'grams');
  const seconds = total(selected,'seconds');
  const validCopies = copies !== undefined && Number.isInteger(copies) && copies >= 1 && copies <= 1000;
  const estimate = validCopies ? { grams:perCopy(grams,copies),minutes:perCopy(seconds,60 * copies) } : {};
  const canApply = estimate.grams !== undefined || estimate.minutes !== undefined;
  function apply() {
    if (estimate.grams !== undefined) change('grams',estimate.grams);
    if (estimate.minutes !== undefined) change('minutes',estimate.minutes);
    change('source','Slicer');
    setApplied(true);
  }

  return <details className="form-more slicer-import">
    <summary>Import sliced 3MF <ChevronDown size={15} /></summary>
    <div className="slicer-import-body">
      <p className="muted-text">Choose a sliced export from Bambu Studio to fill in print time and filament weight.</p>
      <FileInput label="Choose sliced 3MF" accept=".3mf" onChange={file => void choose(file)} disabled={disabled} />
      <SharedPicker from="Bambu Studio" only={/\.3mf$/i} action="Use" disabled={disabled} pick={async name => choose(await fetchShared(name))} />
      {pending && <p role="status">Reading slicer estimates…</p>}
      <Feedback error={error} />
      {plates.length > 0 && <>
        {plates.length > 1 ? <label className="field">Sliced plates
          <select value={selection} disabled={disabled} onChange={event => { setSelection(event.target.value);setApplied(false); }}>
            <option value="">Choose a plate</option>
            {plates.map(({ index },position) => <option key={position} value={position}>Plate {index}</option>)}
            <option value="all">All {plates.length} sliced plates</option>
          </select>
        </label> : <p><strong>Plate {plates[0].index}</strong></p>}
        {selected.length > 0 && <>
          <p className="slicer-totals">Selection total <strong>{reading(grams,'g')}</strong> filament · <strong>{reading(seconds === null ? null : seconds/60,'min')}</strong> printing</p>
          <label className="field">Copies represented by this selection
            <input type="number" inputMode="numeric" step="any" value={copies ?? ''} disabled={disabled}
              onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
              onChange={event => { setCopies(Number.isNaN(event.target.valueAsNumber) ? undefined : event.target.valueAsNumber);setApplied(false); }} />
            <small>Count the copies of your job that these plates produce, from 1 to 1,000.</small>
          </label>
          {validCopies && <p className="slicer-totals">Per copy <strong>{reading(estimate.grams,'g')}</strong> filament · <strong>{reading(estimate.minutes,'min')}</strong> printing</p>}
          <button type="button" className="button" disabled={disabled || !canApply} onClick={apply}>Use slicer estimates</button>
          {applied && <Feedback>Slicer estimates copied into the form.</Feedback>}
        </>}
      </>}
    </div>
  </details>;
}
