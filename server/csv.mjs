import { randomUUID } from 'node:crypto';
import Papa from 'papaparse';
import { z } from 'zod';
import { atomic } from './db.mjs';
import { HttpError, schemas, validate } from './domain.mjs';
import { listRecords, saveRecord } from './workspace.mjs';
import { listModels } from './models.mjs';

const kinds = ['projects','inventory','purchases','bom','prints'];
const request = z.object({
  kind: z.enum(kinds), csv: z.string().min(1).max(450_000),
  mapping: z.record(z.string().max(80), z.string().max(180)).default({}),
  selected: z.array(z.int().min(0)).max(500).optional(),
});
const numeric = new Set(['initial','quantity','required','minimum','budget','unitCost','originalCost','estimatedSgd','actualSgd','shippingSgd','copies','grams','minutes','ratePerKg','watts','electricityRate','consumables','handling','wastePercent','infill','actualCost','actualGrams','spoolNominalGrams','spoolTareGrams','spoolPurchaseSgd','subassemblyQuantity']);
const relations = new Set(['relatedId','projectId','itemId','bomId','spoolId','reprintOf','alternativeId','subassemblyOf','modelId']);
const keyFor = (kind, data) => {
  const keys = {
    projects: [data.name], inventory: [data.name,data.model,data.location], purchases: [data.name,data.supplier,data.variant,data.projectId],
    prints: [data.name,data.projectId,data.material,data.colour], bom: [data.projectId,data.itemId],
  };
  return JSON.stringify(keys[kind].map(value => String(value ?? '').trim().toLowerCase()));
};

function mappedRow(schema, mapping, input) {
  const row = {};
  for (const key of Object.keys(schema.shape)) {
    const header = Object.hasOwn(mapping,key) ? mapping[key] : key;
    const value = header ? input[header]?.trim() : undefined;
    if (!value || key === 'coverFileId') continue;
    if (numeric.has(key)) {
      if (!/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) throw new HttpError(400, key + ' must be a number using a decimal point.');
      row[key] = Number(value);
    } else if (key === 'supports') {
      if (!/^(true|false)$/i.test(value)) throw new HttpError(400, 'Supports must be true or false.');
      row[key] = value.toLowerCase() === 'true';
    } else if (key === 'onshape') {
      try { row[key] = JSON.parse(value); }
      catch { throw new HttpError(400, 'Onshape links must be copied from a MakerHub export.'); }
    } else row[key] = value;
  }
  return row;
}

function preview(db, config) {
  const { kind, csv, mapping } = config;
  const result = Papa.parse(csv, { header: true, skipEmptyLines: 'greedy', transformHeader: value => value.trim() });
  const headers = result.meta.fields ?? [];
  if (!headers.length || result.meta.renamedHeaders || headers.length > 60 || headers.some(value => !value || value.length > 180)) {
    throw new HttpError(400, 'Use a header row with up to 60 unique, non-empty column names.');
  }
  if (result.data.length > 500) throw new HttpError(400, 'Import up to 500 rows at a time.');
  if (result.errors.some(error => error.type === 'Quotes')) throw new HttpError(400, 'Correct the quoted CSV fields before importing.');
  if (!result.data.length) return { headers, rows: [] };
  const schema = schemas[kind];
  const existing = new Set(listRecords(db, kind).map(row => keyFor(kind, row)));
  const badRows = new Set(result.errors.map(error => error.row));
  const rows = result.data.map((input, index) => {
    try {
      if (badRows.has(index)) throw new HttpError(400, 'The number of values does not match the headers.');
      const data = validate(schema, mappedRow(schema, mapping, input));
      const key = keyFor(kind, data);
      if (existing.has(key)) throw new HttpError(409, 'Duplicate record.');
      db.exec('SAVEPOINT csv_preview_row');
      try {
        saveRecord(db, kind, data);
      } finally {
        db.exec('ROLLBACK TO csv_preview_row; RELEASE csv_preview_row;');
      }
      existing.add(key);
      return { index, data, error: null };
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      return { index, data: input, error: error.message };
    }
  });
  return { headers, rows };
}

export function previewImport(db, input) {
  return atomic(db, () => preview(db, validate(request, input)));
}

