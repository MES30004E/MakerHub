import { z } from 'zod';
import { HttpError, uuid, validate } from './domain.mjs';
import { fromCents, hundredths, toCents } from './money.mjs';
import { agreedPrice } from './quotes.mjs';

const localToday = () => {
  const day = new Date();
  return [day.getFullYear(),String(day.getMonth() + 1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-');
};
const paymentInput = z.strictObject({
  id:uuid,kind:z.enum(['payment','refund']),
  amount:hundredths(1_000_000).refine(value => value >= 0.01,'Enter an amount of at least S$0.01.'),
  method:z.enum(['PayNow','Cash','Bank transfer','Other']),
  paidOn:z.iso.date().refine(value => value <= localToday(),'Choose today or an earlier date.'),
  note:z.string().trim().max(500).default(''),
});
const removeInput = z.strictObject({ id:uuid });
const closed = ['Cancelled','Rejected'];
const payable = ['Approved','Queued','Printing','Completed','Collected'];

const rowsFor = (db,requestId) => db.prepare('SELECT * FROM request_payments WHERE request_id=? ORDER BY paid_on,created_at,rowid').all(requestId);
const total = (rows,kind) => rows.filter(row => !row.removed_at && row.kind === kind).reduce((sum,row) => sum + BigInt(row.cents),0n);
const received = rows => total(rows,'payment') - total(rows,'refund');
const touch = (db,id,time) => db.prepare('UPDATE requests SET updated_at=? WHERE id=?').run(time,id);

/** The balance is worked out from the entries on every read. An unknown or unaccepted price is never shown as owed. */
export function paymentView(db,request,role) {
  const rows = rowsFor(db,request.id);
  const { state,cents } = agreedPrice(db,request);
  const ended = closed.includes(request.status);
  const balance = ended ? 0n : cents === null ? null : cents - received(rows);
  const shown = value => value === null ? null : fromCents(value > 0n ? value : 0n);
  return {
    state:ended ? 'closed' : state,price:cents === null ? null : fromCents(cents),
    paid:fromCents(total(rows,'payment')),refunded:fromCents(total(rows,'refund')),
    due:shown(balance),overpaid:shown(balance === null ? null : -balance),
    entries:rows.filter(row => role === 'owner' || !row.removed_at).map(row => ({
      id:row.id,kind:row.kind,amount:fromCents(row.cents),method:row.method,paidOn:row.paid_on,createdAt:row.created_at,
      ...(role === 'owner' && { note:row.note,removedAt:row.removed_at }),
    })),
  };
}

export function recordPayment(db,request,input,time) {
  const { id,kind,amount,method,paidOn,note } = validate(paymentInput,input);
  const cents = toCents(amount);
  const prior = db.prepare('SELECT * FROM request_payments WHERE id=?').get(id);
  if (prior) {
    const same = prior.request_id === request.id && prior.kind === kind && BigInt(prior.cents) === cents
      && prior.method === method && prior.paid_on === paidOn && prior.note === note;
    if (!same) throw new HttpError(409,'This entry is already recorded with different details. Open the request again before trying again.');
    return;
  }
  if (kind === 'refund') {
    if (cents > received(rowsFor(db,request.id))) throw new HttpError(409,'A refund cannot be more than you have received.');
  } else if (!payable.includes(request.status) && (closed.includes(request.status) || !db.prepare('SELECT 1 FROM prints WHERE request_id=?').get(request.id))) {
    throw new HttpError(409,'Record a payment once the request is approved.');
  }
  db.prepare('INSERT INTO request_payments (id,request_id,kind,cents,method,paid_on,note,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id,request.id,kind,cents,method,paidOn,note,time);
  touch(db,request.id,time);
}

export function removePayment(db,request,input,time) {
  const { id } = validate(removeInput,input);
  const rows = rowsFor(db,request.id);
  const row = rows.find(entry => entry.id === id);
  if (!row) throw new HttpError(404,'Payment not found.');
  if (row.removed_at) return;
  if (row.kind === 'payment' && received(rows) < BigInt(row.cents)) {
    throw new HttpError(409,'Remove the refund first. Otherwise more would be refunded than received.');
  }
  db.prepare('UPDATE request_payments SET removed_at=? WHERE id=?').run(time,id);
  touch(db,request.id,time);
}
