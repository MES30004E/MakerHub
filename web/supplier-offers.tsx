import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, counted, errorText, exactCash, num, patch, post, type WorkRecord, type Workspace, type Values } from './api';
import { count, input, notes } from './fields';
import { Empty, Feedback, Form } from './ui';

type Tier = { minimumPacks: number; packPrice: string };
type SupplierOffer = {
  id:string; itemId:string; updatedAt:string; supplier:string; variant:string; supplierSku:string; url:string;
  currency:string; packSize:number; minimumPacks:number; packPrice:string; tiers:Tier[];
};
type Quote = {
  orderedUnits:number; packs:number; packSize:number; currency:string; originalTotal:string;
  estimatedSgd:string|null; unitSgd:string|null; packPrice:string; tierAt:number|null;
};
type Compared = { offer:SupplierOffer; quote:Quote|null; error:string|null; lowest:boolean };
type QuoteInput = { quantity:number; sgdRate?:string; offerVersion:string; bomId:string|null; intentId:string };
const fields = [
  input('supplier','Supplier',{ required:true }),input('variant','Selected variant',{ required:true }),
  input('supplierSku','Supplier SKU'),input('url','Listing URL',{ kind:'url' }),
  input('currency','Currency code',{ initial:'SGD',required:true }),input('packPrice','Base price per pack',{ required:true }),
  count('packSize','Units per pack',1,{ min:1,required:true }),count('minimumPacks','Minimum packs',1,{ min:1,required:true }),
  { ...notes('tiers','Price breaks'),help:'Optional. Enter one threshold per line, e.g. 5:3.80 for 5 or more packs at 3.80 each.' },
];

function editorValues(offer?: SupplierOffer): Values | undefined {
  if (!offer) return undefined;
  const { tiers,...terms } = offer;
  return { ...terms,tiers:tiers.map(tier => tier.minimumPacks + ':' + tier.packPrice).join('\n') };
}

function parseTiers(value: Values[string]) {
  return String(value ?? '').split('\n').filter(line => line.trim()).map(line => {
    const match = /^(\d+)\s*:\s*(\d+(?:\.\d+)?)$/.exec(line.trim());
    if (!match) throw new Error('Enter each price break as packs:price, for example 5:3.80.');
    return { minimumPacks:Number(match[1]),packPrice:match[2] };
  });
}

function demandFor(workspace: Workspace,item:WorkRecord) {
  const lines = workspace.bom.filter(row => row.itemId === item.id);
  const outstanding = lines.reduce((sum,row) => sum + Math.max(0,num(row,'remaining') - num(row,'reserved')),0);
  const covered = workspace.purchases.filter(row => row.itemId === item.id && ['To order','Ordered','Shipped'].includes(String(row.status)))
    .reduce((sum,row) => sum + num(row,'quantity'),0);
  return { projects:new Set(lines.map(row => row.projectId)).size,shortage:Math.max(0,outstanding - num(item,'available') - covered) };
}

