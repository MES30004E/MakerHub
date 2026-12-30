import { useState } from 'react';
import { cash, label, num, post, str, type WorkRecord, type Workspace } from './api';
import { count } from './fields';
import { Form } from './ui';

export function PurchaseSplit({ purchase,data,refresh }: { purchase:WorkRecord; data:Workspace; refresh:() => Promise<void> }) {
  const [editing,setEditing] = useState(false);
  const shares = purchase.shares ?? [];
  const item = data.inventory.find(row => row.id === purchase.itemId);
  const lines = data.bom.filter(row => row.itemId === purchase.itemId);
  const quantity = num(purchase,'quantity');
  const unit = str(item ?? {},'unit');
  const projectName = (id:unknown) => label(data.projects.find(row => row.id === id) ?? {}) || 'Project';
  const open = !['Received','Cancelled'].includes(str(purchase,'status'));
  if (!item || (!shares.length && !(open && lines.length > 1))) return null;

  // What this purchase already gives a line, so its need is not counted twice.
  const held = (id:string) => purchase.bomId === id ? quantity : shares.find(share => share.bomId === id)?.quantity ?? 0;
  const fields = lines.map(line => {
    const need = Math.max(0,num(line,'remaining') - num(line,'reserved') - num(line,'ordered') - num(line,'selected') + held(line.id));
    return count(line.id,projectName(line.projectId),held(line.id),{ max:quantity,help:need + ' ' + unit + ' still needed' });
  });
  // Projects compete for this stock, so it is stated once instead of being taken off each need.
  const free = num(item,'available');
  const money = (value:number|null) => value === null ? '—' : cash(value);
  const rows = [...shares.map(share => ({ key:share.bomId,name:projectName(share.projectId),...share })).sort((a,b) => a.name.localeCompare(b.name,'en-GB')),
    ...(purchase.spare ? [{ key:'spare',name:'General stock',...purchase.spare }] : [])];

  return <section className="panel inset purchase-split" aria-label="Project split">
    <div className="inline-actions"><h3>Project split</h3>
      {open && !editing && lines.length > 0 && <button className="button" onClick={() => setEditing(true)}>{shares.length ? 'Edit split' : 'Split between projects'}</button>}
    </div>
    {editing && open ? <>
      <p className="muted-text">Enter each project’s share of this order. Anything left over goes to general stock. This does not reserve stock.{free > 0 && ' ' + free + ' ' + unit + ' of unreserved stock can cover part of this.'}</p>
      <Form fields={fields} close={() => setEditing(false)} submit="Save split"
        save={async values => {
          await post('purchases/' + purchase.id + '/shares',{ updatedAt:purchase.updatedAt,
            shares:lines.filter(line => num(values,line.id) > 0).map(line => ({ bomId:line.id,quantity:num(values,line.id) })) });
          await refresh();
          setEditing(false);
        }}
        footer={values => {
          const total = lines.reduce((sum,line) => sum + num(values,line.id),0);
          return <p role="status">{total > quantity ? total - quantity + ' ' + unit + ' more than this order contains. Reduce a share.'
            : total + ' of ' + quantity + ' ' + unit + ' shared · ' + (quantity - total) + ' to general stock'}</p>;
        }} />
    </> : <>
      {!shares.length && <p className="muted-text">{purchase.bomId ? 'The whole order is for ' + projectName(purchase.projectId) + '.' : 'This order is for general stock.'} {lines.length} projects use this part.</p>}
      {rows.map(row => <article className="context-requirement" key={row.key} aria-label={row.name}>
        <h4>{row.name} · {row.quantity} {unit}</h4>
        <dl className="context-facts">
          <div><dt>Share of estimate</dt><dd>{money(row.estimatedSgd)}</dd></div>
          <div><dt>Share of actual cost</dt><dd>{money(row.actualSgd)}</dd></div>
        </dl>
      </article>)}
    </>}
  </section>;
}
