import { randomUUID } from 'node:crypto';
import { atomic } from './db.mjs';
import { modelById } from './models.mjs';
import { acceptQuote, latestQuote, previewQuote, quotedPrint, quoteView, sendQuote } from './quotes.mjs';
import { HttpError, schemas, validate, costPrint, reviewSchema, convertSchema, textMessage, uuid, weighInput, printFilamentInput, purchaseSharesInput } from './domain.mjs';
import { divideCost } from './money.mjs';
import { paymentView, recordPayment, removePayment } from './payments.mjs';

export const collections = ['projects', 'tasks', 'inventory', 'bom', 'purchases', 'prints'];
const now = () => new Date().toISOString();
const nextVersion = (previous) => new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
const json = JSON.stringify;
const writable = (kind) => {
  if (!collections.includes(kind)) throw new HttpError(404, 'Collection not found.');
  return kind;
};

export function rowFor(db, kind, id) {
  const table = writable(kind);
  const row = db.prepare('SELECT * FROM ' + table + ' WHERE id=?').get(id);
  if (!row) throw new HttpError(404, 'Record not found.');
  return row;
}

const columns = {
  projects: {}, inventory: {}, tasks: { projectId: 'project_id' },
  bom: { projectId: 'project_id', itemId: 'item_id', required: 'required' },
  purchases: { projectId: 'project_id', itemId: 'item_id', bomId: 'bom_id' },
  prints: { projectId: 'project_id',modelId:'model_id' },
};

function reservedStock(db, id) {
  return db.prepare('SELECT coalesce(sum(reserved),0) AS reserved FROM bom WHERE item_id=?').get(id).reserved;
}

function issuedStock(db, id) {
  return db.prepare("SELECT coalesce(sum(CASE WHEN kind='consume' THEN quantity WHEN kind='return' THEN -quantity ELSE 0 END),0) AS issued FROM stock WHERE bom_id=?")
    .get(id).issued;
}

function isSpool(part) {
  return Boolean(part.material) && part.unit === 'g';
}

function recordedFilament(db,id) {
  return db.prepare('SELECT quantity,item_id FROM stock WHERE print_id=?').get(id);
}

function sharesFor(db,id) {
  return db.prepare('SELECT s.bom_id AS bomId,b.project_id AS projectId,s.quantity FROM purchase_shares s JOIN bom b ON b.id=s.bom_id WHERE s.purchase_id=? ORDER BY s.bom_id').all(id);
}

// Costs follow quantity. Units no project claimed are reported as spare, and an
// estimate that was never entered stays unknown.
function dividePurchase(db,id,{ quantity,estimatedSgd,actualSgd }) {
  const shares = sharesFor(db,id);
  if (!shares.length) return { shares:[],spare:null };
  const spare = quantity - shares.reduce((sum,share) => sum + share.quantity,0);
  const quantities = [...shares.map(share => share.quantity),spare];
  const estimates = estimatedSgd ? divideCost(estimatedSgd,quantities) : null;
  const actuals = actualSgd === undefined ? null : divideCost(actualSgd,quantities);
  const priced = quantities.map((quantity,index) => ({ quantity,estimatedSgd:estimates?.[index] ?? null,actualSgd:actuals?.[index] ?? null }));
  return { shares:shares.map((share,index) => ({ ...share,...priced[index] })),spare:spare ? priced.at(-1) : null };
}