export function commitImport(db, input) {
  return atomic(db, () => {
    const config = validate(request, input);
    const selection = [...new Set(config.selected ?? [])];
    if (!selection.length) throw new HttpError(400, 'Select at least one row.');
    const { rows } = preview(db, config);
    if (selection.some(index => !rows[index] || rows[index].error)) throw new HttpError(409, 'A selected row is no longer valid. Refresh the preview.');
    const records = selection.map(index => {
      const saved = saveRecord(db, config.kind, rows[index].data);
      return { id: saved.id, updatedAt: saved.updatedAt };
    });
    const id = randomUUID();
    db.prepare('INSERT INTO imports VALUES (?,?,?)').run(id, config.kind, JSON.stringify(records));
    return { id, count: records.length };
  });
}

export function undoImport(db, id) {
  return atomic(db, () => {
    const entry = db.prepare('SELECT kind, records FROM imports WHERE id=?').get(id);
    if (!entry || !kinds.includes(entry.kind)) throw new HttpError(404, 'Import not found.');
    const records = JSON.parse(entry.records);
    const busy = (row) => {
      const saved = db.prepare('SELECT updated_at FROM ' + entry.kind + ' WHERE id=?').get(row.id);
      const files = db.prepare('SELECT 1 FROM files WHERE target=? AND target_id=?').get(entry.kind, row.id);
      const stock = entry.kind === 'inventory' && db.prepare("SELECT 1 FROM stock WHERE item_id=? AND kind <> 'opening'").get(row.id);
      const origin = entry.kind === 'inventory' ? 'itemId' : entry.kind === 'projects' ? 'projectId' : entry.kind === 'bom' ? 'bomId' : null;
      const references = { projects:['relatedId','subassemblyOf'],inventory:['alternativeId'],prints:['reprintOf'] };
      if (references[entry.kind]?.some(field => db.prepare('SELECT 1 FROM ' + entry.kind + ' WHERE json_extract(data,?)=?').get('$.'+field,row.id))) return true;
      if (entry.kind === 'inventory' && db.prepare("SELECT 1 FROM prints WHERE json_extract(data,'$.spoolId')=?").get(row.id)) return true;
      return !saved || saved.updated_at !== row.updatedAt || files || stock ||
        (origin && db.prepare("SELECT 1 FROM purchases WHERE json_extract(data,'$." + origin + "')=?").get(row.id));
    };
    if (records.some(busy)) throw new HttpError(409, 'Some imported records have been edited or linked. The import was kept.');
    try {
      for (const row of records) db.prepare('DELETE FROM ' + entry.kind + ' WHERE id=?').run(row.id);
    } catch (error) {
      if (error.errcode === 787 || error.errcode === 1811) throw new HttpError(409, 'Imported records are linked. The import was kept.');
      throw error;
    }
    db.prepare('DELETE FROM imports WHERE id=?').run(id);
    return { count: records.length };
  });
}

const escapeFormulae = /^[\s]*[=+\-@\t\r]/;

export function exportCsv(db, kind) {
  if (kind === 'models') {
    const fields = ['id','name','description','sourceUrl','licence','parentId','tags','collections','updatedAt'];
    const data = listModels(db).map(row => fields.map(field => Array.isArray(row[field]) ? JSON.stringify(row[field]) : row[field]));
    return Papa.unparse({ fields,data },{ escapeFormulae });
  }
  if (!kinds.includes(kind)) throw new HttpError(404, 'Export not found.');
  const exportFields = {
    inventory: ['quantity','reserved','available','spoolCostPerGram'], bom: ['owned','issued','remaining','reserved','elsewhere','shortage','ordered','received','estimated','actual'],
    purchases: ['receivedAt','shares'], prints: ['requestId','filamentUsedGrams'], projects: [],
  };
  const fields = ['id', ...Object.keys(schemas[kind].shape).filter(field => !['initial','coverFileId'].includes(field)), ...exportFields[kind]];
  const rows = listRecords(db, kind).map(row =>
    fields.map(field => relations.has(field) ? row[field] ?? '' : ['shares','onshape'].includes(field) ? row[field].length ? JSON.stringify(row[field]) : '' : row[field]));
  return Papa.unparse({ fields, data: rows }, { escapeFormulae });
}
