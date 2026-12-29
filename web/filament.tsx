import { useState } from 'react';
import { label, num, post, str, type WorkRecord } from './api';
import { count } from './fields';
import { Feedback, Form } from './ui';

const price = new Intl.NumberFormat('en-SG',{ style:'currency',currency:'SGD',maximumFractionDigits:8 });

export function FilamentStock({ spool,refresh }: { spool:WorkRecord; refresh:() => Promise<void> }) {
  const [weigh,setWeigh] = useState(false);
  const [message,setMessage] = useState('');
  if (!str(spool,'material') || spool.unit !== 'g') return null;
  const tare = spool.spoolTareGrams;
  const cost = spool.spoolCostPerGram;
  return <section className="cost-box">
    <strong>Spool balance</strong>
    <p>{num(spool,'quantity')} g remaining · {num(spool,'available')} g available
      {typeof cost === 'number' && ' · '+price.format(cost)+' per gram'}</p>
    <Feedback>{message}</Feedback>
    {typeof tare !== 'number' ? <p className="muted-text">Enter the empty spool weight in More details to reconcile a scale reading.</p> :
      weigh ? <Form fields={[count('grossGrams','Spool and filament weight (g)',0,{
        initial:undefined,required:true,min:tare,max:2_000_000,help:'MakerHub subtracts '+tare+' g for the empty spool.',
      })]} submit="Save scale reading" close={() => setWeigh(false)} save={async values => {
        const result = await post<WorkRecord>('inventory/'+spool.id+'/weigh',{ grossGrams:values.grossGrams,updatedAt:spool.updatedAt });
        await refresh();
        setWeigh(false);setMessage('Scale reading saved. '+num(result,'quantity')+' g remaining.');
      }} /> : <button type="button" className="button" onClick={() => { setMessage('');setWeigh(true); }}>Record scale reading</button>}
  </section>;
}

export function PrintFilament({ print,spool,refresh }: { print:WorkRecord; spool?:WorkRecord; refresh:() => Promise<void> }) {
  const [recording,setRecording] = useState(false);
  if (!spool) return null;
  const posted = print.filamentUsedGrams;
  const estimate = num(print,'grams') * num(print,'copies');
  return <section className="cost-box">
    <strong>Filament use</strong>
    <p>{label(spool)} · {num(spool,'available')} g available</p>
    {estimate > 0 && <p className="muted-text">{estimate.toLocaleString('en-SG',{ maximumFractionDigits:3 })} g planned for this job</p>}
    {typeof posted === 'number' ? <p role="status">{posted} g deducted from this spool.</p> :
      ['Completed','Failed'].includes(str(print,'status')) && (recording ?
        <Form fields={[count('grams','Measured filament used (g)',0,{
          initial:Number.isInteger(print.actualGrams) && num(print,'actualGrams') > 0 ? num(print,'actualGrams') : undefined,
          required:true,min:1,max:1_000_000,help:'Enter whole grams used across all copies and failed attempts for this job.',
        })]} submit="Deduct from spool" close={() => setRecording(false)} save={async values => {
          await post('prints/'+print.id+'/filament',{ grams:values.grams,updatedAt:print.updatedAt });
          await refresh();
          setRecording(false);
        }} /> : <button type="button" className="button" onClick={() => setRecording(true)}>Record filament use</button>)}
  </section>;
}
