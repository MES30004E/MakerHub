import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowUpRight, Box, Check, ChevronDown, CircleAlert, FileUp, X } from 'lucide-react';
import { cash, errorText, num, str, type Costs, type Values } from './api';
import { type Field, startingValues } from './fields';
import { costPrint } from '../shared/print-cost.mjs';

export function Pill({ status }: { status: string }) {
  const tone = ['Completed','Done','Ready','Received','Approved','Collected','In stock','Running'].includes(status) ? 'green'
    : ['In progress','Ordered','Testing','Under review','Printing','Queued','Starting','Stopping'].includes(status) ? 'blue'
      : ['Urgent','Overdue','Failed','Rejected','Low stock','Problem'].includes(status) ? 'red'
        : ['Planning','To order','Submitted','Awaiting clarification','Quoted','Backlog','Researching'].includes(status) ? 'amber' : 'muted';
  return <span className={'pill ' + tone}><i />{status || '—'}</span>;
}

// Finishes say nothing about the colour, so "Silk dark blue" still finds dark blue.
const finishes = new Set(['basic','gloss','glossy','matt','matte','metallic','satin','silk']);
// Plain names get typical filament shades, which are softer than the pure web colours.
const filamentColours: Record<string,string> = {
  red:'#cf2e2e',blue:'#2563b8',darkblue:'#1f3a6e',navy:'#1c2d54',lightblue:'#7db4dc',green:'#2f8f4e',darkgreen:'#1f5236',yellow:'#f2c318',purple:'#7443a8',pink:'#ee87ad',
  black:'#1c1d1f',grey:'#8d9296',gray:'#8d9296',brown:'#6f4a30',orange:'#f2701d',graphite:'#4a4d50',charcoal:'#36393c',natural:'#e8e0cd',bronze:'#8c6239',copper:'#b87333',
};
const notColours = new Set(['currentcolor','inherit','initial','revert','transparent','unset']);

export function colourOf(name: string) {
  const text = name.trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(text)) return text;
  const key = text.split(/[\s-]+/).filter(word => !finishes.has(word)).join('');
  if (filamentColours[key]) return filamentColours[key];
  return /^[a-z]+$/.test(key) && !notColours.has(key) && CSS.supports('color',key) ? key : undefined;
}

/** Shows a recorded colour. Names it cannot match, such as "Rainbow", get no swatch rather than a guess. */
export function Swatch({ colour }: { colour: string }) {
  const value = colourOf(colour);
  return value ? <span className="swatch" style={{ backgroundColor:value }} title={colour} aria-hidden="true" /> : null;
}

export function Empty({ children, action, picture }: { children: ReactNode; action?: ReactNode; picture?: ReactNode }) {
  return <div className="empty">{picture || <Box size={21} />}<p>{children}</p>{action}</div>;
}

export function Feedback({ error, children }: { error?: string; children?: ReactNode }) {
  if (!error && !children) return null;
  return <div className={'feedback ' + (error ? 'is-error' : 'is-success')} role={error ? 'alert' : 'status'}>
    {error ? <CircleAlert size={18} /> : <Check size={18} />}{error || children}
  </div>;
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={titleId} className={wide ? 'modal wide' : 'modal'} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="modal-head"><h2 id={titleId}>{title}</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
    {children}
  </dialog>;
}

