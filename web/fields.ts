import { type Collection, type Values, type Workspace, type WorkRecord, label, str } from './api';

export type Option = string | { value: string; label: string };
export type Field = { key: string; label: string; kind?: 'textarea' | 'number' | 'date' | 'url' | 'toggle' | 'select'; options?: Option[]; initial?: string | number | boolean | null; required?: boolean; wide?: boolean; advanced?: boolean; min?: number; max?: number; step?: string; help?: string; nullable?: boolean; visible?: (values: Values) => boolean };

export const categories = ['Electronics','3D printing','Mechanical engineering','CAD and Blender','Software development','Home laboratory','Room improvements','Audio projects','Wearable technology','Other'];
export const projectStates = ['Idea','Researching','Planning','Ready','In progress','Testing','Completed','On hold','Archived'];
export const materials = ['PLA','PETG','ABS','ASA','TPU','Engineering filament','Other'];
const priority = ['Normal','High','Urgent','Low'];
export const options = (rows: WorkRecord[]) => rows.map(row => ({ value: row.id, label: label(row) }));
export const input = (key: string, label: string, extra: Partial<Field> = {}): Field => ({ key, label, ...extra });
export const select = (key: string, label: string, options: Option[], initial: Field['initial'] = '', extra: Partial<Field> = {}): Field => ({ key, label, kind: 'select', options, initial, ...extra });
export const count = (key: string, label: string, initial = 0, extra: Partial<Field> = {}): Field => ({ key, label, kind: 'number', initial, min: 0, step: '1', ...extra });
export const decimal = (key: string, label: string, extra: Partial<Field> = {}): Field => count(key, label, 0, { step: 'any', ...extra });
export const notes = (key: string, label: string, advanced = false): Field => ({ key, label, kind: 'textarea', wide: true, advanced });
const day = (key: string, label: string): Field => ({ key, label, kind: 'date' });
const url = (key: string, label: string, advanced = false): Field => ({ key, label, kind: 'url', wide: true, advanced });
export const link = (key: string, label: string, opts: Option[], required = false, extra: Partial<Field> = {}) => select(key, label, [{ value: '', label: required ? 'Choose…' : 'None' }, ...opts], null, { nullable: true, required, ...extra });

export const labels: Record<Collection, string> = {
  projects: 'Projects', tasks: 'Tasks', inventory: 'Inventory', bom: 'Bill of materials', purchases: 'Purchases', prints: 'Print queue',
};
export const singular: Record<Collection, string> = { projects: 'project', tasks: 'task', inventory: 'part', bom: 'BOM line', purchases: 'purchase', prints: 'print job' };