function projectRecord(db, kind, row) {
  const record = { ...JSON.parse(row.data), id: row.id, updatedAt: row.updated_at };
  if (kind === 'projects') return { ...record,subassemblyQuantity:record.subassemblyQuantity ?? 1,onshape:record.onshape ?? [] };
  if (kind === 'inventory') {
    const reserved = reservedStock(db, row.id);
    const spoolCostPerGram = record.spoolNominalGrams && typeof record.spoolPurchaseSgd === 'number' ?
      record.spoolPurchaseSgd / record.spoolNominalGrams : null;
    return { ...record, quantity: row.quantity, reserved, available: row.quantity - reserved,spoolCostPerGram };
  }
  if (kind === 'bom') {
    const stock = rowFor(db, 'inventory', row.item_id);
    const elsewhere = reservedStock(db, row.item_id) - row.reserved;
    const issued = issuedStock(db, row.id);
    const remaining = Math.max(0, row.required - issued);
    const purchases = db.prepare(`SELECT id,data,received_at,0 AS split FROM purchases WHERE bom_id=?
      UNION ALL SELECT p.id,p.data,p.received_at,1 FROM purchase_shares s JOIN purchases p ON p.id=s.purchase_id WHERE s.bom_id=?`).all(row.id,row.id);
    const totals = { selected: 0, ordered: 0, received: 0, actual: null };
    for (const purchase of purchases) {
      const data = JSON.parse(purchase.data);
      if (data.status === 'Cancelled') continue;
      const { quantity,actualSgd } = purchase.split ? dividePurchase(db,purchase.id,data).shares.find(share => share.bomId === row.id) : data;
      if (purchase.received_at) {
        totals.received += quantity;
        if (typeof actualSgd === 'number') totals.actual = Math.round(((totals.actual ?? 0) + actualSgd) * 100) / 100;
      } else if (['Ordered','Shipped'].includes(data.status)) totals.ordered += quantity;
      else totals.selected += quantity;
    }
    return { ...record, reserved: row.reserved, owned: stock.quantity, elsewhere, issued, remaining,
      shortage: Math.max(0, remaining - (stock.quantity - elsewhere)),
      estimated: Math.round(record.required * JSON.parse(stock.data).unitCost * 100) / 100, ...totals };
  }
  if (kind === 'purchases') {
    const quote = db.prepare('SELECT data FROM supplier_order_quotes WHERE purchase_id=?').get(row.id);
    const review = db.prepare('SELECT id FROM purchase_reviews WHERE purchase_id=?').get(row.id);
    const terms = quote ? JSON.parse(quote.data) : null;
    return { ...record, ...dividePurchase(db,row.id,record), purchaseReviewId:review?.id ?? null, receivedAt:row.received_at, status:row.received_at ? 'Received' : record.status,
      ...(terms && { supplierOfferId:terms.offerId, packSize:terms.packSize,packs:terms.packs,quotedUnitSgd:terms.unitSgd }) };
  }
  if (kind === 'prints') return { ...record, requestId: row.request_id, costs: costPrint(record),
    filamentUsedGrams:recordedFilament(db,row.id)?.quantity ?? null };
  return record;
}

export function recordById(db, kind, id) {
  return projectRecord(db,kind,rowFor(db,kind,id));
}

export function listRecords(db, kind) {
  const rows = db.prepare('SELECT * FROM ' + writable(kind) + ' ORDER BY updated_at DESC,id').all();
  return rows.map(row => projectRecord(db, kind, row));
}

function planQuantity(value) {
  if (!Number.isSafeInteger(value)) throw new HttpError(409,'Reduce subassembly quantities to calculate this material plan.');
  return value;
}

export function materialPlan(db, id) {
  const root = recordById(db,'projects',id);
  const childrenByParent = new Map();
  const linked = db.prepare("SELECT id,data FROM projects WHERE json_extract(data,'$.subassemblyOf') IS NOT NULL ORDER BY id").all();
  for (const { id,data } of linked) {
    const { name,subassemblyOf,subassemblyQuantity = 1 } = JSON.parse(data);
    const children = childrenByParent.get(subassemblyOf) ?? [];
    children.push({ id,name,subassemblyQuantity });
    childrenByParent.set(subassemblyOf,children);
  }
  const projects = [{ id,name:root.name,copies:1 }];
  const projectCopies = new Map([[id,1]]);
  for (const parent of projects) {
    for (const child of childrenByParent.get(parent.id) ?? []) {
      if (projectCopies.has(child.id)) throw new HttpError(409,'Remove the circular subassembly link to calculate this material plan.');
      const copies = planQuantity(parent.copies * child.subassemblyQuantity);
      projectCopies.set(child.id,copies);
      projects.push({ id:child.id,name:child.name,copies });
    }
  }

  const projectIds = JSON.stringify([...projectCopies.keys()]);
  const lines = db.prepare('SELECT id,project_id,item_id,required,reserved FROM bom WHERE project_id IN (SELECT value FROM json_each(?))').all(projectIds);
  const parts = new Map();
  for (const line of lines) {
    let part = parts.get(line.item_id);
    if (!part) {
      const { id,name,unit,available } = recordById(db,'inventory',line.item_id);
      part = { id,name,unit,available,required:0,issued:0,reserved:0 };
      parts.set(id,part);
    }
    part.required = planQuantity(part.required + line.required * projectCopies.get(line.project_id));
    part.issued += issuedStock(db,line.id);
    part.reserved += line.reserved;
  }

  const unselected = new Map();
  const requirements = db.prepare(`
    SELECT r.project_id,r.quantity,s.id,s.name FROM project_requirements r JOIN component_specs s ON s.id=r.spec_id
    WHERE r.bom_id IS NULL AND r.project_id IN (SELECT value FROM json_each(?))
  `).all(projectIds);
  for (const requirement of requirements) {
    const { id,name } = requirement;
    const required = planQuantity((unselected.get(id)?.required ?? 0) + requirement.quantity * projectCopies.get(requirement.project_id));
    unselected.set(id,{ id,name,required });
  }
  const byName = (a,b) => a.name.localeCompare(b.name,'en-GB') || a.id.localeCompare(b.id);
  return {
    projects,
    parts:[...parts.values()].sort(byName).map(part => ({
      ...part,shortage:Math.max(0,part.required - part.issued - part.reserved - part.available),
    })),
    unselected:[...unselected.values()].sort(byName),
  };
}

