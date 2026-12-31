import { z } from 'zod';
import { isOnshapeDocument } from '../shared/onshape-link.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function validate(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = String(issue.path[0] ?? 'Input');
    throw new HttpError(400, field + ' — ' + issue.message);
  }
  return result.data;
}

export const uuid = z.uuid();
const title = z.string().trim().min(1, 'Enter a name.').max(160);
const note = z.string().trim().max(6000).default('');
const small = z.string().trim().max(240).default('');
const money = z.number().min(0).max(10_000_000);
const count = z.int().min(1).max(1_000_000);
const amount = z.int().min(0).max(1_000_000);
const optionalId = uuid.nullable().default(null);
const date = z.union([z.iso.date(), z.literal('')]).default('');
const status = (values) => z.enum(values).default(values[0]);
export const webUrl = z.string().trim().max(2048).default('').refine(value => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !/\s/.test(value);
  } catch {
    return false;
  }
}, 'Enter a valid HTTP or HTTPS URL without credentials.');

export const categories = ['Electronics', '3D printing', 'Mechanical engineering', 'CAD and Blender', 'Software development', 'Home laboratory', 'Room improvements', 'Audio projects', 'Wearable technology', 'Other'];
export const projectStates = ['Idea', 'Researching', 'Planning', 'Ready', 'In progress', 'Testing', 'Completed', 'On hold', 'Archived'];
export const priorities = ['Normal', 'High', 'Urgent', 'Low'];
export const materials = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'Engineering filament', 'Other'];
export const printStates = ['Backlog', 'Queued', 'Printing', 'Completed', 'Failed', 'Cancelled'];
export const purchaseStates = ['Wishlist', 'To order', 'Ordered', 'Shipped', 'Cancelled'];
// A drawing's name or one emoji. A name this version does not draw falls back to the automatic drawing.
const icon = z.string().trim().max(60).default('').refine(value => /^(?:drawing:[a-z]{1,30}|\p{RGI_Emoji})?$/v.test(value),'Choose a drawing or one emoji.');
const filament = z.strictObject({ material: status(materials), colour: small, grams: z.number().positive('Enter a weight above zero.').max(100_000).nullable().default(null) });
const onshape = z.array(z.strictObject({ name:title,url:z.string().trim().max(2048).refine(isOnshapeDocument,'Paste the address of an Onshape document. It starts with https://cad.onshape.com/documents/.') }))
  .max(20,'Link up to 20 Onshape documents.').refine(rows => new Set(rows.map(row => row.url)).size === rows.length,'That Onshape document is already linked.').default([]);
