import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { compatibilityFindings, extractPurchase, purchaseQuote } from '../server/purchase-analysis.mjs';

const fixture = (name) => fileURLToPath(new URL('../tests/fixtures/purchasing/' + name + '.png',import.meta.url));
const [, , provider,python,models] = process.argv;
if (provider !== undefined && (provider !== '--paddle' || !isAbsolute(python ?? '') || !isAbsolute(models ?? ''))) {
  throw new Error('Use --paddle with absolute paths to Python and the unpacked model directory.');
}
const paddle = provider === '--paddle';
if (paddle && ['det','rec'].some(stage => !existsSync(join(models,'PP-OCRv5_mobile_'+stage+'_infer','inference.pdiparams')))) {
  throw new Error('Provision both official PP-OCRv5 mobile models before running the benchmark.');
}
const cli = fileURLToPath(new URL(paddle ? './benchmark-paddle-ocr.py' : './local-ocr.mjs',import.meta.url));
const compact = value => value.replace(/\s/g,'');
const fixtures = {
  speakers(p,quote) {
    return { '4Ω impedance':compact(p.impedance) === '4Ω','2W power':compact(p.power) === '2W','two items':quote.units === 2,'SGD 1.075 each':quote.unitSgd === '1.075' };
  },
  'push-button'(p) {
    return { '12 mm diameter':compact(p.dimensions) === '12mm','momentary':p.behaviour === 'Momentary','no indicator':p.indicator === 'No indicator','category voltage excluded':p.voltage === '' };
  },
  'master-switch'(p) {
    return { 'two pins':compact(p.connector) === '2针','21 × 15 mm':compact(p.dimensions).replace(/×/g,'x') === '21x15mm',
      'DC rating blank':p.current === '', 'DC rating flagged':compatibilityFindings(p,null).some(result => result.level === 'Missing critical information' && result.field === 'current') };
  },
  'lithium-cell'(p) {
    return { '3000 mAh capacity':compact(p.capacity) === '3000mAh','11100 mWh energy':compact(p.energy) === '11100mWh',
      'voltage blank':p.voltage === '', 'discharge current blank':p.current === '' };
  },
};

for (const [name,check] of Object.entries(fixtures)) {
  const started = performance.now();
  const result = spawnSync(paddle ? python : process.execPath,paddle ? [cli,models,fixture(name)] : [cli,fixture(name)],
    { encoding:'utf8',timeout:paddle ? 60000 : 20000,maxBuffer:64*1024 });
  if (result.status !== 0) {
    const reason = result.error?.message ?? result.signal ?? 'Exit code ' + result.status;
    throw new Error('OCR failed on ' + name + '. ' + reason + '\n' + result.stderr);
  }
  const { text,inferenceMs } = paddle ? JSON.parse(result.stdout) : { text:result.stdout };
  const fields = extractPurchase(text);
  const checks = check(fields,purchaseQuote(fields));
  const missed = Object.keys(checks).filter(key => !checks[key]);
  console.log(JSON.stringify({ fixture:name,milliseconds:Math.round(performance.now()-started),inferenceMs,
    recovered:Object.keys(checks).length-missed.length,total:Object.keys(checks).length,missed,workerWarnings:Boolean(result.stderr.trim()) }));
}