export function fields(kind: Collection, workspace: Workspace, current?: WorkRecord, defaults?: Values): Field[] {
  const projects = options(workspace.projects);
  const items = options(workspace.inventory);
  const projectId = current?.projectId || defaults?.projectId;
  const spoolOptions = options(workspace.inventory.filter(row => row.material && row.unit === 'g'));
  const project = link('projectId','Project',projects);
  const name = (title: string) => input('name', title, { required: true, wide: true });
  const detail = (key: string, label: string) => input(key, label, { advanced: true });
  if (kind === 'projects') return [
    name('Project name'), select('category','Category',categories,'Electronics'), select('status','Status',projectStates,'Idea'),
    select('priority','Priority',priority,'Normal'), decimal('budget','Budget (SGD)'), day('startDate','Start date'), day('targetDate','Target date'),
    notes('description','Description'), notes('goals','Goals',true), notes('requirements','Requirements',true), notes('milestones','Milestones',true),
    notes('research','Research notes',true), url('referenceUrl','Reference URL',true), notes('testing','Testing results',true),
    notes('progress','Progress log',true), link('relatedId','Related project',options(workspace.projects.filter(row => row.id !== current?.id)),false,{ advanced: true }),
  ];
  if (kind === 'tasks') return [
    input('title','Task title',{ required: true, wide: true }), { ...project, required: true },
    select('status','Status',['To do','In progress','Done'],'To do'), select('priority','Priority',priority,'Normal'),
    count('minutes','Duration (minutes)'), day('deadline','Deadline'), day('scheduled','Scheduled for'),
    link('parentId','Parent task',options(workspace.tasks.filter(row => !row.parentId && row.id !== current?.id && (!projectId || row.projectId === projectId)))),
    notes('notes','Notes'),
  ];
  if (kind === 'inventory') return [
    name('Part name'), input('model','Model / SKU'), input('category','Category'), input('location','Storage location'),
    ...(current ? [] : [input('unit','Unit',{ initial:'pcs', required: true, help:'Use g for individually tracked filament spools.' }), count('initial','Opening quantity')]),
    count('minimum','Minimum stock'), decimal('unitCost','Cost per unit (SGD)'), notes('specifications','Specifications'),
    select('material','Filament material',['',...materials],'',{ advanced: true }), detail('colour','Colour'),
    detail('manufacturer','Manufacturer'),
    count('spoolNominalGrams','New filament weight (g)',0,{ initial:undefined,min:1,max:1_000_000,nullable:true,advanced:true }),
    count('spoolTareGrams','Empty spool weight (g)',0,{ initial:undefined,max:1_000_000,nullable:true,advanced:true }),
    decimal('spoolPurchaseSgd','Spool purchase price (SGD)',{ initial:undefined,nullable:true,advanced:true }),
    detail('supplier','Supplier'), detail('condition','Condition'), url('supplierUrl','Purchase link',true), url('datasheet','Datasheet URL',true),
    detail('barcode','Barcode or part identifier'), notes('notes','Notes and compatibility',true),
  ];
  if (kind === 'bom') return [
    { ...project, required: true }, link('itemId','Inventory part',items,true), count('required','Required quantity',1,{ min: 1, required: true }),
    select('usage','Usage',['Consumable','Reusable'],'Consumable'), link('alternativeId','Compatible alternative',items), notes('notes','Notes'),
  ];
  if (kind === 'purchases') return [
    name('Purchase name'), project, link('itemId','Stock part',items), count('quantity','Quantity',1,{ min: 1 }),
    select('status','Order status',['Wishlist','To order','Ordered','Shipped','Cancelled'],'Wishlist'),
    input('supplier','Supplier'), detail('variant','Variant / specification'), input('currency','Original currency',{ initial:'SGD',required:true }),
    decimal('originalCost','Original order total'), decimal('estimatedSgd','Estimated order total (SGD)'), decimal('shippingSgd','Shipping and charges (SGD)'),
    decimal('actualSgd','Actual total including charges (SGD)',{ initial: undefined, advanced:true }),
    link('bomId','BOM line',workspace.bom.map(row => ({
      value: row.id, label: label(workspace.projects.find(p => p.id === row.projectId) ?? {}) + ' / ' + label(workspace.inventory.find(p => p.id === row.itemId) ?? {}),
    })),false,{ advanced: true }),
    url('url','Product URL',true), detail('tracking','Tracking reference'), detail('warranty','Receipt or warranty details'), notes('notes','Notes',true),
  ];
  return [
    name('Print job name'), project, select('status','Job status',['Backlog','Queued','Printing','Completed','Failed','Cancelled'],'Backlog'),
    select('material','Material',materials,'PLA'), input('colour','Colour'), count('copies','Copies',1,{ min: 1, max: 1000 }),
    link('spoolId','Filament spool',spoolOptions), detail('batch','Batch label'),
    link('modelId','Library model',workspace.models.map(model => ({ value:model.id,label:model.name }))),
    select('source','Measurement source',['Estimate','Slicer','Completed print'],'Estimate',{ advanced:true }),
    decimal('grams','Filament per copy (g)'), decimal('minutes','Printing time per copy (minutes)'),
    decimal('ratePerKg','Filament price (SGD/kg)'), decimal('watts','Average printer power (W)',{ advanced:true }),
    decimal('electricityRate','Electricity rate (SGD/kWh)',{ advanced:true }), decimal('consumables','Consumables per job (SGD)',{ advanced:true }),
    decimal('wastePercent','Waste allowance (%)',{ max: 500, advanced:true }), decimal('handling','Handling per job (SGD)',{ advanced:true }),
    url('modelUrl','Model source URL',true), detail('licence','Model licence'), detail('nozzle','Nozzle (mm)'), detail('layer','Layer height (mm)'),
    count('infill','Infill (%)',20,{ max:100, advanced:true }), input('supports','Use supports',{ kind:'toggle',advanced:true }),
    decimal('actualGrams','Actual filament used (g)',{ initial:undefined,advanced:true }),
    decimal('actualCost','Actual completed cost (SGD)',{ initial:undefined,advanced:true }),
    link('reprintOf','Reprint of',options(workspace.prints.filter(row => row.id !== current?.id)),false,{ advanced:true }),
    notes('notes','Print quality, failures and finishing notes',true),
  ];
}

export const requestFields = [
  input('name','Request name',{ required:true,wide:true }), url('modelUrl','Model URL'),
  count('copies','Copies',1,{ min:1,max:1000,required:true }), select('material','Material',materials,'PLA'),
  input('colour','Preferred colour'), decimal('budget','Budget (SGD)',{ initial:undefined,step:'0.01' }), day('deadline','Preferred deadline'), notes('intendedUse','Intended use'), notes('notes','Special requirements'),
];

export function startingValues(config: Field[], row?: WorkRecord, overrides?: Values): Values {
  return Object.fromEntries(config.map(field => {
    const value = row?.[field.key];
    return [field.key, overrides?.[field.key] ?? ((value === null || typeof value !== 'object') ? value : undefined) ?? field.initial ??
      (field.kind === 'number' ? undefined : field.kind === 'toggle' ? false : field.nullable ? null : '')];
  }));
}

export function readable(row: WorkRecord | undefined, key: string) {
  return row ? str(row,key) : '';
}
