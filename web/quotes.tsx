import { useState } from 'react';
import { cash, dateLabel, num, post, type Pricing, type PricedQuote, type Settings, type Values, type WorkRecord } from './api';
import { decimal, input, notes, select, type Field } from './fields';
import { SlicerImport } from './slicer-import';
import { Form } from './ui';

const accepted = (by: Pricing['acceptedBy'],viewer: 'owner' | 'friend') =>
  by === 'free' ? 'Nothing to pay' : by === 'friend' ? (viewer === 'owner' ? 'Accepted by requester' : 'You accepted this') : by === 'owner' ? (viewer === 'owner' ? 'Acceptance recorded by you' : 'Accepted') : 'Not accepted yet';

export function QuoteLines({ quote }: { quote: PricedQuote }) {
  return <dl className="quote-lines">
    {quote.lines.map(line => <div key={line.label}><dt>{line.label}</dt><dd>{cash(line.amount)}</dd></div>)}
    <div className="quote-total"><dt>Total</dt><dd>{cash(quote.total)}</dd></div>
  </dl>;
}

export function QuotePanel({ pricing, viewer, accept, busy }: {
  pricing: Pricing; viewer: 'owner' | 'friend'; accept?: () => void; busy?: boolean;
}) {
  const earlier = pricing.history?.slice(1) ?? [];
  return <section className="panel inset quote-panel" aria-label="Quote">
    <div className="quote-head"><h3>Quote</h3><small>{accepted(pricing.acceptedBy,viewer)}{pricing.acceptedAt ? ' · ' + dateLabel(pricing.acceptedAt) : ''}</small></div>
    <QuoteLines quote={pricing} />
    {pricing.note && <p>{pricing.note}</p>}
    {pricing.acceptanceNote && <p className="muted-text">Acceptance note: {pricing.acceptanceNote}</p>}
    {accept && <button className="button primary" disabled={busy} onClick={accept}>Accept quote</button>}
    {earlier.length > 0 && <details><summary>Earlier quotes ({earlier.length})</summary><ul className="history-list">{earlier.map(entry =>
      <li key={entry.version}><span><strong>{cash(entry.total)}</strong><small>{accepted(entry.acceptedBy,viewer)}</small></span><time>{dateLabel(entry.createdAt)}</time></li>)}</ul></details>}
  </section>;
}

export function QuoteOutcome({ pricing, print }: { pricing: Pricing; print: WorkRecord }) {
  return <section><h3>Cost and price</h3><dl className="record-facts">
    <div><dt>Estimated cost</dt><dd>{typeof pricing.estimatedCost === 'number' ? cash(pricing.estimatedCost) : 'Unknown'}</dd></div>
    <div><dt>Actual cost</dt><dd>{typeof print.actualCost === 'number' ? cash(num(print,'actualCost')) : 'Not recorded'}</dd></div>
    <div><dt>{pricing.acceptedBy ? 'Price charged' : 'Quoted price'}</dt><dd>{cash(pricing.total)}</dd></div>
  </dl></section>;
}

const is = (key: string,value: string) => (values: Values) => values[key] === value;
const priced = (values: Values) => values.base !== 'free';
const all = (...checks: ((values: Values) => boolean)[]) => (values: Values) => checks.every(check => check(values));
const cost = (key: string,label: string,extra: Partial<Field> = {}) => decimal(key,label,{ initial:undefined,...extra });
const cents = { initial:undefined,step:'0.01',required:true };
const quoteFields: Field[] = [
  select('base','Starting price',[{ value:'cost',label:'Production cost' },{ value:'fixed',label:'Fixed price' },{ value:'free',label:'Free' }],'cost',{ wide:true }),
  decimal('price','Price (SGD)',{ ...cents,visible:is('base','fixed') }),
  cost('grams','Filament per copy (g)'),cost('ratePerKg','Filament price (SGD/kg)'),
  cost('minutes','Printing time per copy (minutes)'),cost('watts','Average printer power (W)'),
  select('source','Measurement source',['Estimate','Slicer'],'Estimate'),
  cost('electricityRate','Electricity rate (SGD/kWh)'),cost('consumables','Consumables per job (SGD)'),
  cost('wastePercent','Waste allowance (%)',{ max:500 }),cost('handling','Handling per job (SGD)'),
  select('labourType','Labour or design',[{ value:'none',label:'None' },{ value:'hourly',label:'Hourly' },{ value:'flat',label:'Flat fee' }],'none',{ visible:priced }),
  decimal('labourHours','Hours',{ ...cents,visible:all(priced,is('labourType','hourly')) }),
  decimal('labourRate','Hourly rate (SGD)',{ ...cents,visible:all(priced,is('labourType','hourly')) }),
  decimal('labourFee','Labour fee (SGD)',{ ...cents,visible:all(priced,is('labourType','flat')) }),
  select('discountType','Discount',[{ value:'none',label:'None' },{ value:'amount',label:'Amount' },{ value:'percent',label:'Percentage' }],'none',{ visible:priced }),
  decimal('discount','Discount (SGD)',{ ...cents,visible:all(priced,is('discountType','amount')) }),
  decimal('discount','Discount (%)',{ ...cents,max:100,visible:all(priced,is('discountType','percent')) }),
  { ...notes('note','Note to requester'),wide:true },
];

export function QuoteEditor({ path, pricing, settings, grams, close, send }: {
  path: string; pricing: Pricing | null; settings?: Settings; grams?: number; close: () => void; send: (terms: unknown) => Promise<void>;
}) {
  const [values,setValues] = useState<Values>(() => pricing?.terms ?? {
    labourRate:settings?.labourRate ?? undefined,electricityRate:settings?.electricityRate ?? undefined,watts:settings?.printerWatts ?? undefined,grams,
  });
  const [preview,setPreview] = useState<{ terms: Values; quote: PricedQuote }>();
  const previousVersion = pricing?.version ?? 0;
  if (preview) return <section className="panel inset"><h3>Check the quote</h3>
    <QuoteLines quote={preview.quote} />
    <p className="muted-text">Your estimated production cost: {preview.quote.estimatedCost === null ? 'unknown' : cash(preview.quote.estimatedCost ?? 0)}.</p>
    <Form fields={[]} close={() => setPreview(undefined)} cancel="Edit" submit={preview.quote.total === 0 ? 'Approve for free' : 'Send quote'} save={() => send(preview.terms)}>
      {() => <p>{preview.quote.total === 0 ? 'There is nothing to pay, so this approves the request.' : 'The requester must accept this price before you can queue the print.'}</p>}
    </Form></section>;
  return <section className="panel inset"><h3>{pricing ? 'New quote' : 'Prepare a quote'}</h3>
    <p className="muted-text">Production cost needs the filament weight and price. Other blank costs count as zero.</p>
    {!pricing && grams !== undefined && <p className="muted-text">The filament weight comes from the request. Check it in your slicer.</p>}
    <Form fields={quoteFields} initial={values} close={close} submit="Check price"
      before={(_values,change,pending) => <SlicerImport disabled={pending} change={change} />} save={async entered => {
      const shown = new Set(quoteFields.filter(field => !field.visible || field.visible(entered)).map(field => field.key));
      const terms = Object.fromEntries(Object.entries(entered).filter(([key,value]) => shown.has(key) && value !== undefined && value !== null));
      const data = { ...terms,previousVersion };
      const quote = await post<PricedQuote>(path + '/quote-preview',data);
      setValues(entered);
      setPreview({ terms:data,quote });
    }} /></section>;
}

export const acceptanceFields = [input('note','How they accepted',{ required:true,wide:true,help:'For example, agreed on Telegram.' })];