export function checkPicture(db, target, id, fileId) {
  const file = db.prepare('SELECT name FROM files WHERE id=? AND target=? AND target_id=? AND deleted_at IS NULL').get(fileId,target,id);
  if (!file || !/\.(png|jpe?g|webp)$/i.test(file.name)) throw new HttpError(400, 'Choose an image attached to this record.');
}

function checkLinks(db, kind, id, data, prior) {
  if (data.projectId) rowFor(db, 'projects', data.projectId);
  if (data.modelId) modelById(db,data.modelId);
  if (data.coverFileId && data.coverFileId !== JSON.parse(prior?.data ?? '{}').coverFileId) checkPicture(db,kind,id,data.coverFileId);
  if (data.relatedId) {
    if (data.relatedId === id) throw new HttpError(400, 'Select a different related project.');
    rowFor(db, 'projects', data.relatedId);
  }
  let assembly = data.subassemblyOf;
  const visited = new Set([id]);
  while (assembly) {
    if (visited.has(assembly)) throw new HttpError(409,'A project cannot be its own subassembly.');
    visited.add(assembly);
    assembly = JSON.parse(rowFor(db,'projects',assembly).data).subassemblyOf;
  }
  if (kind === 'bom' && prior) {
    const specification = db.prepare('SELECT quantity FROM project_requirements WHERE bom_id=?').get(id);
    if (specification && specification.quantity !== data.required) {
      throw new HttpError(409,'Unlink the component requirement before changing the BOM quantity.');
    }
  }
  if (data.parentId) {
    const parent = rowFor(db, 'tasks', data.parentId);
    if (parent.project_id !== data.projectId || parent.id === id || JSON.parse(parent.data).parentId) {
      throw new HttpError(400, 'Select a top-level task in the same project.');
    }
    if (prior && db.prepare("SELECT 1 FROM tasks WHERE json_extract(data,'$.parentId')=?").get(id)) {
      throw new HttpError(409, 'This task already has subtasks.');
    }
  }
  if (prior && kind === 'tasks' && prior.project_id !== data.projectId &&
      db.prepare("SELECT 1 FROM tasks WHERE json_extract(data,'$.parentId')=?").get(id)) {
    throw new HttpError(409, 'Move the subtasks before changing this task’s project.');
  }
  if (data.itemId) rowFor(db, 'inventory', data.itemId);
  if (data.alternativeId) {
    if (data.alternativeId === data.itemId) throw new HttpError(400, 'Select a different alternative part.');
    rowFor(db, 'inventory', data.alternativeId);
  }
  if (data.spoolId) {
    const spool = JSON.parse(rowFor(db, 'inventory', data.spoolId).data);
    if (!isSpool(spool)) throw new HttpError(400, 'A spool must have filament material and use grams.');
  }
  if (kind === 'inventory' && !isSpool(data) && [data.spoolTareGrams,data.spoolNominalGrams,data.spoolPurchaseSgd].some(value => value !== null)) {
    throw new HttpError(400,'Add spool weights and pricing to a filament part tracked in grams.');
  }
  if (kind === 'prints' && prior) {
    const usage = recordedFilament(db,id);
    if (usage && (usage.item_id !== data.spoolId || usage.quantity !== data.actualGrams)) {
      throw new HttpError(409,'The spool and actual grams are fixed after stock usage is recorded.');
    }
  }
  if (data.reprintOf) {
    if (data.reprintOf === id) throw new HttpError(400, 'Select a different original print.');
    rowFor(db, 'prints', data.reprintOf);
  }
  if (data.bomId) {
    const line = rowFor(db, 'bom', data.bomId);
    if (line.project_id !== data.projectId || line.item_id !== data.itemId) throw new HttpError(400, 'The purchase must use the BOM line’s project and part.');
  }
  if (kind === 'bom' && prior && (prior.project_id !== data.projectId || prior.item_id !== data.itemId || prior.reserved + issuedStock(db, prior.id) > data.required)) {
    throw new HttpError(409, 'Keep the linked project and part. Release reserved stock before reducing the requirement below its issued and reserved quantities.');
  }
  if (kind === 'inventory' && prior && data.unit !== JSON.parse(prior.data).unit) {
    throw new HttpError(409, 'Create a separate part to track stock in a different unit.');
  }
  if (kind === 'purchases' && prior && db.prepare('SELECT 1 FROM supplier_order_quotes WHERE purchase_id=?').get(id)) {
    const previous = JSON.parse(prior.data);
    if (['projectId','itemId','bomId','quantity','supplier','variant','currency','originalCost','estimatedSgd','url'].some(key => previous[key] !== data[key])) {
      throw new HttpError(409,'Create a new plan to change a quoted purchase’s part, supplier, quantity or costs.');
    }
  }
  if (kind === 'purchases' && prior) {
    const shared = sharesFor(db,id).reduce((sum,share) => sum + share.quantity,0);
    if (shared && (data.itemId !== prior.item_id || data.projectId || data.bomId)) {
      throw new HttpError(409,'Clear the project split before changing this purchase’s part, project or BOM line.');
    }
    if (shared > data.quantity) throw new HttpError(409,'Reduce the project split before ordering fewer units.');
  }
  if (kind === 'purchases' && prior?.received_at) {
    const previous = JSON.parse(prior.data);
    if (['projectId','itemId','bomId','quantity','status'].some(key => previous[key] !== data[key])) {
      throw new HttpError(409, 'A received order’s stock links, quantity and order status are fixed.');
    }
  }
}

