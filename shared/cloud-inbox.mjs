import { createHash } from 'node:crypto';
import { z } from 'zod';

const hash = input => createHash('sha256').update(input).digest('hex');
const maxBytes = 20 * 1024 * 1024;
const envelopeSchema = z.strictObject({
  version:z.literal(1),id:z.uuid(),submittedAt:z.iso.datetime(),
  attachments:z.array(z.strictObject({ id:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/),size:z.int().positive().max(maxBytes) })).max(3),
});

// Used by local protocol fixtures. Real transports still need authenticated reads and a durable worker.
export async function deliverRequest(value, inbox, store) {
  const request = envelopeSchema.parse(value);
  const total = request.attachments.reduce((sum, item) => sum + item.size, 0);
  if (total > maxBytes || new Set(request.attachments.map(item => item.id)).size !== request.attachments.length) {
    throw new Error('Attachment envelope exceeds the limit or contains duplicate IDs.');
  }
  const fingerprint = hash(JSON.stringify(request));
  const prior = await store.receipt(request.id);
  if (prior && prior !== fingerprint) throw new Error('The previously received envelope changed.');
  if (!prior) {
    const attachments = [];
    for (const item of request.attachments) {
      const bytes = await inbox.read(item.id,item.size);
      if (!Buffer.isBuffer(bytes) || bytes.length !== item.size || hash(bytes) !== item.sha256) throw new Error('Attachment integrity verification failed.');
      attachments.push(bytes);
    }
    // The store must write the request and this receipt atomically, with a unique source ID.
    await store.commit(request,fingerprint,attachments);
  }
  await inbox.acknowledge(request.id,fingerprint);
}
