import { appendFileSync } from 'node:fs';
import { startDemo } from '../../../scripts/demo.mjs';

await startDemo({ mail:message => appendFileSync(process.env.MAKERHUB_TEST_OUTBOX,JSON.stringify(message)+'\n') });