export function saveRecord(db, kind, input, id = randomUUID(), editing = false, requestId = null) {
  writable(kind);
  const prior = editing ? rowFor(db, kind, id) : null;
  const data = validate(schemas[kind], { ...JSON.parse(prior?.data ?? '{}'), ...input });
  checkLinks(db, kind, id, data, prior);
  if (kind === 'bom' && !editing && db.prepare('SELECT 1 FROM bom WHERE project_id=? AND item_id=?').get(data.projectId, data.itemId)) {
    throw new HttpError(409, 'This part is already on the project BOM.');
  }

  const values = Object.entries(columns[kind]).map(([key, column]) => [column, data[key]]);
  if (kind === 'inventory') {
    if (!editing) values.push(['quantity', data.initial]);
    delete data.initial;
  }
  if (kind === 'prints' && !editing) values.push(['request_id', requestId]);
  values.push(['data', json(data)], ['updated_at', prior ? nextVersion(prior.updated_at) : now()]);
  if (editing) {
    db.prepare('UPDATE ' + kind + ' SET ' + values.map(([column]) => column + '=?').join(',') + ' WHERE id=?')
      .run(...values.map(([, value]) => value), id);
  } else {
    values.push(['id', id]);
    db.prepare('INSERT INTO ' + kind + '(' + values.map(([column]) => column).join(',') + ') VALUES (' + values.map(() => '?').join(',') + ')')
      .run(...values.map(([, value]) => value));
    if (kind === 'inventory' && input.initial > 0) {
      recordStock(db, { itemId: id, kind: 'opening', quantity: input.initial, note: 'Opening stock' });
    }
  }
  if (kind === 'prints' && (requestId || (prior?.request_id && JSON.parse(prior.data).status !== data.status))) {
    updateRequestFromPrint(db, requestId ?? prior.request_id, data.status);
  }
  return projectRecord(db, kind, rowFor(db, kind, id));
}

