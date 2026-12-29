import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError, validate, uuid, webUrl } from './domain.mjs';
import { recordById, rowFor, saveRecord } from './workspace.mjs';

const integer = z.int().min(1).max(1_000_000);
const decimal = z.string().trim().regex(/^\d{1,7}(\.\d{1,6})?$/, 'Enter a decimal with up to six fractional digits.');
const supplier = z.strictObject({
  supplier:z.string().trim().min(1).max(160),
  variant:z.string().trim().min(1).max(160),
  supplierSku:z.string().trim().max(160).default(''),
  url:webUrl,
  currency:z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  packSize:integer,
  minimumPacks:integer,
  packPrice:decimal,
  tiers:z.array(z.strictObject({ minimumPacks:integer,packPrice:decimal })).max(20).default([]),
}).refine(data => new Set(data.tiers.map(tier => tier.minimumPacks)).size === data.tiers.length, 'Each price break must have a different threshold.');
const request = z.strictObject({
  quantity:integer,sgdRate:decimal.optional(),bomId:uuid.nullable().default(null),offerVersion:z.iso.datetime(),intentId:uuid.optional(),
});

const scale = 1_000_000n;
const scaled = (text) => {
  const [whole,fraction = ''] = text.split('.');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(6,'0'));
};
const roundedDivision = (value,denominator) => (value + denominator / 2n) / denominator;
const decimalString = value => {
  const whole = value / scale;
  const remainder = String(value % scale).padStart(6,'0').replace(/0+$/,'');
  return remainder ? whole + '.' + remainder : String(whole);
};

function projectOffer(row) {
  return { id:row.id,itemId:row.item_id,updatedAt:row.updated_at,...JSON.parse(row.data) };
}

function findOffer(db, id) {
  const row = db.prepare('SELECT * FROM supplier_offers WHERE id=?').get(id);
  if (!row) throw new HttpError(404,'Supplier offer not found.');
  return projectOffer(row);
}

export function offersFor(db,itemId) {
  rowFor(db,'inventory',itemId);
  return db.prepare("SELECT * FROM supplier_offers WHERE item_id=? ORDER BY json_extract(data,'$.supplier') COLLATE NOCASE,id").all(itemId).map(projectOffer);
}

export function saveOffer(db,itemId,id,input) {
  rowFor(db,'inventory',itemId);
  const terms = validate(supplier,input);
  terms.tiers.sort((a,b) => a.minimumPacks - b.minimumPacks);
  const previous = id ? findOffer(db,id) : null;
  if (previous && previous.itemId !== itemId) throw new HttpError(404,'Supplier offer not found for this part.');
  const updatedAt = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updatedAt) + 1 : 0)).toISOString();
  const offerId = id ?? randomUUID();
  db.prepare(`
    INSERT INTO supplier_offers VALUES (?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at
  `).run(offerId,itemId,JSON.stringify(terms),updatedAt);
  return findOffer(db,offerId);
}

export function quoteOffer(db,id,input) {
  const offer = findOffer(db,id);
  const { quantity,sgdRate,bomId,offerVersion } = validate(request,input);
  if (offer.updatedAt !== offerVersion) throw new HttpError(409,'The offer changed. Reload the offer and recalculate.');
  if (bomId && rowFor(db,'bom',bomId).item_id !== offer.itemId) throw new HttpError(400,'The BOM line uses a different stock part.');
  const packs = Math.max(offer.minimumPacks,Math.ceil(quantity / offer.packSize));
  const orderedUnits = packs * offer.packSize;
  if (orderedUnits > 1_000_000) throw new HttpError(400,'The rounded order exceeds the stock limit for one purchase.');
  const tier = offer.tiers.findLast(candidate => candidate.minimumPacks <= packs);
  const packPrice = tier?.packPrice ?? offer.packPrice;
  const original = BigInt(packs) * scaled(packPrice);
  const rate = offer.currency === 'SGD' ? scale : sgdRate === undefined ? null : scaled(sgdRate);
  if (rate === 0n) throw new HttpError(400,'The exchange rate must be greater than zero.');
  const converted = rate === null ? null : roundedDivision(original * rate,scale);
  if (original > 10_000_000n * scale || (converted !== null && converted > 10_000_000n * scale)) throw new HttpError(400,'The order total exceeds the purchase limit.');
  return {
    offerId:id,offerVersion,bomId,currency:offer.currency,packSize:offer.packSize,packs,orderedUnits,requestedUnits:quantity,
    packPrice,originalTotal:decimalString(original),tierAt:tier?.minimumPacks ?? null,
    sgdRate:rate === null ? null : decimalString(rate),
    estimatedSgd:converted === null ? null : decimalString(converted),
    unitSgd:rate === null ? null : decimalString(roundedDivision(original * rate,scale * BigInt(orderedUnits))),
  };
}

export function planOffer(db,id,input) {
  const proposed = validate(request,input);
  const fingerprint = JSON.stringify(proposed);
  if (proposed.intentId) {
    const existing = db.prepare('SELECT offer_id,data FROM supplier_order_quotes WHERE purchase_id=?').get(proposed.intentId);
    if (existing) {
      const { fingerprint: prior, ...quote } = JSON.parse(existing.data);
      if (existing.offer_id !== id || prior !== fingerprint) throw new HttpError(409,'This purchase confirmation has already been used.');
      return { purchase:recordById(db,'purchases',proposed.intentId),quote };
    }
  }
  const quote = quoteOffer(db,id,input);
  if (quote.estimatedSgd === null) throw new HttpError(400,'Enter an SGD exchange rate before adding this foreign-currency purchase.');
  const offer = findOffer(db,id);
  const item = JSON.parse(rowFor(db,'inventory',offer.itemId).data);
  const projectId = quote.bomId ? rowFor(db,'bom',quote.bomId).project_id : null;
  const purchase = saveRecord(db,'purchases',{
    name:item.name,projectId,bomId:quote.bomId,itemId:offer.itemId,quantity:quote.orderedUnits,currency:quote.currency,
    originalCost:Number(quote.originalTotal),estimatedSgd:Number(quote.estimatedSgd),status:'To order',
    supplier:offer.supplier,variant:offer.variant,url:offer.url,
  },proposed.intentId);
  db.prepare('INSERT INTO supplier_order_quotes VALUES (?,?,?)').run(purchase.id,id,JSON.stringify({ ...quote,fingerprint }));
  return { purchase,quote };
}
