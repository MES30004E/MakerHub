import { createRequire } from 'node:module';
import { access } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { extname, isAbsolute, join } from 'node:path';

const packages = process.env.MAKERHUB_OCR_PACKAGE_DIR;
if (!packages || !isAbsolute(packages)) throw new Error('Set MAKERHUB_OCR_PACKAGE_DIR to the optional OCR installation.');
const require = createRequire(join(packages,'package.json'));
const { createWorker } = require('tesseract.js');
const languages = join(packages,'tessdata');
for (const code of ['chi_sim','eng']) await access(join(languages,code+'.traineddata.gz'));
const maxBytes = 8*1024*1024;
const name = process.argv[2];
if (name && !['.png','.jpg','.jpeg'].includes(extname(name).toLowerCase())) throw new Error('Choose a PNG or JPEG screenshot.');
const chunks = [];
let size = 0;
for await (const chunk of (name ? createReadStream(name) : process.stdin)) {
  size += chunk.length;
  if (size > maxBytes) throw new Error('Screenshot exceeds the size limit.');
  chunks.push(chunk);
}
const worker = await createWorker('chi_sim+eng',1,{ langPath:languages,cacheMethod:'none' });
try {
  await worker.setParameters({ tessedit_pageseg_mode:6 });
  const result = await worker.recognize(Buffer.concat(chunks));
  process.stdout.write(result.data.text);
} finally {
  await worker.terminate();
}