function recordStock(db, { itemId, bomId = null, purchaseId = null, kind, quantity, note = '' }) {
  const id = randomUUID();
  const createdAt = now();
  db.prepare('INSERT INTO stock (id,item_id,bom_id,purchase_id,kind,quantity,note,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, itemId, bomId, purchaseId, kind, quantity, note, createdAt);
  return { id, itemId, bomId, purchaseId, kind, quantity, note, createdAt };
}

/**
 * Deletes a project with its tasks, parts list and files. Stock, purchases, prints and history stay, without the project.
 * Returns the hashes its files used, so their contents can go once this is saved.
 */
export function deleteProject(db,id,updatedAt) {
  const project = rowFor(db,'projects',id);
  if (project.updated_at !== updatedAt) throw new HttpError(409,'This record has changed. Open it again before deleting.');
  const { name } = JSON.parse(project.data);
  const lines = db.prepare('SELECT id,item_id,reserved FROM bom WHERE project_id=?').all(id);
  for (const { item_id:itemId,reserved } of lines.filter(line => line.reserved)) {
    recordStock(db,{ itemId,kind:'release',quantity:reserved,note:('Project deleted: ' + name).slice(0,200) });
  }
  const detach = (kind,where,...fields) => {
    const paths = fields.map(field => ",'$." + field + "',NULL").join('');
    const rows = db.prepare('SELECT id,updated_at FROM ' + kind + ' WHERE ' + where).all(id);
    const change = db.prepare('UPDATE ' + kind + ' SET data=json_set(data' + paths + '),updated_at=? WHERE id=?');
    for (const row of rows) change.run(nextVersion(row.updated_at),row.id);
  };
  detach('purchases','project_id=?','projectId','bomId');
  detach('prints','project_id=?','projectId');
  for (const field of ['relatedId','subassemblyOf']) detach('projects',"json_extract(data,'$." + field + "')=?",field);
  db.prepare('UPDATE purchases SET project_id=NULL,bom_id=NULL WHERE project_id=?').run(id);
  db.prepare('UPDATE prints SET project_id=NULL WHERE project_id=?').run(id);
  const own = "(SELECT id FROM bom WHERE project_id=?)";
  db.prepare('UPDATE stock SET bom_id=NULL WHERE bom_id IN ' + own).run(id);
  db.prepare('DELETE FROM purchase_shares WHERE bom_id IN ' + own).run(id);
  const files = "(target='projects' AND target_id=?) OR (target='bom' AND target_id IN " + own + ')';
  const hashes = db.prepare('SELECT DISTINCT hash FROM files WHERE ' + files).all(id,id).map(row => row.hash);
  db.prepare('DELETE FROM files WHERE ' + files).run(id,id);
  for (const kind of ['bom','tasks']) db.prepare('DELETE FROM ' + kind + ' WHERE project_id=?').run(id);
  db.prepare('DELETE FROM projects WHERE id=?').run(id);
  return hashes;
}

export function stockHistory(db) {
  return db.prepare('SELECT id,item_id AS itemId,bom_id AS bomId,purchase_id AS purchaseId,print_id AS printId,kind,quantity,note,created_at AS createdAt FROM stock ORDER BY created_at DESC,id').all();
}

export function changeStock(db, input) {
  const data = validate(schemas.stock, input);
  const { itemId, bomId, kind, quantity } = data;
  if (quantity === 0 || (kind !== 'adjust' && quantity < 0)) throw new HttpError(400, 'Enter a valid non-zero quantity.');
  const part = rowFor(db, 'inventory', itemId);
  const line = bomId ? rowFor(db, 'bom', bomId) : null;
  const issued = line ? issuedStock(db,line.id) : 0;
  if (line && line.item_id !== itemId) throw new HttpError(400, 'The line belongs to a different part.');
  if (['reserve','release'].includes(kind) && !line) throw new HttpError(400, 'Select a BOM line.');
  const reserved = reservedStock(db, itemId);
  const free = part.quantity - reserved;
  let stockChange = 0;
  let reservation = line?.reserved ?? 0;

  if (kind === 'reserve') {
    if (quantity > free || reservation + quantity > line.required - issued) throw new HttpError(409, 'Insufficient unreserved stock or BOM capacity.');
    reservation += quantity;
  }
  if (kind === 'release') {
    if (quantity > reservation) throw new HttpError(409, 'This line has fewer units reserved.');
    reservation -= quantity;
  }
  if (kind === 'consume') {
    if (line && quantity > line.required - issued) throw new HttpError(409, 'This issue exceeds the remaining BOM requirement.');
    if (quantity > free + reservation) throw new HttpError(409, 'Stock reserved by other projects cannot be consumed.');
    reservation = Math.max(0, reservation - quantity);
    stockChange = -quantity;
  }
  if (kind === 'return' && line && quantity > issued) throw new HttpError(409, 'This return exceeds the quantity issued to the project.');
  if (kind === 'adjust' || kind === 'return') stockChange = quantity;
  const destination = part.quantity + stockChange;
  if (destination < reserved - (line?.reserved ?? 0) + reservation || destination > 1_000_000) {
    throw new HttpError(409, 'The adjustment exceeds stock limits or would consume reserved stock.');
  }
  if (line) db.prepare('UPDATE bom SET reserved=?,updated_at=? WHERE id=?').run(reservation, nextVersion(line.updated_at), line.id);
  db.prepare('UPDATE inventory SET quantity=?,updated_at=? WHERE id=?').run(destination, nextVersion(part.updated_at), itemId);
  return recordStock(db, data);
}

export function weighSpool(db,id,input) {
  const { grossGrams,updatedAt } = validate(weighInput,input);
  const spool = rowFor(db,'inventory',id);
  const part = JSON.parse(spool.data);
  if (spool.updated_at !== updatedAt) throw new HttpError(409,'The spool balance changed. Reopen it before weighing.');
  if (!isSpool(part) || typeof part.spoolTareGrams !== 'number') throw new HttpError(409,'Set the empty spool weight before weighing.');
  if (grossGrams < part.spoolTareGrams) throw new HttpError(400,'The measured weight is below the empty spool weight.');
  const netGrams = grossGrams - part.spoolTareGrams;
  const difference = netGrams - spool.quantity;
  if (difference) changeStock(db,{
    itemId:id,kind:'adjust',quantity:difference,
    note:`Scale reading ${grossGrams} g − ${part.spoolTareGrams} g tare = ${netGrams} g filament`,
  });
  return recordById(db,'inventory',id);
}

export function usePrintFilament(db,id,input) {
  const { grams,updatedAt } = validate(printFilamentInput,input);
  const print = rowFor(db,'prints',id);
  const { name,spoolId,status } = JSON.parse(print.data);
  const usage = recordedFilament(db,id);
  if (usage) {
    if (usage.quantity !== grams) throw new HttpError(409,'Stock usage is already recorded for this print.');
    return projectRecord(db,'prints',print);
  }
  if (updatedAt !== print.updated_at) throw new HttpError(409,'The print job changed. Reopen it before recording usage.');
  if (!spoolId || !['Completed','Failed'].includes(status)) throw new HttpError(409,'Assign a spool to a completed or failed print first.');
  const spool = JSON.parse(rowFor(db,'inventory',spoolId).data);
  if (!isSpool(spool)) throw new HttpError(409,'The selected part is no longer a filament spool.');
  const movement = changeStock(db,{ itemId:spoolId,kind:'consume',quantity:grams,note:'Print filament used · '+name });
  const saved = saveRecord(db,'prints',{ actualGrams:grams },id,true);
  db.prepare('UPDATE stock SET print_id=? WHERE id=?').run(id,movement.id);
  return { ...saved,filamentUsedGrams:grams };
}

export function splitPurchase(db,id,input) {
  const { updatedAt,shares } = validate(purchaseSharesInput,input);
  const purchase = rowFor(db,'purchases',id);
  const data = JSON.parse(purchase.data);
  const summary = rows => json(rows.map(({ bomId,quantity }) => [bomId,quantity]).sort(([a],[b]) => a < b ? -1 : 1));
  const current = purchase.bom_id ? [{ bomId:purchase.bom_id,quantity:data.quantity }] : sharesFor(db,id);
  if (summary(current) === summary(shares)) return projectRecord(db,'purchases',purchase);
  if (purchase.received_at || data.status === 'Cancelled') throw new HttpError(409,'The project split is fixed once an order is received or cancelled.');
  if (purchase.updated_at !== updatedAt) throw new HttpError(409,'This purchase changed. Reopen it before splitting.');
  if (!data.itemId) throw new HttpError(409,'Link this purchase to a stock part before splitting it.');
  if (shares.reduce((sum,share) => sum + share.quantity,0) > data.quantity) throw new HttpError(400,'The project shares exceed the ordered quantity.');
  const lines = shares.map(share => rowFor(db,'bom',share.bomId));
  if (lines.some(line => line.item_id !== data.itemId)) throw new HttpError(400,'Choose BOM lines that use the purchased part.');

  // One project taking the whole order is an ordinary linked purchase.
  const whole = lines.length === 1 && shares[0].quantity === data.quantity ? lines[0] : null;
  db.prepare('DELETE FROM purchase_shares WHERE purchase_id=?').run(id);
  if (!whole) for (const { bomId,quantity } of shares) db.prepare('INSERT INTO purchase_shares VALUES (?,?,?)').run(id,bomId,quantity);
  data.projectId = whole?.project_id ?? null;
  data.bomId = whole?.id ?? null;
  db.prepare('UPDATE purchases SET project_id=?,bom_id=?,data=?,updated_at=? WHERE id=?')
    .run(data.projectId,data.bomId,json(data),nextVersion(purchase.updated_at),id);
  return recordById(db,'purchases',id);
}

export function receive(db, id) {
  const purchase = rowFor(db, 'purchases', id);
  if (purchase.received_at) return projectRecord(db, 'purchases', purchase);
  const { quantity, status } = JSON.parse(purchase.data);
  if (!['Ordered','Shipped'].includes(status)) throw new HttpError(409, 'Mark the purchase as ordered or shipped before receiving it.');
  if (purchase.item_id) {
    const part = rowFor(db, 'inventory', purchase.item_id);
    if (part.quantity + quantity > 1_000_000) throw new HttpError(409, 'Receiving would exceed the stock limit.');
    db.prepare('UPDATE inventory SET quantity=quantity+?,updated_at=? WHERE id=?').run(quantity, nextVersion(part.updated_at), purchase.item_id);
    recordStock(db, { itemId: purchase.item_id, bomId: purchase.bom_id, purchaseId: id, kind: 'purchase', quantity, note: 'Purchase received' });
  }
  const timestamp = now();
  db.prepare('UPDATE purchases SET received_at=?,updated_at=? WHERE id=?').run(timestamp, nextVersion(purchase.updated_at), id);
  return projectRecord(db, 'purchases', rowFor(db, 'purchases', id));
}

function requestView(row, actor) {
  return { ...JSON.parse(row.data), id: row.id, status: row.status, quote: row.quote,
    createdAt: row.created_at, submittedAt: row.submitted_at, updatedAt: row.updated_at,
    ...(actor.role === 'owner' ? row.guest_name === null ? { requester: row.username } : { requester: row.guest_name, contact: row.guest_contact, guest: true } : {}),
    ...(actor.role === 'owner' && { clearedAt: row.cleared_at }) };
}

const requestRows = `SELECT r.*,a.username,g.name AS guest_name,g.contact AS guest_contact FROM requests r
  JOIN accounts a ON a.id=r.account_id LEFT JOIN guest_requests g ON g.request_id=r.id `;

export function visibleRequest(db, actor, id) {
  const row = db.prepare(requestRows + 'WHERE r.id=?').get(id);
  // All guests share one account, so a guest is also limited to the request their key opened.
  if (!row || (actor.role !== 'owner' && row.account_id !== actor.id) || (actor.requestId && actor.requestId !== row.id) || (actor.role === 'owner' && !row.submitted_at)) {
    throw new HttpError(404, 'Request not found.');
  }
  return row;
}

export function requests(db, actor) {
  const order = ' ORDER BY updated_at DESC,r.id';
  const rows = actor.role === 'owner'
    ? db.prepare(requestRows + "WHERE r.submitted_at IS NOT NULL" + order).all()
    : db.prepare(requestRows + 'WHERE r.account_id=?' + order).all(actor.id);
  return rows.map(row => ({ ...requestView(row, actor), ...(actor.role === 'owner' && { due: paymentView(db, row, actor.role).due }) }));
}

export function requestDetail(db, actor, id) {
  const row = visibleRequest(db, actor, id);
  const messages = db.prepare('SELECT id,role,body AS message,created_at AS createdAt FROM messages WHERE request_id=? ORDER BY created_at,rowid').all(id);
  return { ...requestView(row, actor), messages, pricing: quoteView(db, id, actor.role), payments: paymentView(db, row, actor.role) };
}

export function addRequest(db, actor, input) {
  const data = validate(schemas.requests, input);
  if (!data.modelUrl && !data.uploadExpected) throw new HttpError(400, 'Add a model URL or attach a model file.');
  const id = input.clientRequestId === undefined ? randomUUID() : validate(uuid, input.clientRequestId);
  const previous = db.prepare('SELECT account_id,data FROM requests WHERE id=?').get(id);
  if (previous) {
    if (previous.account_id !== actor.id || previous.data !== json(data)) {
      throw new HttpError(409, 'This submission ID has already been used.');
    }
    return requestDetail(db, actor, id);
  }
  const time = now();
  db.prepare('INSERT INTO requests (id,account_id,data,status,quote,created_at,updated_at,submitted_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, actor.id, json(data), data.uploadExpected ? 'Draft' : 'Submitted', null, time, time, data.uploadExpected ? null : time);
  return requestDetail(db, actor, id);
}

const reviewTransitions = {
  Submitted: ['Under review','Awaiting clarification','Approved','Rejected'],
  'Under review': ['Awaiting clarification','Approved','Rejected'],
  'Awaiting clarification': ['Under review','Approved','Rejected'],
  Quoted: ['Under review','Awaiting clarification','Approved','Rejected'],
  Approved: ['Cancelled'],
  Completed: ['Collected'],
};

const closedRequests = ['Collected','Rejected','Cancelled'];

/** Deletes a closed request for good. Returns the hashes its files used, so their contents can go once this is saved. */
export function deleteRequest(db, actor, id, updatedAt) {
  const row = visibleRequest(db, actor, id);
  if (row.updated_at !== updatedAt) throw new HttpError(409, 'This request has changed. Open it again before deleting.');
  if (!closedRequests.includes(row.status)) throw new HttpError(409, 'Finish, reject or cancel this request before deleting it.');
  if (db.prepare('SELECT 1 FROM request_payments WHERE request_id=?').get(id)) {
    throw new HttpError(409, 'This request has payment records, so it cannot be deleted. Clear it into History instead.');
  }
  const files = "target IN ('requests','photos') AND target_id=?";
  const hashes = db.prepare('SELECT DISTINCT hash FROM files WHERE ' + files).all(id).map(file => file.hash);
  db.prepare('DELETE FROM files WHERE ' + files).run(id);
  db.prepare('DELETE FROM messages WHERE request_id=?').run(id);
  db.prepare('UPDATE prints SET request_id=NULL WHERE request_id=?').run(id);
  db.prepare('DELETE FROM requests WHERE id=?').run(id);
  return hashes;
}

export function requestAction(db, actor, id, action, input) {
  const row = visibleRequest(db, actor, id);
  if (action === 'message') {
    if (['Draft','Collected','Cancelled','Rejected'].includes(row.status)) throw new HttpError(409, 'This request is closed to messages.');
    appendMessage(db, row.id, actor.role, validate(textMessage, input.message));
    db.prepare('UPDATE requests SET updated_at=? WHERE id=?').run(now(), id);
    return { status: 201, value: requestDetail(db, actor, id) };
  }
  if (action === 'submit' && actor.role === 'friend') {
    if (row.submitted_at && row.status !== 'Cancelled') return { status: 200, value: requestDetail(db, actor, id) };
    if (row.status !== 'Draft' || !db.prepare("SELECT 1 FROM files WHERE target='requests' AND target_id=? AND deleted_at IS NULL").get(id)) {
      throw new HttpError(409, 'Attach a model file to the draft before submitting.');
    }
    const time = now();
    db.prepare("UPDATE requests SET status='Submitted',updated_at=?,submitted_at=? WHERE id=?").run(time, time, id);
    return { status: 200, value: requestDetail(db, actor, id) };
  }
  if (action === 'cancel' && actor.role === 'friend') {
    if (!['Draft','Submitted','Under review','Awaiting clarification','Quoted'].includes(row.status)) throw new HttpError(409, 'This request can no longer be cancelled here.');
    db.prepare("UPDATE requests SET status='Cancelled',updated_at=? WHERE id=?").run(now(), id);
    return { status: 200, value: requestDetail(db, actor, id) };
  }
  if (action === 'accept') {
    acceptQuote(db, row, actor.role, input, now());
    return { status: 200, value: requestDetail(db, actor, id) };
  }
  if (actor.role !== 'owner') throw new HttpError(403, 'Owner access is required.');
  if (action === 'quote-preview') return { status: 200, value: previewQuote(db, row, input) };
  if (action === 'quote') {
    sendQuote(db, row, input, now());
    return { status: 200, value: requestDetail(db, actor, id) };
  }
  if (action === 'payment' || action === 'remove-payment') {
    (action === 'payment' ? recordPayment : removePayment)(db, row, input, now());
    return { status: 200, value: requestDetail(db, actor, id) };
  }
  if (action === 'clear' || action === 'restore') {
    if (!closedRequests.includes(row.status)) throw new HttpError(409, 'Finish, reject or cancel this request before clearing it.');
    // The requester sees when something changed, and this is only the owner tidying up.
    db.prepare('UPDATE requests SET cleared_at=? WHERE id=?').run(action === 'clear' ? row.cleared_at ?? now() : null, id);
    return { status: 200, value: requestDetail(db, actor, id) };
  }
  if (action === 'review') {
    const update = validate(reviewSchema, input);
    if (!reviewTransitions[row.status]?.includes(update.status)) throw new HttpError(409, 'This status change is unavailable.');
    const quote = latestQuote(db, id);
    if (update.status === 'Approved' && quote && !quote.accepted_at) throw new HttpError(409, 'This quote has not been accepted. Record their acceptance or send a new quote.');
    if (update.status === 'Awaiting clarification' && !update.message) throw new HttpError(400, 'Enter the clarification question.');
    if (update.message) appendMessage(db, id, actor.role, update.message);
    db.prepare('UPDATE requests SET status=?,updated_at=? WHERE id=?').run(update.status, now(), id);
    return { status: 200, value: requestDetail(db, actor, id) };
  }
  if (action === 'convert') {
    const existing = db.prepare('SELECT * FROM prints WHERE request_id=?').get(id);
    if (existing) return { status: 200, value: projectRecord(db, 'prints', existing) };
    if (row.status !== 'Approved') throw new HttpError(409, 'Approve the request before adding it to the queue.');
    const { name, material, colour, copies, modelUrl } = JSON.parse(row.data);
    const parsed = validate(convertSchema, input);
    const choices = Object.fromEntries(Object.entries(parsed).filter(([key]) => Object.hasOwn(input, key)));
    const defaults = { name, material, colour, copies, modelUrl, status: 'Queued', ...quotedPrint(db, id) };
    const print = saveRecord(db, 'prints', { ...defaults, ...choices }, randomUUID(), false, id);
    return { status: 201, value: print };
  }
  throw new HttpError(404, 'Action not found.');
}

function appendMessage(db, requestId, role, message) {
  db.prepare('INSERT INTO messages VALUES (?,?,?,?,?)').run(randomUUID(), requestId, role, message, now());
}

function updateRequestFromPrint(db, requestId, printStatus) {
  const state = { Backlog: 'Queued', Queued: 'Queued', Printing: 'Printing', Completed: 'Completed', Failed: 'Under review', Cancelled: 'Cancelled' }[printStatus];
  db.prepare("UPDATE requests SET status=?,updated_at=? WHERE id=? AND status NOT IN ('Collected','Rejected','Cancelled')").run(state, now(), requestId);
}

export function getSettings(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key='workspace'").get();
  return row ? JSON.parse(row.value) : { brand: 'MakerHub', dashboard: ['projects','tasks','prints','purchases','inventory','activity','spend','requests'], currency: 'SGD' };
}

export function setSettings(db, input) {
  const settings = validate(schemas.settings, { ...getSettings(db), ...input });
  settings.dashboard = [...new Set(settings.dashboard)];
  db.prepare("INSERT INTO settings VALUES ('workspace',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(json(settings));
  return settings;
}

export function updateRecord(db, kind, id, input) {
  return atomic(db, () => {
    const prior = rowFor(db, kind, id);
    if (input.updatedAt && input.updatedAt !== prior.updated_at) throw new HttpError(409, 'This record has changed. Open it again before saving.');
    return saveRecord(db, kind, input, id, true);
  });
}