export const schemas = {
  projects: z.object({
    name: title, category: status(categories), status: status(projectStates), priority: status(priorities), coverFileId: optionalId, icon,
    description: note, startDate: date, targetDate: date, goals: note, requirements: note, milestones: note,
    research: note, referenceUrl: webUrl, budget: money.default(0), testing: note, progress: note, relatedId: optionalId,
    constraints: note, technicalSpecifications: note, designDecisions: note, rejectedAlternatives: note, questions: note,
    datasheetUrl: webUrl, wiringUrl: webUrl, subassemblyOf: optionalId, subassemblyQuantity: count.default(1), onshape,
  }),
  tasks: z.object({
    title, projectId: uuid, status: status(['To do', 'In progress', 'Done']), priority: status(priorities),
    deadline: date, scheduled: date, minutes: z.int().min(0).max(100_000).default(0), notes: note, parentId: optionalId,
  }),
  inventory: z.object({
    name: title, coverFileId: optionalId, model: small, category: small, specifications: note, unit: small.default('pcs'), location: small,
    condition: small, supplier: small, supplierUrl: webUrl, datasheet: webUrl,
    unitCost: money.default(0), minimum: amount.default(0), notes: note, initial: amount.default(0),
    material: z.union([z.enum(materials), z.literal('')]).default(''), colour: small, barcode: small,
    manufacturer:small,spoolTareGrams:amount.nullable().default(null),
    spoolNominalGrams:count.nullable().default(null),spoolPurchaseSgd:money.nullable().default(null),
  }),
  bom: z.object({ projectId: uuid, itemId: uuid, required: count, coverFileId: optionalId, usage: status(['Consumable','Reusable']), alternativeId: optionalId, notes: note }),
  purchases: z.object({
    name: title, projectId: optionalId, itemId: optionalId, bomId: optionalId, quantity: count.default(1),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('SGD'),
    originalCost: money.default(0), estimatedSgd: money.default(0), actualSgd: money.optional(),
    shippingSgd: money.default(0), status: status(purchaseStates), supplier: small, url: webUrl,
    variant: small, tracking: small, warranty: small, notes: note,
  }),
  prints: z.object({
    name: title, projectId: optionalId, spoolId: optionalId, modelId: optionalId, status: status(printStates), copies: z.int().min(1).max(1000).default(1),
    material: status(materials), colour: small, modelUrl: webUrl, licence: small, batch: small, reprintOf: optionalId,
    nozzle: small, layer: small, infill: z.number().min(0).max(100).default(20), supports: z.boolean().default(false),
    source: status(['Estimate','Slicer','Completed print']), grams: z.number().min(0).max(1_000_000).default(0),
    minutes: z.number().min(0).max(1_000_000).default(0), ratePerKg: money.default(0), watts: z.number().min(0).max(5000).default(0),
    electricityRate: money.default(0), consumables: money.default(0), handling: money.default(0),
    wastePercent: z.number().min(0).max(500).default(0), actualCost: money.optional(), actualGrams: z.number().min(0).max(1_000_000).optional(), notes: note,
  }),
  requests: z.object({
    name: title, modelUrl: webUrl, uploadExpected: z.boolean().default(false), copies: z.int().min(1).max(1000).default(1),
    material: status(materials), colour: small, deadline: date, intendedUse: note, notes: note, budget: money.optional(),
    filaments: z.array(filament).min(1,'Add a filament.').max(16,'List up to 16 filaments.').optional(),
    // The first filament is also the request's main material and colour, which lists and print jobs use.
  }).transform(data => data.filaments ? { ...data, material: data.filaments[0].material, colour: data.filaments[0].colour } : data),
  stock: z.object({
    itemId: uuid, bomId: optionalId, kind: z.enum(['reserve','release','consume','return','adjust']),
    quantity: z.int().min(-1_000_000).max(1_000_000), note,
  }),
  settings: z.object({ brand: title, dashboard: z.array(z.enum(['projects','tasks','prints','purchases','inventory','activity','spend','requests'])).max(8), currency: z.literal('SGD').default('SGD'),
    labourRate: money.nullable().default(null), electricityRate: money.nullable().default(null), printerWatts: z.number().min(0).max(5000).nullable().default(null),
    applications: z.strictObject({ bambuStudio: webUrl, freecad: webUrl }).prefault({}) }),
};
export const purchaseSharesInput = z.strictObject({
  updatedAt:z.iso.datetime(),
  shares:z.array(z.strictObject({ bomId:uuid,quantity:count })).max(200)
    .refine(shares => new Set(shares.map(share => share.bomId)).size === shares.length,'List each BOM line once.'),
});
export const weighInput = z.strictObject({ grossGrams:z.int().min(0).max(2_000_000),updatedAt:z.iso.datetime() });
export const printFilamentInput = z.strictObject({ grams:count,updatedAt:z.iso.datetime() });
export const referenceId = (value) => validate(uuid, value);
export const textMessage = z.string().trim().min(1, 'Enter a message.').max(4000);
export const reviewSchema = z.object({
  status: z.enum(['Under review','Awaiting clarification','Approved','Rejected','Collected','Cancelled']),
  message: z.string().trim().max(4000).default(''),
});
export const convertSchema = schemas.prints.partial().pick({
  name: true, projectId: true, material: true, colour: true, copies: true, spoolId: true,
  nozzle: true, layer: true, infill: true, supports: true, handling: true, notes: true,
});

export { costPrint } from '../shared/print-cost.mjs';