export function FieldControl({ field, values, change, disabled }: { field: Field; values: Values; change: (key: string, value: Values[string]) => void; disabled: boolean }) {
  const id = useId();
  const value = values[field.key];
  const props = { id, required: field.required, disabled, name: field.key, 'aria-describedby': field.help ? id + '-help' : undefined };
  if (field.kind === 'toggle') return <label className="check-field"><input {...props} type="checkbox" checked={Boolean(value)} onChange={event => change(field.key,event.target.checked)} />{field.label}</label>;
  return <div className={'field ' + (field.wide ? 'full' : '')}>
    <label htmlFor={id}>{field.label}{field.required && <span aria-hidden="true"> *</span>}</label>
    {field.kind === 'select'
      ? <select {...props} value={String(value ?? '')} onChange={event => change(field.key, field.nullable && !event.target.value ? null : event.target.value)}>
        {field.options?.map(option => typeof option === 'string'
          ? <option key={option} value={option}>{option || 'None'}</option>
          : <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      : field.kind === 'textarea'
        ? <textarea {...props} value={String(value ?? '')} maxLength={6000} rows={3} onChange={event => change(field.key,event.target.value)} />
        : <input {...props} value={String(value ?? '')} type={field.kind ?? 'text'} min={field.min} max={field.max} step={field.step}
          maxLength={field.kind === 'url' ? 2048 : 240} onChange={event => change(field.key, field.kind === 'number' ? event.target.value === '' ? (field.nullable ? null : undefined) : event.target.valueAsNumber : event.target.value)} />}
    {field.help && <small id={id + '-help'}>{field.help}</small>}
  </div>;
}

export function Form({ fields, initial, save, submit = 'Save', cancel = 'Cancel', more = 'More details', close, before, children, footer }: {
  fields: Field[]; initial?: Values; save: (values: Values) => Promise<void>; submit?: string; cancel?: string; more?: string; close?: () => void;
  before?: (values: Values, change: (key: string, value: Values[string]) => void, pending: boolean) => ReactNode; children?: (pending: boolean) => ReactNode; footer?: (values: Values, change: (key: string, value: Values[string]) => void, pending: boolean) => ReactNode;
}) {
  const [values, setValues] = useState(() => startingValues(fields,undefined,initial));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  // The button is below the message on a long form, so bring the message to the person.
  useEffect(() => { if (error) form.current?.querySelector('[role=alert]')?.scrollIntoView({ block:'center' }); },[error]);
  const advanced = fields.filter(field => field.advanced);
  function change(key: string, value: Values[string]) { setValues(old => ({ ...old, [key]: value })); }
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setError('');
    try { await save(values); } catch (error) { setError(errorText(error)); }
    finally { saving.current = false; setPending(false); }
  }
  const control = (field: Field) => <FieldControl key={field.key + field.label} field={field} values={values} change={change} disabled={pending} />;
  return <form ref={form} onSubmit={onSubmit} className="editor">
    <Feedback error={error} />
    {before?.(values,change,pending)}
    <div className="form-grid">{fields.filter(field => !field.advanced && (!field.visible || field.visible(values))).map(control)}</div>
    {advanced.length > 0 && <details className="form-more"><summary>{more} <ChevronDown size={15} /></summary><div className="form-grid">{advanced.map(control)}</div></details>}
    {children?.(pending)}
    {footer?.(values,change,pending)}
    <div className="form-actions">{close && <button type="button" className="button" onClick={close} disabled={pending}>{cancel}</button>}<button className="button primary" disabled={pending}>{pending ? 'Saving…' : submit}</button></div>
  </form>;
}

export function CostBreakdown({ values, measured }: { values: Values; measured?: Costs }) {
  const calculated = measured ?? costPrint({
    copies: num(values,'copies'), grams: num(values,'grams'), minutes: num(values,'minutes'),
    ratePerKg: num(values,'ratePerKg'), watts: num(values,'watts'), electricityRate: num(values,'electricityRate'),
    wastePercent: num(values,'wastePercent'), consumables: num(values,'consumables'), handling: num(values,'handling'),
    source: str(values,'source'),
  });
  return <section className="cost-box">
    <div><strong>Cost breakdown</strong><span className="muted-text">{calculated.source || 'Estimate'}</span></div>
    <dl>
      <dt>Filament</dt><dd>{cash(calculated.filament)}</dd><dt>Electricity</dt><dd>{cash(calculated.electricity)}</dd>
      <dt>Consumables</dt><dd>{cash(calculated.consumables)}</dd><dt>Waste allowance</dt><dd>{cash(calculated.waste)}</dd>
      <dt>Handling</dt><dd>{cash(calculated.handling)}</dd><dt className="total">Total per job</dt><dd className="total">{cash(calculated.total)}</dd>
    </dl>
    <small>Filament and time use your per-copy inputs. Waste applies to filament and consumables. Rates are in SGD.</small>
  </section>;
}

export function FileInput({ label, onChange, accept, disabled }: { label: string; onChange: (file: File | null) => void; accept?: string; disabled?: boolean }) {
  const [name,setName] = useState('');
  return <label className="file-input"><FileUp size={19} /><span className="row-copy"><strong>{label}</strong><small>{name || 'No file chosen'}</small></span>
    <input type="file" onChange={event => { const file = event.target.files?.[0] ?? null;setName(file?.name ?? '');onChange(file); }} accept={accept} disabled={disabled} /></label>;
}

/** Holds less common actions. It closes after a choice, a click elsewhere or Escape. */
export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const menu = ref.current;
      if (!menu?.open) return;
      if (event instanceof KeyboardEvent) { if (event.key === 'Escape') { menu.open = false;menu.querySelector('summary')?.focus(); } }
      else if (!menu.contains(event.target as Node)) menu.open = false;
    };
    document.addEventListener('pointerdown',close);
    document.addEventListener('keydown',close);
    return () => { document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close); };
  },[]);
  return <details className="action-menu" ref={ref}><summary className="button">{label}<ChevronDown size={15} /></summary>
    <div className="action-list" onClick={() => { if (ref.current) ref.current.open = false; }}>{children}</div></details>;
}

export function CopyLink({ label,value }: { label:string; value:string }) {
  const [result,setResult] = useState('');
  return <div className="copy-link">
    <label className="field">{label}<input readOnly value={value} onFocus={event => event.currentTarget.select()} /></label>
    <button type="button" className="button" onClick={() => {
      if (!navigator.clipboard) { setResult('Select and copy the link.');return; }
      navigator.clipboard.writeText(value).then(() => setResult('Copied.')).catch(() => setResult('Select and copy the link.'));
    }}>Copy link</button>
    <small role="status">{result}</small>
  </div>;
}

export function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  return <a className="text-action" href={url} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight size={14} /></a>;
}
