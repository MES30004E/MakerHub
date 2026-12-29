import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError, uuid, validate, webUrl } from './domain.mjs';

const categories = z.array(z.string().trim().normalize().min(1).max(48)).max(20).default([]);
const modelInput = z.strictObject({
  name:z.string().trim().min(1).max(160),
  description:z.string().trim().max(6000).default(''),
  tags:categories,
  collections:categories,
  sourceUrl:webUrl,
  licence:z.string().trim().max(240).default(''),
  parentId:uuid.nullable().default(null),
  thumbnailId:uuid.nullable().default(null),
});

const modelQuery = `SELECT models.id,models.parent_id,models.thumbnail_id,models.data,models.updated_at,
  thumbnail.id AS visible_thumbnail
  FROM models LEFT JOIN files AS thumbnail ON thumbnail.id=models.thumbnail_id
    AND thumbnail.target='models' AND thumbnail.target_id=models.id AND thumbnail.deleted_at IS NULL`;

function modelView(row) {
  return { ...JSON.parse(row.data),id:row.id,parentId:row.parent_id,thumbnailId:row.visible_thumbnail,updatedAt:row.updated_at };
}

export function modelById(db,id) {
  const row = db.prepare(modelQuery+' WHERE models.id=?').get(id);
  if (!row) throw new HttpError(404,'Model not found.');
  return modelView(row);
}

export function listModels(db) {
  return db.prepare(modelQuery+' ORDER BY models.updated_at DESC,models.id').all().map(modelView);
}

function distinctLabels(labels) {
  const seen = new Set();
  return labels.filter(label => {
    const key = label.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function saveModel(db,input,id) {
  const previous = id ? modelById(db,id) : undefined;
  const { updatedAt, ...changes } = input;
  let baseline = {};
  if (previous) {
    if (validate(z.iso.datetime(),updatedAt) !== previous.updatedAt) {
      throw new HttpError(409,'The model changed. Reopen it before saving.');
    }
    const row = db.prepare('SELECT data,parent_id,thumbnail_id FROM models WHERE id=?').get(id);
    baseline = { ...JSON.parse(row.data),parentId:row.parent_id,thumbnailId:row.thumbnail_id };
  }
  const { parentId,thumbnailId,...model } = validate(modelInput,{ ...baseline,...changes });
  const modelId = id ?? randomUUID();
  if (parentId) {
    modelById(db,parentId);
    const cycle = db.prepare(`WITH RECURSIVE lineage(id) AS (
      SELECT ? UNION SELECT models.parent_id FROM models JOIN lineage ON models.id=lineage.id
      WHERE models.parent_id IS NOT NULL
    ) SELECT 1 FROM lineage WHERE id=?`).get(parentId,modelId);
    if (cycle) throw new HttpError(409,'Choose a source model outside this model’s remix history.');
  }
  if (thumbnailId && thumbnailId !== baseline.thumbnailId) {
    const file = db.prepare("SELECT name FROM files WHERE id=? AND target='models' AND target_id=? AND deleted_at IS NULL").get(thumbnailId,modelId);
    if (!file || !/\.(png|jpe?g|webp)$/i.test(file.name)) throw new HttpError(400,'Choose an active image attached to this model.');
  }
  const data = JSON.stringify({ ...model,tags:distinctLabels(model.tags),collections:distinctLabels(model.collections) });
  const time = new Date(Math.max(Date.now(),previous ? Date.parse(previous.updatedAt)+1 : 0)).toISOString();
  if (previous) {
    db.prepare('UPDATE models SET parent_id=?,thumbnail_id=?,data=?,updated_at=? WHERE id=?').run(parentId,thumbnailId,data,time,id);
  } else {
    db.prepare('INSERT INTO models (id,parent_id,thumbnail_id,data,updated_at) VALUES (?,?,?,?,?)').run(modelId,parentId,thumbnailId,data,time);
  }
  return modelById(db,modelId);
}
