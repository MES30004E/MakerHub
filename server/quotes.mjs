import { z } from 'zod';
import { HttpError, costPrint, validate } from './domain.mjs';
import { fromCents, hundredths, roundedDivision, toCents } from './money.mjs';

const amount = max => z.number().min(0).max(max).optional();
const costFields = {
  grams:amount(1_000_000),minutes:amount(1_000_000),ratePerKg:amount(100_000),watts:amount(5000),
  electricityRate:amount(100_000),consumables:amount(100_000),handling:amount(100_000),wastePercent:amount(500),
};
const termsSchema = z.strictObject({
  base:z.enum(['free','cost','fixed']),price:hundredths(1_000_000).optional(),...costFields,
  source:z.enum(['Estimate','Slicer']).optional(),
  labourType:z.enum(['none','hourly','flat']).default('none'),labourHours:hundredths(1000).optional(),
  labourRate:hundredths(10_000).optional(),labourFee:hundredths(1_000_000).optional(),
  discountType:z.enum(['none','amount','percent']).default('none'),discount:hundredths(1_000_000).optional(),
  note:z.string().trim().max(2000).default(''),
});
const quoteSchema = termsSchema.extend({ previousVersion:z.int().min(0) });
const version = z.int().min(1);
const friendAcceptance = z.strictObject({ version });
const ownerAcceptance = z.strictObject({ version,note:z.string().trim().min(1,'Record how they accepted.').max(500) });
const open = ['Submitted','Under review','Awaiting clarification','Quoted'];
const required = (value,message) => {
  if (value === undefined) throw new HttpError(400,message);
  return toCents(value);
};

function estimatedCost(terms,copies) {
  if (!terms.grams || terms.ratePerKg === undefined) return null;
  const inputs = Object.fromEntries(Object.keys(costFields).map(field => [field,terms[field] ?? 0]));
  return costPrint({ ...inputs,copies,source:terms.source ?? 'Estimate' }).total;
}

function labourCents(terms) {
  if (terms.labourType === 'flat') return required(terms.labourFee,'Enter the labour fee.');
  if (terms.labourType === 'none') return 0n;
  return roundedDivision(required(terms.labourHours,'Enter the labour hours.') * required(terms.labourRate,'Enter the hourly rate.'),100n);
}

function discountCents(terms,subtotal) {
  if (terms.discountType === 'none') return 0n;
  const value = required(terms.discount,'Enter the discount.');
  if (terms.discountType === 'percent') {
    if (value > 10_000n) throw new HttpError(400,'Enter a discount of up to 100%.');
    return roundedDivision(subtotal * value,10_000n);
  }
  return value > subtotal ? subtotal : value;
}

function priceTerms(terms,copies) {
  const cost = estimatedCost(terms,copies);
  if (terms.base === 'free') return { lines:[{ label:'Free',amount:0 }],total:0,estimatedCost:cost };
  if (terms.base === 'cost' && cost === null) throw new HttpError(400,'Enter the filament weight and price, or use a fixed price.');
  const base = terms.base === 'cost' ? toCents(cost) : required(terms.price,'Enter the price.');
  const labour = labourCents(terms);
  const discount = discountCents(terms,base + labour);
  return {
    lines:[
      { label:terms.base === 'cost' ? 'Materials and printing' : 'Price',amount:fromCents(base) },
      ...(labour ? [{ label:'Labour and design',amount:fromCents(labour) }] : []),
      ...(discount ? [{ label:'Discount',amount:fromCents(-discount) }] : []),
    ],
    total:fromCents(base + labour - discount),estimatedCost:cost,
  };
}

const quoteRows = (db,id) => db.prepare('SELECT * FROM request_quotes WHERE request_id=? ORDER BY version DESC').all(id)
  .map(row => ({ ...row,data:JSON.parse(row.data) }));

export const latestQuote = (db,id) => quoteRows(db,id)[0];

const agreed = ['Approved','Queued','Printing','Completed','Collected'];

/** What the requester has agreed to pay. A price they have not accepted yet is waiting, and no quote means no price. */
export function agreedPrice(db,request) {
  const quote = latestQuote(db,request.id);
  if (!quote) return { state:'none',cents:null };
  const settled = quote.accepted_at || agreed.includes(request.status) || db.prepare('SELECT 1 FROM prints WHERE request_id=?').get(request.id);
  return settled ? { state:'agreed',cents:toCents(quote.data.total) } : { state:'waiting',cents:null };
}

export function quoteView(db,id,role) {
  const rows = quoteRows(db,id);
  if (!rows.length) return null;
  const { data,...row } = rows[0];
  const shared = { version:row.version,lines:data.lines,total:data.total,note:data.terms.note,
    createdAt:row.created_at,acceptedAt:row.accepted_at,acceptedBy:row.accepted_by };
  if (role !== 'owner') return shared;
  return { ...shared,terms:data.terms,estimatedCost:data.estimatedCost,acceptanceNote:row.acceptance_note,
    history:rows.map(entry => ({ version:entry.version,total:entry.data.total,createdAt:entry.created_at,acceptedBy:entry.accepted_by })) };
}

function readQuote(db,request,input) {
  if (![...open,'Approved'].includes(request.status) || db.prepare('SELECT 1 FROM prints WHERE request_id=?').get(request.id)) {
    throw new HttpError(409,'The price is fixed once a request is queued or closed.');
  }
  const { previousVersion,...terms } = validate(quoteSchema,input);
  return { previousVersion,data:{ terms,...priceTerms(terms,JSON.parse(request.data).copies) } };
}

export const previewQuote = (db,request,input) => readQuote(db,request,input).data;

export function sendQuote(db,request,input,time) {
  const { previousVersion,data } = readQuote(db,request,input);
  const latest = latestQuote(db,request.id);
  const current = latest?.version ?? 0;
  if (current === previousVersion + 1 && JSON.stringify(latest.data) === JSON.stringify(data)) return;
  if (current !== previousVersion) throw new HttpError(409,'This quote has changed. Open the request again before sending.');
  const free = data.total === 0;
  db.prepare('INSERT INTO request_quotes (request_id,version,data,created_at,accepted_at,accepted_by) VALUES (?,?,?,?,?,?)')
    .run(request.id,current + 1,JSON.stringify(data),time,free ? time : null,free ? 'free' : null);
  db.prepare('UPDATE requests SET status=?,quote=?,updated_at=? WHERE id=?').run(free ? 'Approved' : 'Quoted',data.total,time,request.id);
}

export function acceptQuote(db,request,role,input,time) {
  const { version,note = '' } = validate(role === 'owner' ? ownerAcceptance : friendAcceptance,input);
  const latest = latestQuote(db,request.id);
  if (latest?.version !== version) throw new HttpError(409,'The price has changed. Check the latest quote before accepting.');
  if (latest.accepted_at) return;
  if (!(role === 'owner' ? open : ['Quoted']).includes(request.status)) throw new HttpError(409,'This quote can no longer be accepted.');
  db.prepare('UPDATE request_quotes SET accepted_at=?,accepted_by=?,acceptance_note=? WHERE request_id=? AND version=?').run(time,role,note,request.id,version);
  db.prepare("UPDATE requests SET status='Approved',updated_at=? WHERE id=?").run(time,request.id);
}

// Starts the print job from the figures the price was based on.
export function quotedPrint(db,id) {
  const terms = latestQuote(db,id)?.data.terms ?? {};
  return Object.fromEntries([...Object.keys(costFields),'source'].filter(field => terms[field] !== undefined).map(field => [field,terms[field]]));
}
