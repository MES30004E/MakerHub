import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError, uuid, validate } from './domain.mjs';
import { checkPicture, rowFor, saveRecord } from './workspace.mjs';

const descriptor = z.string().trim().max(240).default('');
const detail = z.string().trim().max(4500).default('');
const specInput = z.strictObject({
  name: z.string().trim().min(1).max(160),
  voltage:descriptor,current:descriptor,dimensions:descriptor,connector:descriptor,material:descriptor,
  compatibility:detail,alternatives:detail,
});
const requirementFields = {
  quantity:z.int().min(1).max(1_000_000),
  bomId:uuid.nullable().default(null),
};
const requirementInput = z.union([
  z.strictObject({ ...requirementFields, specification:specInput }),
  z.strictObject({ ...requirementFields, specId:uuid }),
]);
const pictureInput = z.strictObject({ fileId:uuid.nullable() });
const partChoice = z.strictObject({ specId:uuid,itemId:uuid,quantity:requirementFields.quantity });
const projectRequirementQuery = `
  SELECT r.spec_id AS specId,r.quantity,r.bom_id AS bomId,s.name,s.data
  FROM project_requirements r JOIN component_specs s ON s.id=r.spec_id
`;

function view(row) {
  const { data, ...record } = row;
  return { ...JSON.parse(data), ...record };
}

export function findSpec(db,id) {
  const row = db.prepare('SELECT * FROM component_specs WHERE id=?').get(id);
  if (!row) throw new HttpError(404,'Component specification not found.');
  return row;
}

export function componentLibrary(db) {
  return db.prepare('SELECT * FROM component_specs ORDER BY name COLLATE NOCASE,id').all().map(view);
}

export function projectRequirements(db,projectId) {
  rowFor(db,'projects',projectId);
  return db.prepare(projectRequirementQuery + ' WHERE r.project_id=? ORDER BY s.name COLLATE NOCASE,s.id').all(projectId).map(view);
}

export function updateSpecification(db,id,input) {
  const { coverFileId } = JSON.parse(findSpec(db,id).data);
  const { name,...details } = validate(specInput,input);
  const data = { ...details,...(coverFileId && { coverFileId }) };
  db.prepare('UPDATE component_specs SET name=?,data=? WHERE id=?').run(name,JSON.stringify(data),id);
  return { id,name,...data };
}

export function setSpecificationPicture(db,id,input) {
  const spec = findSpec(db,id);
  const { fileId } = validate(pictureInput,input);
  if (fileId) checkPicture(db,'component_specs',id,fileId);
  const data = { ...JSON.parse(spec.data),coverFileId:fileId };
  db.prepare('UPDATE component_specs SET data=? WHERE id=?').run(JSON.stringify(data),id);
  return { id,name:spec.name,...data };
}

function findRequirement(db,projectId,specId) {
  const row = db.prepare(projectRequirementQuery + ' WHERE r.project_id=? AND r.spec_id=?').get(projectId,specId);
  if (!row) throw new HttpError(404,'Project requirement not found.');
  return view(row);
}

// Chooses a stock part for an unfilled requirement. An unassigned BOM line for
// the same part is reused only when its quantity already agrees.
function choosePart(db,projectId,input) {
  const { specId,itemId,quantity } = validate(partChoice,input);
  const requirement = findRequirement(db,projectId,specId);
  if (requirement.bomId) {
    if (rowFor(db,'bom',requirement.bomId).item_id === itemId) return requirement;
    throw new HttpError(409,'This requirement already has a part. Clear its BOM line in Edit project allocation before choosing another.');
  }
  if (requirement.quantity !== quantity) throw new HttpError(409,'The required quantity changed. Reload the specifications and choose again.');
  const line = db.prepare('SELECT id,required FROM bom WHERE project_id=? AND item_id=?').get(projectId,itemId);
  if (line && db.prepare('SELECT 1 FROM project_requirements WHERE bom_id=?').get(line.id)) {
    throw new HttpError(409,'This part already fulfils another requirement in this project.');
  }
  if (line && line.required !== quantity) {
    throw new HttpError(409,`This part is already on the project BOM with ${line.required} required. Match the quantities before linking it.`);
  }
  const bomId = line?.id ?? saveRecord(db,'bom',{ projectId,itemId,required:quantity }).id;
  db.prepare('UPDATE project_requirements SET bom_id=? WHERE project_id=? AND spec_id=?').run(bomId,projectId,specId);
  return findRequirement(db,projectId,specId);
}

export function saveProjectRequirement(db,projectId,input) {
  rowFor(db,'projects',projectId);
  if (Object.hasOwn(input,'itemId')) return choosePart(db,projectId,input);
  const values = validate(requirementInput,input);
  if (values.bomId) {
    const line = rowFor(db,'bom',values.bomId);
    if (line.project_id !== projectId) throw new HttpError(400,'Choose a BOM line from this project.');
    if (line.required !== values.quantity) throw new HttpError(409,'Match the requirement quantity to the linked BOM line.');
    const assigned = db.prepare('SELECT spec_id FROM project_requirements WHERE bom_id=?').get(values.bomId);
    if (assigned && assigned.spec_id !== values.specId) throw new HttpError(409,'This BOM line already fulfils a component requirement.');
  }
  const specId = values.specId ?? randomUUID();
  if (values.specification) {
    const { name,...data } = values.specification;
    db.prepare('INSERT INTO component_specs VALUES (?,?,?)').run(specId,name,JSON.stringify(data));
  } else findSpec(db,specId);
  db.prepare(`
    INSERT INTO project_requirements VALUES (?,?,?,?)
    ON CONFLICT(project_id,spec_id) DO UPDATE SET quantity=excluded.quantity,bom_id=excluded.bom_id
  `).run(projectId,specId,values.quantity,values.bomId);
  return findRequirement(db,projectId,specId);
}

export function unlinkProjectRequirement(db,projectId,specId) {
  rowFor(db,'projects',projectId);
  if (!db.prepare('DELETE FROM project_requirements WHERE project_id=? AND spec_id=?').run(projectId,specId).changes) {
    throw new HttpError(404,'Project requirement not found.');
  }
  return { removed:true };
}