export function SupplierOffers({ item,workspace,bom,refresh,openPurchase }: {
  item:WorkRecord;workspace:Workspace;bom?:WorkRecord;refresh:() => Promise<void>;openPurchase:(row:WorkRecord) => void;
}) {
  const [offers,setOffers] = useState<SupplierOffer[]>();
  const [error,setError] = useState('');
  const [refreshOffers,setRefreshOffers] = useState(0);
  const [edit,setEdit] = useState<SupplierOffer|'new'>();
  const [active,setActive] = useState<{ offer:SupplierOffer; quantity?:number; sgdRate?:string }>();
  const [comparing,setComparing] = useState(false);
  const demand = demandFor(workspace,item);
  const suggested = bom ? num(bom,'shortage') - num(bom,'ordered') - num(bom,'selected') : demand.shortage;
  const path = 'inventory/' + item.id + '/offers';

  useEffect(() => {
    const controller = new AbortController();
    api<SupplierOffer[]>(path,{ signal:controller.signal }).then(rows => {
      if (!controller.signal.aborted) { setOffers(rows);setError(''); }
    }).catch(error => { if (!controller.signal.aborted) setError(errorText(error)); });
    return () => controller.abort();
  },[path,refreshOffers]);

  return <section className="panel inset supplier-offers">
    <div className="inline-actions"><h3>Supplier offers</h3>
      {offers && offers.length > 1 && <button className="button" onClick={() => { setActive(undefined);setEdit(undefined);setComparing(true); }}>Compare offers</button>}
      <button className="button" onClick={() => { setActive(undefined);setComparing(false);setEdit('new'); }}><Plus size={15} /> Add supplier offer</button>
    </div>
    <Feedback error={error} />
    {error && <button className="button" onClick={() => setRefreshOffers(value => value + 1)}>Reload supplier offers</button>}
    {!bom && demand.projects > 0 && <p>{demand.projects} {demand.projects === 1 ? 'project uses' : 'projects use'} this stock part · {demand.shortage} more {demand.shortage === 1 ? 'unit' : 'units'} after available stock and planned purchases.</p>}
    {offers?.length === 0 && <Empty>Save a supplier variant and pack price to compare order costs.</Empty>}
    {offers?.map(offer => <div className="context-requirement" key={offer.id}>
      <h4>{offer.supplier} · {offer.variant}</h4>
      <p>{exactCash(offer.packPrice,offer.currency)} {offer.packSize === 1 ? 'each' : 'per pack of ' + offer.packSize} · minimum order {counted(offer.minimumPacks,'pack')}</p>
      {offer.tiers.length > 0 && <p>Price breaks · {offer.tiers.map(tier => tier.minimumPacks + '+ packs at ' + exactCash(tier.packPrice,offer.currency)).join(' · ')}</p>}
      <div className="inline-actions">
        <button className="text-action" onClick={() => { setEdit(undefined);setComparing(false);setActive({ offer }); }}>Calculate purchase</button>
        <button className="text-action" onClick={() => { setActive(undefined);setComparing(false);setEdit(offer); }}>Edit offer</button>
        {offer.url && <a href={offer.url} target="_blank" rel="noreferrer">Open listing</a>}
      </div>
    </div>)}
    {edit && <Form key={edit === 'new' ? 'new' : edit.id} fields={fields} initial={editorValues(edit === 'new' ? undefined : edit)} close={() => setEdit(undefined)}
      submit="Save supplier offer" save={async values => {
        const { tiers,...terms } = values;
        const input = { ...terms,tiers:parseTiers(tiers) };
        if (edit === 'new') await post(path,input);
        else await patch('supplier-offers/' + edit.id,{ ...input,itemId:item.id });
        setEdit(undefined);
        setRefreshOffers(value => value + 1);
      }} />}
    {comparing && offers && <OfferComparison key={offers.map(offer => offer.id + offer.updatedAt).join()} itemId={item.id} offers={offers} suggested={Math.max(1,suggested)} bomId={bom?.id ?? null}
      close={() => setComparing(false)} choose={choice => { setComparing(false);setActive(choice); }} />}
    {active && <OfferCalculator key={active.offer.id} offer={active.offer} suggested={active.quantity ?? Math.max(1,suggested)} sgdRate={active.sgdRate} bomId={bom?.id ?? null}
      close={() => setActive(undefined)} saved={async row => { await refresh();openPurchase(row); }} />}
  </section>;
}

