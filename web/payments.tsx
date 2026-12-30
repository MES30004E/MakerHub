import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { cash, dateLabel, errorText, localToday, type Payment, type Payments } from './api';
import { decimal, input, notes, select } from './fields';
import { Meter } from './pictures';
import { Feedback, Form } from './ui';

type Kind = Payment['kind'];

function balanceText({ state,price,due,overpaid }: Payments) {
  if (state === 'closed') return 'Nothing owed';
  if (state === 'waiting') return 'Waiting for the new price to be accepted';
  if (state === 'none') return 'No price agreed';
  if (due) return cash(due) + ' to pay';
  if (overpaid) return 'Overpaid by ' + cash(overpaid);
  return price ? 'Paid in full' : 'Nothing to pay';
}

const plainMethod = (method: string) => method === 'PayNow' ? method : method.toLowerCase();
const describe = ({ kind,amount,method }: Payment) => [cash(amount),method === 'Other' ? '' : plainMethod(method),kind].filter(Boolean).join(' ');

/** What has been paid and what is left. Friends get the figures only; `act` adds the owner's controls. */
export function PaymentPanel({ payments,canRecord = false,act }: {
  payments: Payments; canRecord?: boolean; act?: (step: 'payment' | 'remove-payment',data: unknown) => Promise<void>;
}) {
  // The ID is made once per form, so pressing twice or retrying after a lost connection records one entry.
  const [form,setForm] = useState<{ kind: Kind; id: string }>();
  const [removing,setRemoving] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const { price,paid,refunded,entries,state } = payments;
  const held = Math.round((paid - refunded) * 100) / 100;
  if (!entries.length && !(state === 'agreed' && price) && !(canRecord && price !== 0)) return null;
  const start = (kind: Kind) => { setError('');setForm({ kind,id:crypto.randomUUID() }); };
  async function remove(id: string) {
    setBusy(true);setError('');
    try { await act?.('remove-payment',{ id });setRemoving(''); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <section className="panel inset payment-panel" aria-label="Payments">
    <div className="quote-head"><h3>Payments</h3><strong className={payments.due ? 'is-owed' : undefined}>{balanceText(payments)}</strong></div>
    {state === 'agreed' && price ? <Meter name="Paid" value={held} max={price} text={cash(held) + ' of ' + cash(price)} /> : null}
    {(entries.length > 0 || Boolean(price)) && <p className="muted-text">{cash(paid)}{price && !refunded && paid <= price ? ' of ' + cash(price) : ''} paid{refunded > 0 && ', ' + cash(refunded) + ' refunded'}</p>}
    <Feedback error={error} />
    {entries.length > 0 && <ul className="history-list">{entries.map(entry => <li key={entry.id} className={entry.removedAt ? 'is-removed' : undefined}>
      {removing === entry.id ? <div className="confirm-line"><p>Remove the {describe(entry)} from {dateLabel(entry.paidOn)}?</p>
        <button className="button" autoFocus disabled={busy} onClick={() => setRemoving('')}>Keep</button>
        <button className="button primary" disabled={busy} onClick={() => void remove(entry.id)}>Remove {entry.kind}</button></div>
        : <><span><strong>{entry.kind === 'refund' ? 'Refund, ' + plainMethod(entry.method) : entry.method}</strong>
          <small>{dateLabel(entry.paidOn)}{entry.removedAt && ', removed ' + dateLabel(entry.removedAt)}</small>{entry.note && <small>{entry.note}</small>}</span>
          <b>{cash(entry.amount)}</b>
          {act && !entry.removedAt && <button className="icon-button" aria-label={'Remove ' + cash(entry.amount) + ' ' + entry.kind} disabled={busy} onClick={() => { setError('');setRemoving(entry.id); }}><Trash2 size={16} /></button>}</>}
    </li>)}</ul>}
    {act && !form && (canRecord || held > 0) && <div className="inline-actions">
      {canRecord && <button className="button" onClick={() => start('payment')}>Record payment</button>}
      {held > 0 && <button className="button" onClick={() => start('refund')}>Record refund</button>}
    </div>}
    {act && form && <Form key={form.id} fields={[
      decimal('amount','Amount (SGD)',{ initial:(form.kind === 'refund' ? payments.overpaid : payments.due) || undefined,min:0.01,step:'0.01',required:true }),
      select('method','Method',['PayNow','Cash','Bank transfer','Other'],'PayNow'),
      input('paidOn',form.kind === 'refund' ? 'Date refunded' : 'Date paid',{ kind:'date',initial:localToday(),required:true }),
      { ...notes('note','Private note'),help:'Only you can see this.' },
    ]} close={() => setForm(undefined)} submit={'Record ' + form.kind} save={async values => {
      await act('payment',{ note:'',...values,...form });
      setForm(undefined);
    }}>{() => <p className="muted-text">This records money you have already {form.kind === 'refund' ? 'given back' : 'received'}. MakerHub does not move any.</p>}</Form>}
  </section>;
}