function OfferComparison({ itemId,offers,suggested,bomId,close,choose }: {
  itemId:string;offers:SupplierOffer[];suggested:number;bomId:string|null;close:() => void;
  choose:(choice:{ offer:SupplierOffer; quantity:number; sgdRate?:string }) => void;
}) {
  const [compared,setCompared] = useState<{ quantity:number; rates:Record<string,string>; rows:Compared[] }>();
  const currencies = [...new Set(offers.map(offer => offer.currency))].filter(currency => currency !== 'SGD').sort();
  const compareFields = [count('quantity','Units needed',suggested,{ min:1,required:true }),
    ...currencies.map(currency => input('rate' + currency,'SGD per ' + currency,{ help:'Leave blank to list these offers without an SGD total.' }))];
  return <section className="context-requirement" aria-label="Offer comparison">
    <h4>Compare offers</h4>
    {compared ? <div className="editor">
      <p className="muted-text">Estimated totals for {counted(compared.quantity,'unit')}, lowest first. Shipping and other charges are not included.</p>
      {compared.rows.map(({ offer,quote,error,lowest }) => <article className="context-requirement" key={offer.id} aria-label={offer.supplier + ' · ' + offer.variant}>
        <h4>{offer.supplier} · {offer.variant}{lowest && ' · Lowest estimate'}</h4>
        {quote ? <dl className="context-facts">
          <div><dt>Estimated total</dt><dd>{quote.estimatedSgd === null ? 'Exchange rate needed' : exactCash(quote.estimatedSgd)}</dd></div>
          <div><dt>Cost per unit</dt><dd>{quote.unitSgd === null ? '—' : exactCash(quote.unitSgd)}</dd></div>
          <div><dt>Order size</dt><dd>{counted(quote.packs,'pack')} · {counted(quote.orderedUnits,'unit')}</dd></div>
          <div><dt>Listing subtotal</dt><dd>{exactCash(quote.originalTotal,quote.currency)}</dd></div>
        </dl> : <p>{error}</p>}
        {quote && <div className="inline-actions"><button className="text-action" onClick={() => choose({ offer,quantity:compared.quantity,sgdRate:compared.rates[offer.currency] })}>Use this offer</button></div>}
      </article>)}
      <div className="inline-actions"><button className="button" onClick={() => setCompared(undefined)}>Change quantity or rates</button><button className="button" onClick={close}>Close comparison</button></div>
    </div> : <Form fields={compareFields} close={close} submit="Compare costs" save={async values => {
      const quantity = Number(values.quantity);
      const rates = Object.fromEntries(currencies.filter(currency => values['rate' + currency]).map(currency => [currency,String(values['rate' + currency])]));
      const rows = await post<Compared[]>('inventory/' + itemId + '/compare-offers',{ quantity,bomId,sgdRates:rates });
      setCompared({ quantity,rates,rows });
    }} />}
  </section>;
}

function OfferCalculator({ offer,suggested,sgdRate,bomId,close,saved }: {
  offer:SupplierOffer;suggested:number;sgdRate?:string;bomId:string|null;close:() => void;saved:(row:WorkRecord) => Promise<void>;
}) {
  const [calculated,setCalculated] = useState<{ input:QuoteInput; quote:Quote }>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const path = 'supplier-offers/' + offer.id;
  const quoteFields = [count('quantity','Units needed',suggested,{ min:1,required:true }),
    ...(offer.currency === 'SGD' ? [] : [input('sgdRate','SGD per ' + offer.currency,{ initial:sgdRate,help:'Enter the rate you want to use for this estimate.' })])];

  return <div className="context-requirement">
    <h4>Purchase estimate · {offer.variant}</h4>
    {calculated ? <div className="editor">
      <dl className="context-facts">
        <div><dt>Order size</dt><dd>{counted(calculated.quote.packs,'pack')} · {counted(calculated.quote.orderedUnits,'unit')}</dd></div>
        <div><dt>Price per pack</dt><dd>{exactCash(calculated.quote.packPrice,offer.currency)}</dd></div>
        <div><dt>Listing subtotal</dt><dd>{exactCash(calculated.quote.originalTotal,calculated.quote.currency)}</dd></div>
        <div><dt>Estimated total</dt><dd>{calculated.quote.estimatedSgd === null ? 'Exchange rate needed' : exactCash(calculated.quote.estimatedSgd)}</dd></div>
        <div><dt>Cost per unit</dt><dd>{calculated.quote.unitSgd === null ? '—' : exactCash(calculated.quote.unitSgd)}</dd></div>
      </dl>
      <p className="muted-text">Shipping and other charges can be recorded on the purchase.</p>
      <Feedback error={error} />
      <div className="inline-actions">
        <button className="button" disabled={busy} onClick={() => { setCalculated(undefined);setError(''); }}>Recalculate</button>
        <button className="button primary" disabled={busy || calculated.quote.estimatedSgd === null} onClick={async () => {
          setBusy(true);setError('');
          try { await saved((await post<{ purchase:WorkRecord }>(path + '/plan',calculated.input)).purchase); }
          catch (error) { setError(errorText(error));setBusy(false); }
        }}>{busy ? 'Adding…' : 'Add to shopping list'}</button>
      </div>
    </div> : <Form fields={quoteFields} close={close} submit="Calculate pack cost" save={async values => {
      const data: QuoteInput = { offerVersion:offer.updatedAt,quantity:Number(values.quantity),bomId,intentId:crypto.randomUUID() };
      if (values.sgdRate) data.sgdRate = String(values.sgdRate);
      const quote = await post<Quote>(path + '/quote',data);
      setCalculated({ input:data,quote });
    }} />}
  </div>;
}
